// Audio helpers shared by the browser and the server. Speech audio is 16 kHz, mono, 16-bit, little-endian.
export const TARGET_RATE = 16000;
export const CHUNK_SAMPLES = 1600; // 100 ms

/** Streaming resampler with a windowed-sinc low-pass filter, so it works with any device rate. */
export class Resampler {
  private readonly ratio: number;
  private readonly cutoff: number;
  private readonly half: number;
  private buffer: Float32Array = new Float32Array(0);
  private position: number;

  constructor(readonly inputRate: number, readonly outputRate: number = TARGET_RATE) {
    this.ratio = inputRate / outputRate;
    this.cutoff = Math.min(1, outputRate / inputRate) * 0.92;
    this.half = Math.ceil(8 / this.cutoff);
    this.buffer = new Float32Array(this.half);
    this.position = this.half;
  }

  process(input: Float32Array): Float32Array {
    if (this.inputRate === this.outputRate) return input.slice();
    const data = new Float32Array(this.buffer.length + input.length);
    data.set(this.buffer);
    data.set(input, this.buffer.length);
    const out: number[] = [];
    let pos = this.position;
    while (pos + this.half < data.length) {
      const first = Math.ceil(pos - this.half);
      let sum = 0;
      let weight = 0;
      for (let i = first; i <= pos + this.half; i++) {
        const d = i - pos;
        const x = Math.PI * this.cutoff * d;
        const sinc = x === 0 ? 1 : Math.sin(x) / x;
        const window = 0.5 + 0.5 * Math.cos((Math.PI * d) / (this.half + 1));
        const k = sinc * window;
        sum += data[i] * k;
        weight += k;
      }
      out.push(sum / weight);
      pos += this.ratio;
    }
    const drop = Math.max(0, Math.floor(pos - this.half));
    this.buffer = data.slice(drop);
    this.position = pos - drop;
    return Float32Array.from(out);
  }
}

export function floatToPcm16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    out[i] = Math.round(s < 0 ? s * 0x8000 : s * 0x7fff);
  }
  return out;
}

/** Collects samples and hands out fixed-size chunks. */
export class Chunker {
  private pending: number[] = [];
  constructor(private readonly size = CHUNK_SAMPLES) {}

  push(samples: Int16Array): Int16Array[] {
    for (const s of samples) this.pending.push(s);
    const chunks: Int16Array[] = [];
    while (this.pending.length >= this.size) chunks.push(Int16Array.from(this.pending.splice(0, this.size)));
    return chunks;
  }

  flush(): Int16Array | null {
    if (this.pending.length === 0) return null;
    return Int16Array.from(this.pending.splice(0));
  }
}

/** Keeps the most recent samples, so the first word is not cut off when the talk button is pressed. */
export class RollingBuffer {
  private data: number[] = [];
  constructor(private readonly capacity: number) {}

  push(samples: Int16Array): void {
    for (const s of samples) this.data.push(s);
    if (this.data.length > this.capacity) this.data.splice(0, this.data.length - this.capacity);
  }

  take(): Int16Array {
    return Int16Array.from(this.data.splice(0));
  }
}

export function encodeWav(pcm: Uint8Array, sampleRate = TARGET_RATE): Uint8Array {
  const out = new Uint8Array(44 + pcm.length);
  const view = new DataView(out.buffer);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) out[offset + i] = value.charCodeAt(i);
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
}

/** Reads a PCM WAV file (16-bit) and returns mono samples in the range -1..1 with the file's sample rate. */
export function decodeWav(file: Uint8Array): { samples: Float32Array; sampleRate: number } {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const tag = (offset: number) => String.fromCharCode(...file.subarray(offset, offset + 4));
  if (file.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file');
  let channels = 0;
  let sampleRate = 0;
  let bits = 0;
  for (let offset = 12; offset + 8 <= file.length; ) {
    const size = view.getUint32(offset + 4, true);
    if (tag(offset) === 'fmt ') {
      channels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bits = view.getUint16(offset + 22, true);
    } else if (tag(offset) === 'data') {
      if (bits !== 16 || channels < 1) throw new Error('Only 16-bit PCM WAV files are supported');
      const end = Math.min(file.length, offset + 8 + size);
      const frames = Math.floor((end - offset - 8) / (2 * channels));
      const samples = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let sum = 0;
        for (let c = 0; c < channels; c++) sum += view.getInt16(offset + 8 + (i * channels + c) * 2, true);
        samples[i] = sum / channels / 0x8000;
      }
      return { samples, sampleRate };
    }
    offset += 8 + size + (size % 2);
  }
  throw new Error('WAV file has no audio data');
}

/** Loudest 20 ms window (root mean square, 0..1). Used to skip presses that contain only silence. */
export function peakRms(pcm: Uint8Array): number {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const count = Math.floor(pcm.length / 2);
  let peak = 0;
  for (let start = 0; start < count; start += 320) {
    const end = Math.min(count, start + 320);
    let sum = 0;
    for (let i = start; i < end; i++) {
      const v = view.getInt16(i * 2, true) / 0x8000;
      sum += v * v;
    }
    peak = Math.max(peak, Math.sqrt(sum / (end - start)));
  }
  return peak;
}
