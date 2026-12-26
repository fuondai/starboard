import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { floatToPcm16 } from '../../shared/pcm';
import { AiError, type LiveHandlers, type Provider } from '../../server/ai/types';
import { Speaker } from '../../server/speech/speaker';
import { TurnTranscript, joinPieces } from '../../server/speech/transcript';

const loud = Buffer.from(floatToPcm16(Float32Array.from({ length: 16000 }, (_, i) => 0.3 * Math.sin(i / 5))).buffer);

/** A provider whose Live sessions are driven by hand. */
function scripted() {
  const sessions: { handlers: LiveHandlers; log: string[]; closed: boolean }[] = [];
  const transcribe = vi.fn(async () => 'from the recording');
  const provider = {
    mode: 'gemini',
    openLive(_: unknown, handlers: LiveHandlers) {
      const session = { handlers, log: [] as string[], closed: false };
      sessions.push(session);
      return {
        ready: Promise.resolve(),
        startActivity: () => session.log.push('start'),
        sendAudio: () => session.log.push('audio'),
        endActivity: () => session.log.push('end'),
        close: () => (session.closed = true),
      };
    },
    transcribe,
  } as unknown as Provider;
  const results: string[] = [];
  const speaker = new Speaker(provider, () => ({ lang: 'vi', vocabulary: [] }), {
    state: () => {},
    interim: () => {},
    result: (id, text, via) => results.push(`${id}:${via}:${text}`),
    empty: (id) => results.push(`${id}:empty`),
    failed: (id) => results.push(`${id}:failed`),
  });
  return { speaker, sessions, results, transcribe };
}

const talk = async (speaker: Speaker, id: string, audio = loud) => {
  speaker.start(id);
  await vi.advanceTimersByTimeAsync(0);
  speaker.audio(audio);
  speaker.end(id);
};

describe('talk turns', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('rejects late and duplicate pieces after a turn is closed', () => {
    const t = new TurnTranscript();
    expect(t.addFinal('Nên khảo sát')).toBe(true);
    expect(t.close()).toBe(true);
    expect(t.close()).toBe(false);
    expect(t.addFinal('again')).toBe(false);
    expect(t.addInterim('again')).toBe(false);
    expect(t.finalText).toBe('Nên khảo sát');
    expect(joinPieces('Nên khảo sát', 'sinh viên trước.')).toBe('Nên khảo sát sinh viên trước.');
  });

  it('collects final pieces until the turn completes and reports once', async () => {
    const { speaker, sessions, results } = scripted();
    speaker.warmUp();
    await talk(speaker, 't1');
    const live = sessions[0];
    expect(live.log).toEqual(['start', 'audio', 'end']);
    live.handlers.onFinal('Nên khảo sát', false);
    live.handlers.onFinal('sinh viên trước.', false);
    live.handlers.onTurnComplete();
    live.handlers.onFinal('sinh viên trước.', false);
    live.handlers.onTurnComplete();
    await vi.advanceTimersByTimeAsync(10000);
    expect(results).toEqual(['t1:live:Nên khảo sát sinh viên trước.']);
    expect(sessions).toHaveLength(1); // the clean session is reused
    speaker.dispose();
  });

  it('falls back to the recording after 4 s, and a late Live result makes no second card', async () => {
    const { speaker, sessions, results, transcribe } = scripted();
    speaker.warmUp();
    await talk(speaker, 't1');
    await vi.advanceTimersByTimeAsync(3900);
    expect(results).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    sessions[0].handlers.onFinal('late', true);
    sessions[0].handlers.onTurnComplete();
    await vi.advanceTimersByTimeAsync(10000);
    expect(results).toEqual(['t1:fallback:from the recording']);
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(sessions[0].closed).toBe(true);
    speaker.dispose();
  });

  it('does not wait for the timeout when the text was already final at release', async () => {
    const { speaker, sessions, results } = scripted();
    speaker.warmUp();
    speaker.start('t1');
    await vi.advanceTimersByTimeAsync(0);
    speaker.audio(loud);
    sessions[0].handlers.onFinal('đã xong', false);
    speaker.end('t1');
    await vi.advanceTimersByTimeAsync(1300);
    expect(results).toEqual(['t1:live:đã xong']);
    speaker.dispose();
  });

  it('keeps texts apart when the next turn starts before the last one is final', async () => {
    const { speaker, sessions, results } = scripted();
    speaker.warmUp();
    await talk(speaker, 't1');
    await talk(speaker, 't2');
    expect(sessions).toHaveLength(2);
    sessions[1].handlers.onFinal('second', false);
    sessions[1].handlers.onTurnComplete();
    sessions[0].handlers.onFinal('first', false);
    sessions[0].handlers.onTurnComplete();
    expect(results).toEqual(['t2:live:second', 't1:live:first']);
    speaker.dispose();
  });

  it('uses the recording when the session dies, and reconnects', async () => {
    const { speaker, sessions, results } = scripted();
    speaker.warmUp();
    speaker.start('t1');
    await vi.advanceTimersByTimeAsync(0);
    speaker.audio(loud);
    sessions[0].handlers.onDead(new AiError('unavailable', 'boom'));
    speaker.audio(loud);
    speaker.end('t1');
    await vi.advanceTimersByTimeAsync(3000);
    expect(results).toEqual(['t1:fallback:from the recording']);
    expect(sessions.length).toBeGreaterThan(1);
    speaker.dispose();
  });

  it('makes nothing from silence or a very short press', async () => {
    const { speaker, results, transcribe } = scripted();
    speaker.warmUp();
    await talk(speaker, 'silent', Buffer.alloc(32000));
    await talk(speaker, 'short', loud.subarray(0, 3200));
    await vi.advanceTimersByTimeAsync(10000);
    expect(results).toEqual(['silent:empty', 'short:empty']);
    expect(transcribe).not.toHaveBeenCalled();
    speaker.dispose();
  });

  it('reports failure when both paths fail', async () => {
    const { speaker, results, transcribe } = scripted();
    transcribe.mockRejectedValueOnce(new Error('offline'));
    speaker.warmUp();
    await talk(speaker, 't1');
    await vi.advanceTimersByTimeAsync(5000);
    expect(results).toEqual(['t1:failed']);
    speaker.dispose();
  });
});
