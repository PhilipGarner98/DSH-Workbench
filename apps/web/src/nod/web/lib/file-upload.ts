import type { Artifact } from '../../shared/contracts';
import { api } from './api';

/** Upload bytes through the native Harness route and resolve its session-bound receipt. */
export async function uploadFile(threadId: string, file: File, signal: AbortSignal): Promise<Artifact> {
  const query = new URLSearchParams({ sessionId: threadId, name: file.name });
  if (['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type)) query.set('mediaType', file.type);
  const response = await fetch(`/api/session/uploadFileBinary?${query}`, {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream' }, body: file, signal,
  });
  if (!response.ok) throw new Error(`The file could not be uploaded (${response.status}).`);
  const result = await response.json();
  if (!result.ok || typeof result.value?.receiptId !== 'string') throw new Error(result.error?.message ?? 'The upload was refused.');
  const [artifact] = await api<Artifact[]>('/api/uploads/renew', {
    method: 'POST', signal, body: JSON.stringify({ threadId, ids: [result.value.receiptId] }),
  });
  if (!artifact) throw new Error('The receiving session could not retain the upload. Choose the file again.');
  return artifact;
}
