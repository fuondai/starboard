import { ApiError, AudioTranscriptionConfigMode, GoogleGenAI, Modality, ThinkingLevel, type Part, type Session } from '@google/genai';
import { z } from 'zod';
import { API_VERSION, MODELS, TIMING } from '../config';
import {
  IDEA_SYSTEM, PLACE_SYSTEM, SEARCH_SYSTEM, SUMMARY_SYSTEM, TRANSLATE_SYSTEM,
  ideaPrompt, ideaSchema, placePrompt, placeSchema, readIdea, readSummary, readTranslations, summaryPrompt, summarySchema, transcribeSystem, transcriptSchema, translatePrompt, translateSchema,
} from './prompts';
import { speechCode } from '../../shared/languages';
import { AiError, type LiveConnection, type LiveHandlers, type LiveOptions, type Provider } from './types';

const name = ({ client, model }: Route) => `${client.number} ${model}`;

export function toAiError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  const message = error instanceof Error ? error.message : String(error);
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 429 || /quota|resource.?exhausted|rate.?limit/i.test(message)) return new AiError('rate_limit', message);
  if (status === 401 || status === 403 || /api.?key|permission.?denied|unauthenticated/i.test(message)) return new AiError('bad_key', message);
  if (status === 404 || /not.?found|not supported|unsupported model/i.test(message)) return new AiError('not_found', message);
  if (status >= 500) return new AiError('unavailable', message);
  if (/abort|timeout|timed out/i.test(message)) return new AiError('timeout', message);
  return new AiError('other', message);
}

interface Client { ai: GoogleGenAI; /** Its place in the list, which is safe to log. */ number: number }
interface Route { client: Client; model: string }

export class GeminiProvider implements Provider {
  readonly mode = 'gemini' as const;
  private readonly clients: Client[];
  /** Set after the first model proves to be unavailable for this key. */
  private useLiveFallback = false;
  /** Models that ran out of quota, by key, and when to try them again. */
  private readonly restUntil = new Map<string, number>();

  /** The first key does the work, the others are spare. */
  constructor(apiKeys: string | string[]) {
    this.clients = [apiKeys].flat().map((apiKey, i) => ({ ai: new GoogleGenAI({ apiKey, httpOptions: { apiVersion: API_VERSION } }), number: i + 1 }));
  }

  get liveModel(): string {
    return this.useLiveFallback ? MODELS.liveFallback : MODELS.live;
  }

  openLive(options: LiveOptions, handlers: LiveHandlers): LiveConnection {
    let session: Session | null = null;
    let closed = false;
    const die = (error: unknown) => {
      if (closed) return;
      closed = true;
      session?.close();
      handlers.onDead(toAiError(error));
    };

    const connect = async ({ client, model }: Route): Promise<Session> => {
      let attemptFailed = false;
      let timer: NodeJS.Timeout | undefined;
      const pending = client.ai.live.connect({
        model,
        config: {
          responseModalities: [Modality.TEXT],
          realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
          inputAudioTranscription: {
            languageCodes: [...new Set([speechCode(options.lang), 'en-US'])],
            customVocabulary: options.vocabulary,
            mode: AudioTranscriptionConfigMode.VERBATIM,
          },
        },
        callbacks: {
          onmessage: (message) => {
            if (closed || attemptFailed) return;
            if (message.goAway) handlers.onGoAway?.();
            const content = message.serverContent;
            if (!content) return;
            if (content.interimInputTranscription?.text) handlers.onInterim(content.interimInputTranscription.text);
            const final = content.inputTranscription;
            if (final && (final.text || final.finished)) handlers.onFinal(final.text ?? '', final.finished === true);
            if (content.turnComplete) handlers.onTurnComplete();
          },
          onerror: (event) => {
            if (session && !attemptFailed) die(new Error(event.message || 'Live session error'));
          },
          onclose: (event) => {
            if (session && !attemptFailed) die(new Error(`Live session closed (${event.code}) ${event.reason}`));
          },
        },
      });
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new AiError('timeout', 'Live connection timed out')), TIMING.connectTimeoutMs);
      });
      try {
        return await Promise.race([pending, timeout]);
      } catch (error) {
        attemptFailed = true;
        void pending.then((late) => late.close()).catch(() => {});
        throw error;
      } finally {
        clearTimeout(timer);
      }
    };

    const ready = (async () => {
      const first = this.liveModel;
      const routes = this.available([first]);
      for (const [i, route] of routes.entries()) {
        try {
          session = await connect(route);
          break;
        } catch (error) {
          const reason = toAiError(error);
          this.rest(route, reason);
          console.warn(`[live] key ${route.client.number}: ${reason.kind}`);
          if (closed) throw reason;
          // Out of quota or refused: the next key may still work.
          if ((reason.kind === 'bad_key' || reason.kind === 'rate_limit') && i < routes.length - 1) continue;
          if (first === MODELS.liveFallback || reason.kind === 'bad_key' || reason.kind === 'rate_limit') throw reason;
          console.warn(`[live] ${first} unavailable (${reason.message}); trying ${MODELS.liveFallback}`);
          session = await connect({ client: route.client, model: MODELS.liveFallback });
          // Keep using the fallback only when the first model really does not exist for this key.
          if (reason.kind === 'not_found') this.useLiveFallback = true;
          break;
        }
      }
      if (!session) throw new AiError('rate_limit', 'No key can open a live session');
      if (closed) session.close();
    })().catch((error) => {
      die(error);
      throw toAiError(error);
    });
    ready.catch(() => {});

    const send = (input: Parameters<Session['sendRealtimeInput']>[0]) => {
      if (closed || !session) return;
      try {
        session.sendRealtimeInput(input);
      } catch (error) {
        die(error);
      }
    };

    return {
      ready,
      startActivity: () => send({ activityStart: {} }),
      sendAudio: (pcm) => send({ audio: { data: pcm.toString('base64'), mimeType: 'audio/pcm;rate=16000' } }),
      endActivity: () => send({ activityEnd: {} }),
      close: () => {
        closed = true;
        session?.close();
      },
    };
  }

  /** Rested models first in line; if all are resting, the one that wakes up first. */
  private available(models: string[]): Route[] {
    const routes = this.clients.flatMap((client) => models.map((model) => ({ client, model })));
    const until = (route: Route) => this.restUntil.get(name(route)) ?? 0;
    const awake = routes.filter((r) => until(r) <= Date.now());
    return awake.length ? awake : routes.sort((a, b) => until(a) - until(b)).slice(0, 1);
  }

  private rest(route: Route, reason: AiError): void {
    const refused = reason.kind === 'bad_key' && this.clients.length > 1;
    if (reason.kind !== 'rate_limit' && reason.kind !== 'not_found' && !refused) return;
    const seconds = Number(/retry in ([\d.]+)s/i.exec(reason.message)?.[1] ?? /"retryDelay":\s*"([\d.]+)s"/.exec(reason.message)?.[1]);
    const long = reason.kind === 'not_found' || refused || /PerDay/i.test(reason.message);
    this.restUntil.set(name(route), Date.now() + (long ? TIMING.longRestMs : seconds > 0 ? seconds * 1000 : TIMING.restMs));
  }

  /**
   * Structured JSON call. Models are tried in order. The next one starts as soon as the current one fails,
   * or after `hedgeMs` without an answer, and the first good answer wins. This hides overloaded models.
   */
  private json<T>(chain: string[], hedgeMs: number, system: string, parts: Part[], schema: z.ZodType<T>): Promise<T> {
    const { $schema: _ignored, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>;
    const routes = this.available(chain);
    const stop = new AbortController();
    const ask = async ({ client, model }: Route): Promise<T> => {
      const response = await client.ai.models.generateContent({
        model,
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction: system,
          responseMimeType: 'application/json',
          responseJsonSchema: jsonSchema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          abortSignal: AbortSignal.any([stop.signal, AbortSignal.timeout(TIMING.requestTimeoutMs)]),
          httpOptions: { retryOptions: { attempts: 1 } },
        },
      });
      let value: unknown;
      try {
        value = JSON.parse(response.text ?? '');
      } catch {
        throw new AiError('bad_response', 'The model did not return JSON');
      }
      const parsed = schema.safeParse(value);
      if (!parsed.success) throw new AiError('bad_response', 'The model returned an unexpected shape');
      return parsed.data;
    };
    return new Promise<T>((resolve, reject) => {
      let next = 0;
      let running = 0;
      let settled = false;
      let timer: NodeJS.Timeout | undefined;
      let firstError: AiError | null = null;
      const startNext = () => {
        clearTimeout(timer);
        const route = routes[next++];
        if (settled || !route) return;
        running++;
        if (next < routes.length) timer = setTimeout(startNext, hedgeMs);
        ask(route).then(
          (value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(value);
            stop.abort();
          },
          (error) => {
            if (settled) return;
            running--;
            const reason = toAiError(error);
            this.rest(route, reason);
            console.warn(`[ai] key ${route.client.number} ${route.model}: ${reason.kind}`);
            firstError ??= reason;
            if (next < routes.length) {
              // A refused key is refused for every model.
              while (reason.kind === 'bad_key' && routes[next]?.client === route.client) next++;
              if (next < routes.length) return startNext();
            }
            if (running > 0) return;
            settled = true;
            clearTimeout(timer);
            reject(firstError);
          },
        );
      };
      startNext();
    });
  }

  async transcribe(wav: Uint8Array, options: LiveOptions): Promise<string> {
    const parts: Part[] = [
      { text: options.vocabulary.length ? `Words that may occur: ${options.vocabulary.join(', ')}` : 'Transcribe the audio.' },
      { inlineData: { mimeType: 'audio/wav', data: Buffer.from(wav).toString('base64') } },
    ];
    return (await this.json(MODELS.fast, TIMING.audioHedgeMs, transcribeSystem(options.lang), parts, transcriptSchema)).text.trim();
  }

  idea: Provider['idea'] = async (input) =>
    readIdea(await this.json(MODELS.fast, TIMING.hedgeMs, IDEA_SYSTEM, [{ text: ideaPrompt(input) }], ideaSchema), input);

  translate: Provider['translate'] = async (texts, langs) =>
    readTranslations(await this.json(MODELS.fast, TIMING.placeHedgeMs, TRANSLATE_SYSTEM, [{ text: translatePrompt(texts, langs) }], translateSchema), texts.length, langs);

  place: Provider['place'] = async (card, others, topics) => {
    const { choices, ...answer } = await this.json(MODELS.place, TIMING.placeHedgeMs, PLACE_SYSTEM, [{ text: placePrompt(card, others, topics) }], placeSchema);
    return { ...answer, choices: choices.filter((c) => c.vi && c.en).slice(0, 4).map((c) => ({ textVi: c.vi, textEn: c.en, more: {} })) };
  };

  structured: Provider['structured'] = (kind, system, parts, schema) =>
    kind === 'soloCards'
      ? this.json(MODELS.place, TIMING.soloHedgeMs, system, parts, schema)
      : this.json(MODELS.summary, TIMING.summaryHedgeMs, system, parts, schema);

  /** Google Search and Maps need a key with billing. Without it they are asked again only once in a while. */
  search: Provider['search'] = async (query, inMaps) => {
    const tool = inMaps ? 'googleMaps' : 'googleSearch';
    if ((this.restUntil.get(tool) ?? 0) > Date.now()) return [];
    try {
      const response = await this.clients[0].ai.models.generateContent({
        model: MODELS.search,
        contents: query,
        config: {
          systemInstruction: SEARCH_SYSTEM,
          tools: [{ [tool]: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          abortSignal: AbortSignal.timeout(TIMING.requestTimeoutMs),
          httpOptions: { retryOptions: { attempts: 1 } },
        },
      });
      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      return chunks.flatMap((c) => c.maps?.uri ?? c.web?.uri ?? []);
    } catch (error) {
      const reason = toAiError(error);
      console.warn(`[suggest] ${tool}: ${reason.kind}, using Wikipedia instead`);
      if (reason.kind === 'rate_limit' || reason.kind === 'bad_key') this.restUntil.set(tool, Date.now() + TIMING.searchRestMs);
      throw reason;
    }
  };

  summary: Provider['summary'] = async (input) =>
    readSummary(await this.json(MODELS.summary, TIMING.summaryHedgeMs, SUMMARY_SYSTEM, [{ text: summaryPrompt(input) }], summarySchema));
}
