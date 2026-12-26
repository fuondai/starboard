import { API_KEYS, PROVIDER } from '../config';
import { FakeProvider } from './fake';
import { GeminiProvider } from './gemini';
import { AiError, type Provider } from './types';

/** Used when there is no key: everything that needs AI fails with a clear reason. */
export function noKeyProvider(): Provider {
  const fail = async (): Promise<never> => {
    throw new AiError('no_key', 'GEMINI_API_KEY is not set');
  };
  return {
    mode: 'none',
    openLive: () => ({ ready: fail(), startActivity() {}, sendAudio() {}, endActivity() {}, close() {} }),
    transcribe: fail,
    idea: fail,
    translate: fail,
    place: fail,
    search: fail,
    structured: fail,
    summary: fail,
  };
}

export function createProvider(): Provider {
  if (PROVIDER === 'fake') return new FakeProvider();
  if (PROVIDER === 'gemini') return new GeminiProvider(API_KEYS);
  return noKeyProvider();
}
