import { api } from './api';

export interface SpeechStatus {
  transcription: boolean;
  providerId: string | null;
  providerName: string | null;
  location: 'host-local' | 'cloud' | null;
  language: string;
  providers: { id: string; languages: string[] }[];
  maxAudioBytes: number;
  maxDurationSeconds: number;
  reason: string | null;
}

export function dictationSource(status: SpeechStatus | null) {
  if (!status?.transcription || !status.providerId || !status.providerName || !status.location) return null;
  const provider = status.providers.find(item => item.id === status.providerId);
  if (!provider) return null;
  return {
    id: status.providerId,
    name: status.providerName,
    location: status.location,
    language: provider.languages.includes(status.language) ? status.language : 'auto',
  };
}

export type DictationSource = NonNullable<ReturnType<typeof dictationSource>>;

export function dictationDestination(source: DictationSource) {
  return source.name + (source.location === 'cloud' ? ' (cloud)' : ' (on your Harness host)');
}

export function transcribeDictation(file: File, source: DictationSource, signal: AbortSignal) {
  return api<{ text: string }>('/api/speech/transcribe', {
    method: 'POST',
    headers: {
      'Content-Type': 'audio/wav',
      'X-Steve-Speech-Provider': source.id,
      'X-Steve-Speech-Location': source.location,
      'X-Steve-Speech-Language': source.language,
    },
    body: file,
    signal,
  });
}
