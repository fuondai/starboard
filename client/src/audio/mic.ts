// The microphone: permission, device choice, level meter, and 16 kHz PCM capture from its own track clone.
import { CHUNK_SAMPLES, Chunker, Resampler, RollingBuffer, TARGET_RATE, floatToPcm16 } from '../../../shared/pcm';

export type MicState = 'off' | 'starting' | 'on' | 'denied' | 'error' | 'insecure';

const PRE_ROLL_SAMPLES = TARGET_RATE * 0.3;

export class Mic {
  private stream: MediaStream | null = null;
  private capture: MediaStreamTrack | null = null;
  private context: AudioContext | null = null;
  private nodes: AudioNode[] = [];
  private readonly rolling = new RollingBuffer(PRE_ROLL_SAMPLES);
  private chunker = new Chunker(CHUNK_SAMPLES);
  private sink: ((pcm: Int16Array) => void) | null = null;
  private generation = 0;
  state: MicState = 'off';
  deviceId = localStorage.getItem('starboard.mic') ?? '';
  readonly levelListeners = new Set<(level: number) => void>();

  constructor(private readonly changed: () => void) {
    const resume = () => void this.context?.resume();
    window.addEventListener('pointerdown', resume, true);
    window.addEventListener('keydown', resume, true);
  }

  get track(): MediaStreamTrack | null {
    return this.stream?.getAudioTracks()[0] ?? null;
  }

  private set(state: MicState): void {
    this.state = state;
    this.changed();
  }

  async enable(deviceId = this.deviceId): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) return this.set('insecure');
    const generation = ++this.generation;
    this.release();
    this.set('starting');
    try {
      const audio: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { ...audio, deviceId: { exact: deviceId } } : audio });
      } catch (error) {
        if (!deviceId || (error as DOMException).name === 'NotAllowedError') throw error;
        stream = await navigator.mediaDevices.getUserMedia({ audio }); // the saved device is gone
      }
      if (generation !== this.generation) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      this.deviceId = stream.getAudioTracks()[0].getSettings().deviceId ?? '';
      localStorage.setItem('starboard.mic', this.deviceId);
      const context = new AudioContext();
      this.context = context;
      await context.audioWorklet.addModule('/pcm-worklet.js');
      if (generation !== this.generation) return;
      this.capture = stream.getAudioTracks()[0].clone();
      const source = context.createMediaStreamSource(new MediaStream([this.capture]));
      const worklet = new AudioWorkletNode(context, 'pcm-capture', { numberOfOutputs: 0 });
      const resampler = new Resampler(context.sampleRate);
      worklet.port.onmessage = (event: MessageEvent<Float32Array>) => this.take(resampler, event.data);
      source.connect(worklet);
      this.nodes = [source, worklet];
      void context.resume();
      stream.getAudioTracks()[0].addEventListener('ended', () => {
        if (generation === this.generation) {
          this.release();
          this.set('error');
        }
      });
      this.set('on');
    } catch (error) {
      if (generation !== this.generation) return;
      console.warn('Microphone:', error);
      this.release();
      this.set((error as DOMException).name === 'NotAllowedError' ? 'denied' : 'error');
    }
  }

  private take(resampler: Resampler, block: Float32Array): void {
    let sum = 0;
    for (const v of block) sum += v * v;
    const level = Math.min(1, Math.sqrt(sum / block.length) * 5);
    for (const listener of this.levelListeners) listener(level);
    const pcm = floatToPcm16(resampler.process(block));
    if (!this.sink) return this.rolling.push(pcm);
    for (const chunk of this.chunker.push(pcm)) this.sink(chunk);
  }

  /** Sends the last 300 ms first, then live chunks. */
  startSending(sink: (pcm: Int16Array) => void): void {
    this.chunker = new Chunker(CHUNK_SAMPLES);
    const preRoll = this.rolling.take();
    if (preRoll.length) sink(preRoll);
    this.sink = sink;
  }

  stopSending(): void {
    const rest = this.chunker.flush();
    if (rest) this.sink?.(rest);
    this.sink = null;
  }

  private release(): void {
    this.sink = null;
    this.rolling.take();
    for (const node of this.nodes) node.disconnect();
    this.nodes = [];
    this.capture?.stop();
    this.capture = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.context?.close();
    this.context = null;
  }

  disable(): void {
    this.generation++;
    this.release();
    this.set('off');
  }
}
