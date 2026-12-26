// npm run check [-- speech.wav [vi|en]]
// Tests Gemini, LiveKit and Firestore separately and prints OK, MISSING or FAILED with a reason.
// Secrets are never printed.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { GoogleGenAI } from '@google/genai';
import { RoomServiceClient } from 'livekit-server-sdk';
import { toLang, type Lang } from '../shared/languages';
import { CHUNK_SAMPLES, Resampler, TARGET_RATE, decodeWav, floatToPcm16 } from '../shared/pcm';
import { API_KEY, API_KEYS, API_VERSION, FIREBASE, LIVEKIT, MODELS, livekitConfigured } from '../server/config';
import { GeminiProvider, toAiError } from '../server/ai/gemini';
import { firestoreBackend } from '../server/store/firestore';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const scrub = (text: string) =>
  [...API_KEYS, LIVEKIT.apiKey, LIVEKIT.apiSecret]
    .filter((s) => s.length > 3)
    .reduce((out, secret) => out.split(secret).join('[hidden]'), text)
    .replace(/(key|access_token)=[^&\s]+/gi, '$1=[hidden]')
    .replace(/-----BEGIN[\s\S]*?(-----END[^-]*-----|$)/g, '[hidden]')
    .slice(0, 300);

let failures = 0;
const ok = (label: string, detail = '') => console.log(`  OK      ${label}${detail ? `: ${scrub(detail)}` : ''}`);
const missing = (label: string, detail: string) => console.log(`  MISSING ${label}: ${detail}`);
const failed = (label: string, detail: string) => {
  failures++;
  console.log(`  FAILED  ${label}: ${scrub(detail)}`);
};

const HINTS: Record<string, string> = {
  bad_key: 'the API key was rejected, check GEMINI_API_KEY',
  not_found: 'this model is not available for your key, set another model id in .env',
  rate_limit: 'quota or rate limit reached',
  timeout: 'no answer in time, check the network or proxy',
  unavailable: 'the service returned a server error',
};
const explain = (error: unknown) => {
  const e = toAiError(error);
  return `${HINTS[e.kind] ?? e.kind} (${/"message":\s*"([^"]+)"/.exec(e.message)?.[1] ?? e.message})`;
};

async function streamWav(provider: GeminiProvider, path: string | undefined, lang: Lang): Promise<string | null> {
  const pcm = path ? (() => {
    const { samples, sampleRate } = decodeWav(readFileSync(path));
    return floatToPcm16(new Resampler(sampleRate).process(samples));
  })() : null;
  let final = '';
  let firstInterim: number | null = null;
  let lastFinal = 0;
  let complete = false;
  let dead: Error | null = null;
  const connectStart = Date.now();
  const live = provider.openLive(
    { lang, vocabulary: [] },
    {
      onInterim: (text) => {
        firstInterim ??= Date.now();
        console.log(`          interim: ${text}`);
      },
      onFinal: (text) => {
        final += text;
        lastFinal = Date.now();
        console.log(`          final piece: ${text}`);
      },
      onTurnComplete: () => (complete = true),
      onDead: (error) => (dead = error),
    },
  );
  try {
    await live.ready;
    ok('Live session', `${provider.liveModel} connected in ${Date.now() - connectStart} ms`);
    if (!pcm) {
      missing('speech sample', 'no WAV file given, so transcription was not tested. Usage: npm run check -- speech.wav vi');
      return null;
    }
    const start = Date.now();
    live.startActivity();
    for (let i = 0; i < pcm.length; i += CHUNK_SAMPLES) {
      const chunk = pcm.subarray(i, i + CHUNK_SAMPLES);
      live.sendAudio(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
      await sleep((chunk.length / TARGET_RATE) * 1000);
    }
    live.endActivity();
    const released = Date.now();
    while (!complete && !dead && Date.now() - released < 8000) {
      if (lastFinal > released && Date.now() - lastFinal > 1500) break;
      await sleep(50);
    }
    if (dead) throw dead;
    if (!final.trim()) throw new Error('no final transcript received');
    ok('transcript', final.trim());
    console.log(`          first interim after start: ${firstInterim ? `${firstInterim - start} ms` : 'none'}`);
    console.log(`          last final piece after release: ${lastFinal - released} ms, "turn complete" signal: ${complete ? 'yes' : 'no'}`);
    return final.trim();
  } finally {
    live.close();
  }
}

async function checkGemini(): Promise<void> {
  console.log('Gemini');
  if (!API_KEY) return missing('GEMINI_API_KEY', 'add it to .env. Without it there is no speech to text or translation.');
  const [wavPath, langArg] = process.argv.slice(2);
  const lang = toLang(langArg ?? '', 'vi');
  const ai = new GoogleGenAI({ apiKey: API_KEY, httpOptions: { apiVersion: API_VERSION } });
  for (const model of new Set([MODELS.live, MODELS.liveFallback, ...MODELS.fast, ...MODELS.summary])) {
    try {
      await ai.models.get({ model, config: { abortSignal: AbortSignal.timeout(10000) } });
      ok(`model ${model}`);
    } catch (error) {
      // Every job has a backup model, so one missing model is only a note.
      console.log(`  note    model ${model}: ${scrub(explain(error))}`);
    }
  }
  const provider = new GeminiProvider(API_KEY);
  let transcript = 'Nên khảo sát sinh viên trước.';
  try {
    transcript = (await streamWav(provider, wavPath, lang)) ?? transcript;
  } catch (error) {
    failed('live transcription', explain(error));
  }
  try {
    const start = Date.now();
    const idea = await provider.idea({ text: transcript, speakerLang: lang, langs: [], context: [], terms: [] });
    ok('translation', `${Date.now() - start} ms: ${idea.texts.textVi} / ${idea.texts.textEn} [${idea.title.textVi} / ${idea.title.textEn}]`);
  } catch (error) {
    failed('translation', explain(error));
  }
  try {
    const start = Date.now();
    const { links } = await provider.place(
      { id: 'new', topicId: null, author: 'Ali', textVi: 'Chúng ta nên phỏng vấn người dùng trước.', textEn: 'We should interview users first.' },
      [{ id: 'c1', topicId: 't1', author: 'Linh', textVi: 'Nên khảo sát sinh viên trước.', textEn: 'We should survey students first.' }],
      [{ id: 't1', title: { textVi: 'Tìm hiểu người dùng', textEn: 'User research', more: {} }, createdAt: 0 }],
    );
    ok('idea link', `${Date.now() - start} ms: ${JSON.stringify(links)}`);
  } catch (error) {
    failed('idea link', explain(error));
  }
}

async function checkLiveKit(): Promise<void> {
  console.log('\nLiveKit (optional)');
  if (!livekitConfigured) {
    const absent = Object.entries({ LIVEKIT_URL: LIVEKIT.url, LIVEKIT_API_KEY: LIVEKIT.apiKey, LIVEKIT_API_SECRET: LIVEKIT.apiSecret })
      .filter(([, value]) => !value)
      .map(([name]) => name);
    return missing(absent.join(', '), 'voice uses the direct WebRTC mesh.');
  }
  try {
    const client = new RoomServiceClient(LIVEKIT.url.replace(/^ws/, 'http'), LIVEKIT.apiKey, LIVEKIT.apiSecret);
    const rooms = await Promise.race([
      client.listRooms(),
      sleep(10000).then(() => Promise.reject(new Error('no answer within 10 s, check LIVEKIT_URL and the network'))),
    ]);
    ok('list rooms', `${rooms.length} active`);
  } catch (error) {
    failed('list rooms', (error as Error).message);
  }
}

async function checkFirestore(): Promise<void> {
  console.log('\nFirestore (optional)');
  if (!FIREBASE) return missing('FIREBASE_SERVICE_ACCOUNT_PATH', 'meetings are kept in memory and end when the server stops.');
  try {
    const db = firestoreBackend(FIREBASE.keyFile);
    const path = `_starboard_check/${randomUUID()}`;
    const limit = <T>(work: Promise<T>) =>
      Promise.race([work, sleep(10000).then(() => Promise.reject(new Error('no answer within 10 s')))]);
    await limit(db.set(path, { at: Date.now() }));
    ok('write');
    if (!(await limit(db.get(path)))) throw new Error('the document could not be read back');
    ok('read');
    await limit(db.delete(path));
    ok('delete');
  } catch (error) {
    failed('write, read, delete', `${(error as Error).message}. Is the Firestore database created and the service account from the same project?`);
  }
}

await checkGemini();
await checkLiveKit();
await checkFirestore();
process.exit(failures || !API_KEY ? 1 : 0);
