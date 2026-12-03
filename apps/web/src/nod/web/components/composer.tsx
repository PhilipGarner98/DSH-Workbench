/* Modified for DSH Workbench to integrate the DeepSeek Harness host. */
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { uploadFile } from '../lib/file-upload';
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type SetStateAction,
} from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import type { JSONContent } from '@tiptap/core';
import {
  ArrowUp,
  Paperclip,
  X,
  RotateCcw,
  CornerUpLeft,
  Square,
  Mic,
  LoaderCircle,
  CircleAlert,
} from './icons';
import type { Artifact, Message } from '../../shared/contracts';
import { fileBytes } from '../../shared/files';
import { messageTextLimit, messageTooLongError } from '../../shared/message-limits';
import { api, errorMessage } from '../lib/api';
import { navigate, shortcutLabel } from '../lib/navigation';
import { Tooltip } from './tooltip';
import { captureAnalytics } from '../lib/analytics';
import {
  createComposerExtensions,
  subscribeTouchKeyboard,
  touchKeyboard,
} from '../lib/composer-editor';
import {
  composerDisplayMarkdown,
  composerMarkdown,
  parseComposerMarkdown,
} from '../lib/composer-markdown';
import { EditorFormatting } from './editor-formatting';
import { Button, Notice } from './ui';
import { ownedArtifactUrl, type ImagePreview } from './attachment-images';
import { FileGlyph } from './attachment-glyph';
import { attachmentKind, fileSize, localPreviewable } from '../lib/attachment-kind';
import { readChatDraft, writeChatDraft } from '../lib/chat-draft';
import { artifactFromPreview, reuseFile } from './file-actions';
import { ownedArtifactUrl as validArtifact } from '../lib/attachment-url';
import { useArtifactDrawer } from './artifact-context';
import { usePageData } from '../hooks/use-page-data';
import { dictationDestination, dictationSource, transcribeDictation, type DictationSource, type SpeechStatus } from '../lib/dictation';
import { useVoiceRecorder } from '../hooks/use-voice-recorder';
import { MicrophonePicker, VoiceRecorder, VoiceSetup } from './voice-recorder';
import { MessageQuote } from './message';

interface DraftAttachment {
  id: string;
  file?: File;
  state: 'checking' | 'queued' | 'uploading' | 'failed' | 'ready';
  error?: string;
  name: string;
  mimeType: string;
  size: number;
  previewUrl?: string;
  artifact?: Artifact;
  controller?: AbortController;
}

export interface ComposerHandle {
  focus(): void;
  hasDraft(): boolean;
  clearText(): void;
  prependText(value: string): void;
  upload(files: File[]): void;
}

export type ComposerSendResult =
  { sent: true } | { sent: false; restoreText: boolean; restoreRecording?: boolean };

interface ComposerProps {
  threadId: string;
  active?: boolean;
  draftKey?: string;
  privateReply?: boolean;
  restoreReply?(reply: Message['replyTo']): void;
  ready: boolean;
  allowClearWithoutModel?: boolean;
  busy?: boolean;
  text?: string;
  setText?(value: SetStateAction<string>): void;
  onEdit?(): void;
  replyTo: Message['replyTo'];
  replyPreviewPending?: boolean;
  retryReplyPreview?(): void;
  clearReply(): void;
  onSend(
    text: string,
    attachments: Artifact[],
    recording?: File,
    displayText?: string,
  ): Promise<ComposerSendResult>;
  onStop?(): void;
  stopping?: boolean;
}

export const Composer = forwardRef<ComposerHandle, ComposerProps>(function Composer(
  {
    threadId,
    active = true,
    ready: readyProp,
    allowClearWithoutModel = false,
    busy = false,
    text: controlledText,
    setText: controlledSetText,
    onEdit,
    replyTo,
    clearReply,
    onSend,
    onStop,
    stopping = false,
    draftKey,
    restoreReply,
    replyPreviewPending = false,
    retryReplyPreview,
    privateReply = false,
  },
  ref,
) {
  const [internalText, setInternalText] = useState(controlledText ?? '');
  const text = controlledText !== undefined ? controlledText : internalText;
  const setText = (value: SetStateAction<string>) => {
    onEdit?.();
    if (controlledSetText) controlledSetText(value);
    else setInternalText(value);
  };
  const ready = readyProp || (allowClearWithoutModel && text.trim().toLowerCase() === '/clear');
  const [restored] = useState(() => (draftKey ? readChatDraft(draftKey) : null));
  const restoredOnce = useRef(false);
  const [attachments, setAttachments] = useState<DraftAttachment[]>(
    () =>
      restored?.attachments.map((artifact) => ({
        ...artifact,
        artifact,
        state: 'checking',
      })) ?? [],
  );
  const drawer = useArtifactDrawer();
  const { data: speech, refresh: refreshSpeech } = usePageData<SpeechStatus>('/api/speech', active);
  const source = dictationSource(speech);
  const durationLimit = speech ? Math.max(0, Math.min(speech.maxDurationSeconds * 1000, Math.floor((speech.maxAudioBytes - 44) / 32))) : 0;
  const voiceEnabled = !!source && durationLimit > 0;
  const recorder = useVoiceRecorder(draftKey, 'wav', active && voiceEnabled, durationLimit);
  const [showAudioSetup, setShowAudioSetup] = useState(false);
  const [sendingAudio, setSendingAudio] = useState(false);
  const recordedFor = useRef<DictationSource | null>(null);
  const transcription = useRef<AbortController | null>(null);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const mounted = useRef(true);
  const attachmentValues = useRef<DraftAttachment[]>([]);
  const uploads = useRef(new Set<AbortController>());
  const renewal = useRef<AbortController | null>(null);
  const uploadQueue = useRef(Promise.resolve());
  const previewUrls = useRef(new Set<string>());
  const lastText = useRef(text);
  const lastDocMarkdown = useRef<{ doc: unknown; markdown: string } | null>(null);
  const restoringText = useRef(false);
  const pendingDraft = useRef<(() => void) | null>(null);
  function flushDraft() {
    pendingDraft.current?.();
    pendingDraft.current = null;
  }
  const sends = useRef(0);
  const pendingSends = useRef(0);
  const unsent = useRef<
    Array<{ sequence: number; content: JSONContent; attachments: DraftAttachment[] }>
  >([]);
  const actions = useRef({
    submit: () => {},
    upload: (_files: File[], _method: 'paste') => {},
  });
  const placeholder = busy ? 'Send another message to Steve…' : 'Message Steve…';
  const currentPlaceholder = useRef(placeholder);
  currentPlaceholder.current = placeholder;
  const extensions = useMemo(
    () =>
      createComposerExtensions({
        submit: () => actions.current.submit(),
        upload: (files) => actions.current.upload(files, 'paste'),
        placeholder: () => currentPlaceholder.current,
      }),
    [],
  );
  const touch = useSyncExternalStore(subscribeTouchKeyboard, touchKeyboard, () => false);
  const editor = useEditor({
    extensions,
    content: parseComposerMarkdown(text),
    immediatelyRender: false,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-label': 'Message Steve',
        'aria-multiline': 'true',
        'aria-describedby': 'composer-keyboard-hint',
        class: 'composer-editor message-text',
      },
    },
    onUpdate: ({ editor: current }) => {
      const value = composerMarkdown(current.state.doc);
      lastDocMarkdown.current = { doc: current.state.doc, markdown: value };
      lastText.current = value;
      setText(value);
    },
    onBlur: flushDraft,
  });
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr);
  }, [editor, placeholder]);
  function focus() {
    if (editor && !editor.isDestroyed) editor.commands.focus(undefined, { scrollIntoView: false });
  }
  function restoreFocus() {
    if (document.activeElement === document.body || form.current?.contains(document.activeElement))
      focus();
  }
  useImperativeHandle(
    ref,
    () => ({
      focus,
      hasDraft: () =>
        Boolean(
          !editor ||
          composerMarkdown(editor.state.doc).trim() ||
          attachmentValues.current.length ||
          recorder.phase !== 'idle' ||
          recorder.recording ||
          pendingSends.current ||
          unsent.current.length,
        ),
      clearText: () => {
        lastText.current = '';
        if (editor && !editor.isDestroyed) editor.commands.clearContent(false);
        setText('');
      },
      prependText: (value) => {
        if (editor && !editor.isDestroyed) {
          const currentMarkdown =
            lastDocMarkdown.current?.doc === editor.state.doc
              ? lastDocMarkdown.current.markdown
              : composerMarkdown(editor.state.doc);
          const content = [
            ...(parseComposerMarkdown(value).content ?? []),
            ...(currentMarkdown ? (editor.state.doc.toJSON().content ?? []) : []),
          ];
          if (editor.commands.setContent({ type: 'doc', content })) return;
        }
        setText((current) => {
          const next = [value, current].filter(Boolean).join('\n\n');
          lastText.current = next;
          return next;
        });
      },
      upload: (files) => upload(files, 'drop'),
    }),
    [editor, recorder.phase, recorder.recording],
  );
  useEffect(() => {
    if (restoredOnce.current || !editor) return;
    restoredOnce.current = true;
    const saved = restored;
    attachmentValues.current = attachments;
    if (saved) {
      if (!text) {
        if (saved.content) {
          try {
            const document = editor.schema.nodeFromJSON(saved.content);
            if (composerMarkdown(document) === saved.text) {
              editor.commands.setContent(saved.content, { emitUpdate: false });
              lastText.current = saved.text;
              restoringText.current = true;
            }
          } catch {}
        }
        setText(saved.text);
      }
      if (!replyTo) restoreReply?.(saved.reply);
      if (saved.missing.length) setError(`Attach these files again: ${saved.missing.join(', ')}`);
      void renewAttachments(saved.attachments.map((item) => item.id));
    }
  }, [editor]);
  useEffect(() => {
    if (restoringText.current && !text) return;
    if (draftKey && restoredOnce.current) {
      const doc = editor?.state.doc;
      pendingDraft.current = () => {
        const currentMarkdown = doc
          ? lastDocMarkdown.current?.doc === doc
            ? lastDocMarkdown.current.markdown
            : composerMarkdown(doc)
          : undefined;
        const content =
          doc && currentMarkdown === text && composerDisplayMarkdown(doc) !== text
            ? doc.toJSON()
            : undefined;
        writeChatDraft(
          draftKey,
          {
            text,
            reply: replyTo,
            attachments: attachments.flatMap((item) => (item.artifact ? [item.artifact] : [])),
            missing: attachments.filter((item) => !item.artifact).map((item) => item.name),
            content,
          },
          privateReply,
        );
      };
      if (!text) return flushDraft();
      const timer = window.setTimeout(flushDraft, 400);
      return () => window.clearTimeout(timer);
    }
  }, [draftKey, text, replyTo, attachments, privateReply, editor]);
  useEffect(flushDraft, [draftKey, replyTo, attachments, privateReply, editor]);
  useEffect(() => {
    const receive = (event: Event) => {
      const item = (event as CustomEvent<ImagePreview>).detail;
      if (!item || !validArtifact(item.url)) return;
      const artifact = artifactFromPreview(item);
      if (
        attachmentValues.current.some(
          (value) => value.id === artifact.id || value.artifact?.id === artifact.id,
        )
      )
        return;
      if (artifact.url.startsWith('/api/nod/attachment?')) {
        const controller = new AbortController();
        uploads.current.add(controller);
        void fetch(artifact.url, { credentials: 'same-origin', signal: controller.signal })
          .then(async (response) => {
            if (!response.ok) throw new Error('The saved attachment could not be opened.');
            const blob = await response.blob();
            if (mounted.current && !controller.signal.aborted)
              upload([new File([blob], artifact.name, { type: blob.type })], 'picker');
          })
          .catch((cause) => { if (!controller.signal.aborted && mounted.current) setError(errorMessage(cause)); })
          .finally(() => uploads.current.delete(controller));
      } else {
      updateAttachments([
        ...attachmentValues.current,
        { ...artifact, artifact, state: 'checking' },
      ]);
      void renewAttachments([artifact.id]);
      }
      focus();
    };
    window.addEventListener('nod:attach-artifact', receive);
    return () => window.removeEventListener('nod:attach-artifact', receive);
  }, [editor]);
  useEffect(() => {
    mounted.current = true;
    const refresh = () => void renewAttachments();
    const visible = () => {
      if (document.visibilityState === 'visible') refresh();
      else flushDraft();
    };
    const interval = window.setInterval(refresh, 5 * 60 * 1000);
    window.addEventListener('focus', refresh);
    window.addEventListener('pagehide', flushDraft);
    document.addEventListener('visibilitychange', visible);
    refresh();
    return () => {
      mounted.current = false;
      renewal.current?.abort();
      renewal.current = null;
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pagehide', flushDraft);
      document.removeEventListener('visibilitychange', visible);
      flushDraft();
      for (const controller of uploads.current) controller.abort();
      uploads.current.clear();
      transcription.current?.abort();
      for (const url of previewUrls.current) URL.revokeObjectURL(url);
      previewUrls.current.clear();
    };
  }, []);
  useEffect(() => {
    if (!active) recorder.discard();
    const leave = () => transcription.current?.abort();
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      transcription.current?.abort();
      transcription.current = null;
      recordedFor.current = null;
      setSendingAudio(false);
      setShowAudioSetup(false);
    };
  }, [active, draftKey]);
  useEffect(() => {
    if (restoringText.current && !text) return;
    restoringText.current = false;
    if (editor && text !== lastText.current) {
      lastText.current = text;
      editor.commands.setContent(parseComposerMarkdown(text), { emitUpdate: false });
    }
  }, [editor, text]);
  function updateAttachments(values: DraftAttachment[]) {
    attachmentValues.current = values;
    setAttachments(values);
  }
  async function renewAttachments(checkIds: string[] = []) {
    if (!mounted.current || (renewal.current && !checkIds.length)) return;
    const checking = new Set(checkIds);
    const requested = new Map(
      attachmentValues.current.flatMap((item) =>
        item.artifact &&
        (item.state === 'ready' || item.state === 'checking' || checking.has(item.id))
          ? [[item.id, item.artifact.id] as const]
          : [],
      ),
    );
    if (!requested.size) return;
    renewal.current?.abort();
    const controller = new AbortController();
    renewal.current = controller;
    updateAttachments(
      attachmentValues.current.map((value) =>
        checking.has(value.id) ? { ...value, state: 'checking', error: undefined } : value,
      ),
    );
    const current = () =>
      mounted.current && !controller.signal.aborted && renewal.current === controller;
    const included = (item: DraftAttachment) =>
      requested.get(item.id) === item.artifact?.id &&
      (item.state === 'ready' || item.state === 'checking');
    try {
      const ids = [...new Set(requested.values())];
      const available = new Map<string, Artifact>();
      for (let start = 0; start < ids.length && current(); start += 100) {
        const artifacts = await api<Artifact[]>('/api/uploads/renew', {
          method: 'POST',
          body: JSON.stringify({ threadId, ids: ids.slice(start, start + 100) }),
          signal: controller.signal,
        });
        for (const artifact of artifacts) available.set(artifact.id, artifact);
      }
      if (current())
        updateAttachments(
          attachmentValues.current.map((value) => {
            if (!included(value)) return value;
            const artifact = available.get(value.artifact!.id);
            return artifact
              ? { ...value, artifact, state: 'ready', error: undefined }
              : { ...value, state: 'failed', error: 'An attachment is unavailable.' };
          }),
        );
    } catch (cause) {
      if (current())
        updateAttachments(
          attachmentValues.current.map((value) =>
            included(value) && value.state === 'checking'
              ? { ...value, state: 'failed', error: errorMessage(cause) }
              : value,
          ),
        );
    } finally {
      if (renewal.current === controller) renewal.current = null;
    }
  }
  function releasePreview(item: DraftAttachment) {
    if (item.previewUrl && previewUrls.current.delete(item.previewUrl))
      URL.revokeObjectURL(item.previewUrl);
  }
  function removeAttachment(item: DraftAttachment) {
    item.controller?.abort();
    if (item.controller) uploads.current.delete(item.controller);
    releasePreview(item);
    updateAttachments(attachmentValues.current.filter((value) => value.id !== item.id));
  }
  async function queueUploads(items: DraftAttachment[]) {
    const send = async () => {
      for (const item of items) {
        const controller = item.controller!;
        if (!mounted.current || controller.signal.aborted) continue;
        updateAttachments(
          attachmentValues.current.map((value) =>
            value.id === item.id ? { ...value, state: 'uploading' } : value,
          ),
        );
        try {
          if (!item.file) throw new Error('Choose this file again.');
          const artifact = await uploadFile(threadId, item.file, controller.signal);
          if (mounted.current && !controller.signal.aborted)
            updateAttachments(
              attachmentValues.current.map((value) =>
                value.id === item.id
                  ? { ...value, artifact, state: 'ready', controller: undefined }
                  : value,
              ),
            );
        } catch (cause) {
          if (mounted.current && !controller.signal.aborted)
            updateAttachments(
              attachmentValues.current.map((value) =>
                value.id === item.id
                  ? {
                      ...value,
                      state: 'failed',
                      error: errorMessage(cause),
                      controller: undefined,
                    }
                  : value,
              ),
            );
        } finally {
          uploads.current.delete(controller);
        }
      }
    };
    const queued = uploadQueue.current.then(send);
    uploadQueue.current = queued;
    await queued;
    if (mounted.current) restoreFocus();
  }
  function retryAttachment(item: DraftAttachment) {
    if (attachmentValues.current.find((value) => value.id === item.id)?.state !== 'failed') return;
    if (item.artifact && !item.file) {
      void renewAttachments([item.id]);
      return;
    }
    const controller = new AbortController();
    uploads.current.add(controller);
    const queued: DraftAttachment = { ...item, state: 'queued', error: undefined, controller };
    updateAttachments(
      attachmentValues.current.map((value) => (value.id === item.id ? queued : value)),
    );
    void queueUploads([queued]);
  }
  function upload(files: File[], method: 'picker' | 'drop' | 'paste') {
    if (!files.length) return;
    if (fileInput.current) fileInput.current.value = '';
    const rejected = files.filter((file) => file.size > fileBytes);
    setError('');
    if (rejected.length) {
      setError(
        `${rejected.map((file) => file.name).join(', ')} must be ${fileBytes / 1024 / 1024} MB or smaller. The other files were kept.`,
      );
      files = files.filter((file) => file.size <= fileBytes);
      if (!files.length) {
        restoreFocus();
        return;
      }
    }
    const first = files[0];
    captureAnalytics('attachment_added', {
      method,
      kind: first.type.startsWith('image/')
        ? 'image'
        : first.type === 'application/pdf' || /\.pdf$/i.test(first.name)
          ? 'pdf'
          : 'other',
      count: files.length === 1 ? '1' : files.length <= 5 ? '2-5' : '6+',
    });
    const items: DraftAttachment[] = files.map((file) => {
      const controller = new AbortController();
      uploads.current.add(controller);
      let previewUrl: string | undefined;
      if (localPreviewable(file.type, file.name)) {
        try {
          previewUrl = URL.createObjectURL(file);
          previewUrls.current.add(previewUrl);
        } catch {}
      }
      return {
        id: randomUUID(),
        file,
        state: 'queued',
        name: file.name,
        mimeType: file.type,
        size: file.size,
        controller,
        previewUrl,
      };
    });
    updateAttachments([...attachmentValues.current, ...items]);
    void queueUploads(items);
  }
  function restoreUnsent() {
    const items = unsent.current.splice(0).sort((a, b) => a.sequence - b.sequence);
    if (!items.length || !editor || editor.isDestroyed || !mounted.current) return;
    editor.commands.setContent({
      type: 'doc',
      content: [
        ...items.flatMap((item) => item.content.content ?? []),
        ...(composerMarkdown(editor.state.doc) ? (editor.state.doc.toJSON().content ?? []) : []),
      ],
    });
    updateAttachments([...items.flatMap((item) => item.attachments), ...attachmentValues.current]);
    void renewAttachments(
      items.flatMap((item) => item.attachments.map((attachment) => attachment.id)),
    );
    restoreFocus();
  }
  async function transcribePreview() {
    const target = recordedFor.current;
    if (!editor || !active || !target || transcription.current || recorder.phase !== 'preview') return;
    const controller = new AbortController();
    transcription.current = controller;
    setSendingAudio(true);
    setError('');
    try {
      const file = await recorder.finish('wav');
      if (!file || controller.signal.aborted) return;
      const result = await transcribeDictation(file, target, controller.signal);
      if (controller.signal.aborted || !mounted.current || editor.isDestroyed) return;
      const transcript = result.text.trim();
      if (!transcript) {
        setError('No speech was recognized. Keep the clip to retry or record again.');
        return;
      }
      const prefix = editor.isEmpty || /\s$/.test(editor.getText()) ? '' : ' ';
      editor.chain().focus('end').insertContent({ type: 'text', text: prefix + transcript }).run();
      recorder.discard();
    } catch (cause) {
      if (!controller.signal.aborted && mounted.current) {
        setError(errorMessage(cause));
        void refreshSpeech();
      }
    } finally {
      if (transcription.current === controller) {
        transcription.current = null;
        if (mounted.current) setSendingAudio(false);
      }
    }
  }
  async function submit() {
    if (!editor || transcription.current) return;
    if (recorder.phase !== 'idle') {
      if (recorder.phase === 'recording') recorder.stop();
      else if (recorder.phase === 'preview') await transcribePreview();
      return;
    }
    if (!ready || attachmentValues.current.some((item) => item.state !== 'ready')) return;
    const sentContent = editor.state.doc.toJSON();
    const serializedText = composerMarkdown(editor.state.doc);
    const sentText = serializedText.trim() ? serializedText : '';
    const renderedText = sentText ? composerDisplayMarkdown(editor.state.doc) : '';
    const displayText = renderedText === sentText ? undefined : renderedText;
    const sentAttachments = attachmentValues.current;
    if (!sentText && !sentAttachments.length) return;
    if (sentText.length > messageTextLimit) return;
    const sequence = ++sends.current;
    pendingSends.current++;
    setError('');
    pendingDraft.current = null;
    if (draftKey) writeChatDraft(draftKey, null);
    editor.commands.clearContent();
    updateAttachments([]);
    focus();
    let result: ComposerSendResult = { sent: false, restoreText: true };
    try {
      result = await onSend(
        sentText,
        sentAttachments.map((item) => item.artifact!),
        undefined,
        displayText,
      );
    } catch (cause) {
      if (mounted.current && !(cause instanceof DOMException && cause.name === 'AbortError'))
        setError(errorMessage(cause));
    } finally {
      pendingSends.current--;
      if (result.sent || !result.restoreText)
        for (const item of sentAttachments) releasePreview(item);
      else {
        unsent.current.push({ sequence, content: sentContent, attachments: sentAttachments });
        setTimeout(restoreUnsent);
      }
      if (mounted.current && !editor.isDestroyed) restoreFocus();
    }
  }
  actions.current = {
    submit: () => void submit(),
    upload: (files, method) => void upload(files, method),
  };
  useEffect(() => {
    const drop = (event: DragEvent) => {
      if (
        event.defaultPrevented ||
        !(event.target instanceof Element) ||
        !event.target.closest('.chat-page') ||
        event.target.closest('.artifact-drawer,.private-entry-panel,.browser-handoff')
      )
        return;
      if (event.dataTransfer?.files.length) {
        event.preventDefault();
        upload(Array.from(event.dataTransfer.files), 'drop');
      }
    };
    const over = (event: DragEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest('.chat-page') &&
        event.dataTransfer?.types.includes('Files')
      )
        event.preventDefault();
    };
    window.addEventListener('drop', drop);
    window.addEventListener('dragover', over);
    return () => {
      window.removeEventListener('drop', drop);
      window.removeEventListener('dragover', over);
    };
  }, [editor]);
  const pendingUploads = attachments.filter((item) => item.state !== 'ready').length;
  const images = useMemo(
    () =>
      attachments.flatMap((item): ImagePreview[] => {
        const url =
          item.previewUrl ||
          (item.artifact && ownedArtifactUrl(item.artifact.url) ? item.artifact.url : undefined);
        return attachmentKind(item.mimeType, item.name) && url
          ? [
              {
                id: item.id,
                name: item.name,
                size: item.size,
                mimeType: item.mimeType,
                url,
                downloadUrl: item.artifact?.url,
              },
            ]
          : [];
      }),
    [attachments],
  );
  const { setDrafts } = drawer;
  const hasRecording = recorder.phase !== 'idle';
  const lengthError = text.length > messageTextLimit ? messageTooLongError : '';
  const showStop = Boolean(onStop && !text.trim() && !attachments.length && !hasRecording);
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const audioFailure = recorder.error;
  const recordingPending = recorder.phase === 'requesting' || recorder.phase === 'finishing';
  const unavailable = !window.isSecureContext ? 'Microphone access requires HTTPS or localhost.'
    : !recorder.supported ? 'This browser cannot capture microphone audio.' : speech?.reason;
  const microphoneLabel = recorder.phase === 'recording' ? 'Stop and preview dictation'
    : recorder.phase === 'preview' ? 'Record dictation again'
      : recordingPending ? 'Preparing microphone recording' : 'Record dictation';
  const microphoneTitle = audioFailure || (source ? microphoneLabel + ' · ' + dictationDestination(source) : microphoneLabel);
  const sendLabel = sendingAudio ? 'Transcribing dictation' : recorder.phase === 'recording' ? 'Stop recording'
    : hasRecording && recordedFor.current ? 'Transcribe with ' + dictationDestination(recordedFor.current) : 'Send message';
  const sendDisabled = hasRecording ? recordingPending || sendingAudio
    : !ready || Boolean(lengthError) || pendingUploads > 0 || (!text.trim() && !attachments.length);
  function startRecording() {
    if (!source || !active || !voiceEnabled || !recorder.supported) return;
    recordedFor.current = source;
    setError('');
    setShowAudioSetup(false);
    recorder.clearError();
    void recorder.start();
  }
  useEffect(() => {
    setDrafts(images);
    return () => setDrafts([]);
  }, [images, setDrafts]);
  return (
    <div className="composer-wrap">
      {(lengthError || error) && (
        <Notice>{lengthError || error}</Notice>
      )}
      {replyTo && (
        <div className="reply-context composer-reply">
          <CornerUpLeft size={16} />
          {replyPreviewPending ? (
            <span role="status">Checking reply availability…</span>
          ) : retryReplyPreview ? (
            <>
              <span role="status">Couldn’t check this reply.</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={retryReplyPreview}
                aria-label="Retry reply availability"
              >
                Try again
              </Button>
            </>
          ) : (
            <MessageQuote message={replyTo} composing />
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={clearReply}
            aria-label="Cancel reply"
            title="Cancel reply"
          >
            <X size={16} />
          </Button>
        </div>
      )}
      <form
        ref={form}
        className={`composer${hasRecording ? ' has-recording' : ''}`}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        onKeyDownCapture={(event) => {
          if (
            !active ||
            event.defaultPrevented ||
            event.nativeEvent.isComposing ||
            event.keyCode === 229 ||
            event.altKey ||
            event.shiftKey ||
            !(mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) ||
            event.key.toLowerCase() !== 'u'
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          if (!hasRecording && !event.repeat) fileInput.current?.click();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.defaultPrevented && hasRecording) {
            event.preventDefault();
            transcription.current?.abort();
            recorder.discard();
            focus();
          }
        }}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('Files')) event.preventDefault();
        }}
        onDropCapture={(event) => {
          const internal = event.dataTransfer.getData('application/x-nod-artifact');
          if (internal) {
            event.preventDefault();
            event.stopPropagation();
            try {
              const item = JSON.parse(internal);
              if (item && validArtifact(item.url)) reuseFile(item, 'composer');
            } catch {}
            return;
          }
          if (!event.dataTransfer.files.length) return;
          event.preventDefault();
          event.stopPropagation();
          void upload(Array.from(event.dataTransfer.files), 'drop');
        }}
      >
        {attachments.length > 0 && (
          <div
            className="pending-attachments composer-attachments"
            aria-label="Message attachments"
          >
            {attachments.map((item) => {
              const preview = images.some((image) => image.id === item.id);
              const uploading = item.state === 'uploading' || item.state === 'queued';
              const status =
                item.state === 'checking'
                  ? 'Checking…'
                  : item.state === 'uploading'
                    ? 'Uploading…'
                    : item.state === 'queued'
                      ? 'Waiting…'
                      : item.state === 'failed'
                        ? item.artifact
                          ? 'Check failed'
                          : 'Upload failed'
                        : item.size < 1024
                          ? `${item.size} B`
                          : fileSize(item.size);
              return (
                <div
                  className={`composer-file${item.state === 'failed' ? ' is-failed' : ''}`}
                  key={item.id}
                >
                  <Tooltip content={`${item.name} · ${item.size.toLocaleString()} bytes`}>
                    <button
                      type="button"
                      className="composer-file-open"
                      disabled={!preview}
                      aria-label={preview ? `Open ${item.name}` : item.name}
                      aria-current={drawer.selectedId === item.id || undefined}
                      aria-describedby={`attachment-status-${item.id}`}
                      onClick={(event) =>
                        drawer.open(
                          item.id,
                          { element: event.currentTarget, keyboard: event.detail === 0 },
                          'drafts',
                        )
                      }
                    >
                      <FileGlyph name={item.name} mimeType={item.mimeType} />
                      <span className="composer-file-name">{item.name}</span>
                      <Tooltip content={item.error}>
                        <span
                          className="composer-file-status"
                          id={`attachment-status-${item.id}`}
                          role="status"
                        >
                          {status}
                          {item.error && <span className="sr-only">: {item.error}</span>}
                        </span>
                      </Tooltip>
                    </button>
                  </Tooltip>
                  {item.state === 'failed' && (
                    <Tooltip content={item.error}>
                      <button
                        type="button"
                        className="composer-file-retry"
                        onClick={() => retryAttachment(item)}
                        aria-label={`Retry ${item.artifact ? 'checking' : 'uploading'} ${item.name}`}
                      >
                        <RotateCcw size={12} />
                        Retry
                      </button>
                    </Tooltip>
                  )}
                  <Tooltip content={`Remove ${item.name}`}>
                    <button
                      type="button"
                      className="composer-file-remove"
                      onClick={() => removeAttachment(item)}
                      aria-label={`Remove ${item.name}`}
                    >
                      <X size={14} />
                    </button>
                  </Tooltip>
                  {uploading && (
                    <span
                      className={`composer-file-progress${item.state === 'queued' ? ' is-queued' : ''}`}
                      role="progressbar"
                      aria-label={`${item.state === 'queued' ? 'Waiting to upload' : 'Uploading'} ${item.name}`}
                    >
                      <span />
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <EditorContent editor={editor} />
        <EditorFormatting editor={editor} underlineShortcut={false} />
        <span className="sr-only" id="composer-keyboard-hint">
          {touch
            ? `Return for a new line or list item. Use the send button${mac ? ', or Command plus Return,' : ''} to send.`
            : 'Enter to send. Shift or Alt plus Enter for a new line or list item.'}
        </span>
        <div className="composer-tools">
          <div className="composer-left">
            {active && hasRecording && (
              <VoiceRecorder
                recorder={recorder}
                sending={sendingAudio}
                destination={recordedFor.current ? dictationDestination(recordedFor.current) : ''}
                onDiscard={() => {
                  transcription.current?.abort();
                  recorder.discard();
                  focus();
                }}
              />
            )}
            <input
              ref={fileInput}
              type="file"
              tabIndex={-1}
              multiple
              className="sr-only"
              aria-label="Choose files"
              onChange={(event) => void upload(Array.from(event.target.files ?? []), 'picker')}
            />
          </div>
          <div className="composer-right">
            {!hasRecording && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Attach files"
                title="Attach files or paste an image"
                shortcut={shortcutLabel('u', mac)}
                aria-keyshortcuts={mac ? 'Meta+U' : 'Control+U'}
                onClick={() => fileInput.current?.click()}
              >
                <Paperclip size={16} />
              </Button>
            )}
            {voiceEnabled && recorder.supported ? <MicrophonePicker
              recorder={recorder}
              disabled={!active || hasRecording}
              triggerDisabled={!active || recordingPending || sendingAudio}
              hint={microphoneTitle}
              setupOpen={showAudioSetup}
              onSetupOpenChange={setShowAudioSetup}
              setup={<VoiceSetup error={recorder.error} onRetry={startRecording} />}
            >
              <Button
                type="button" variant="ghost" size="icon"
                className={`record-button${recorder.phase === 'recording' ? ' is-recording' : ''}${audioFailure ? ' has-error' : ''}`}
                aria-label={microphoneLabel} aria-description={microphoneTitle}
                aria-keyshortcuts="Shift+F10 Alt+ArrowDown"
                disabled={!active || recordingPending || sendingAudio}
                onClick={() => {
                  if (recorder.phase === 'recording') recorder.stop();
                  else if (audioFailure) setShowAudioSetup(true);
                  else startRecording();
                }}
              >
                {audioFailure ? <CircleAlert size={18} /> : recorder.phase === 'recording' ? <Square size={14} solid />
                  : recordingPending ? <LoaderCircle size={18} className="spin" /> : <Mic size={18} />}
              </Button>
            </MicrophonePicker> : speech && <Button
              type="button" variant="ghost" size="icon" className="record-button"
              aria-label="Dictation settings" title={(unavailable || 'Configure dictation') + ' Open Voice & audio settings.'}
              onClick={() => navigate('/settings/voice')}
            ><Mic size={18} /></Button>}
            {showStop && (
              <span className="stop-slot">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="stop-button"
                  aria-label="Stop all work"
                  title="Stop all work"
                  disabled={stopping}
                  onClick={onStop}
                >
                  <Square size={16} solid />
                </Button>
              </span>
            )}
            <Button
              type="submit"
              size="icon"
              className={`send-button${hasRecording ? ' send-audio-button' : ''}${recorder.phase === 'preview' ? ' transcribe-button' : ''}`}
              title={sendDisabled ? undefined : sendLabel}
              aria-label={sendLabel}
              disabled={sendDisabled}
            >
              {sendingAudio ? <LoaderCircle size={18} className="spin" /> : recorder.phase === 'preview' ? 'Transcribe' : <ArrowUp size={18} />}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
});
