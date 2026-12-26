import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ProviderMode } from '../shared/types';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = join(ROOT, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = process.env;

const list = (value: string | undefined, fallback: string[]) =>
  value?.split(',').map((m) => m.trim()).filter(Boolean) ?? fallback;

/** The Live transcription models only exist on v1beta. */
export const API_VERSION = 'v1beta';

export const MODELS = {
  live: env.STARBOARD_LIVE_MODEL || 'gemini-transcribe-live-1',
  liveFallback: env.STARBOARD_LIVE_FALLBACK_MODEL || 'gemini-3.5-transcribe-live',
  /** Translation and the WAV fallback: fastest first, the next one takes over when slow, failing or out of quota. */
  fast: list(env.STARBOARD_FAST_MODELS, ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3-flash-preview']),
  /** Finds pages with Google Search or Maps. Works only with a key that has billing. */
  search: env.STARBOARD_SEARCH_MODEL || 'gemini-3.5-flash-lite',
  /** Links and topics. The most careful of the fast models goes first here. `fast` starts with another one, because every model has its own quota. */
  place: list(env.STARBOARD_PLACE_MODELS, ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3-flash-preview']),
  /** Helium has a small free quota, so it only steps in when the others fail. */
  summary: list(env.STARBOARD_SUMMARY_MODELS, ['gemini-3.5-flash-lite', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-helium']),
};

export const TIMING = {
  /** Wait this long after release for a final transcript before using the WAV fallback. */
  finalTimeoutMs: 4000,
  /** After the last final piece, wait this long for more if the model sends no "turn complete". */
  quietMs: 400,
  /** At release, if all text is already final, wait this long for more. */
  settledMs: 1200,
  sessionRenewMs: 8 * 60 * 1000,
  requestTimeoutMs: 20000,
  hedgeMs: 1500,
  placeHedgeMs: 3000,
  audioHedgeMs: 3000,
  summaryHedgeMs: 7000,
  /** Up to a minute of audio takes the models longer than a sentence. */
  soloHedgeMs: 6000,
  connectTimeoutMs: 8000,
  /** The notes update themselves after this many new cards and messages, once it has been quiet for a moment. */
  notesEvery: 4,
  notesQuietMs: 3000,
  /** Gathers texts for this long before they are translated into the other languages of the room. */
  fillQuietMs: 300,
  /** Waits before a card is tried again by itself after an overload or a used-up quota. */
  retryMs: [8000, 20000, 45000],
  /** A model that ran out of quota is left alone for this long, unless the API names a time. */
  restMs: 20000,
  searchRestMs: 10 * 60 * 1000,
  longRestMs: 60 * 60 * 1000,
};

/** The first key does the work. Spare keys, after commas, step in when it fails or has used up its quota. */
export const API_KEYS = [...new Set((env.GEMINI_API_KEY || '').split(',').map((key) => key.trim()).filter(Boolean))];
export const API_KEY = API_KEYS[0] ?? '';
export const PROVIDER: ProviderMode = env.STARBOARD_PROVIDER === 'fake' ? 'fake' : API_KEY ? 'gemini' : 'none';
export const PORT = Number(env.PORT) || 3000;

export const LIVEKIT = {
  url: (env.LIVEKIT_URL || '').trim(),
  apiKey: (env.LIVEKIT_API_KEY || '').trim(),
  apiSecret: (env.LIVEKIT_API_SECRET || '').trim(),
};
export const livekitConfigured = Boolean(LIVEKIT.url && LIVEKIT.apiKey && LIVEKIT.apiSecret);

const defaultAccount = join(ROOT, 'secrets', 'firebase-service-account.json');
const accountPath = (env.FIREBASE_SERVICE_ACCOUNT_PATH || '').trim();

/** Where the Firestore credentials come from, or null to keep meetings in memory only. */
export const FIREBASE: { keyFile: string | null } | null = accountPath
  ? { keyFile: resolve(ROOT, accountPath) }
  : env.GOOGLE_APPLICATION_CREDENTIALS
    ? { keyFile: null }
    : existsSync(defaultAccount)
      ? { keyFile: defaultAccount }
      : null;
