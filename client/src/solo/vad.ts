// Speech detector (Silero VAD). It runs in this browser and works for any language.
const CDN = 'https://cdn.jsdelivr.net/npm/';
const ORT = `${CDN}onnxruntime-web@1.22.0/dist/`;
const VAD = `${CDN}@ricky0123/vad-web@0.0.31/dist/`;

export interface Detector {
  start(): Promise<void>;
  destroy(): Promise<void>;
}

interface VadLibrary {
  MicVAD: {
    'new'(options: {
      model: 'v5';
      startOnLoad: false;
      baseAssetPath: string;
      onnxWASMBasePath: string;
      onFrameProcessed: (result: { isSpeech: number }, chunk: Float32Array) => void;
    }): Promise<Detector>;
  };
}

declare global {
  interface Window { vad?: VadLibrary }
}

/** The detector could not be downloaded. */
export class DetectorMissing extends Error {}

const script = (src: string) =>
  new Promise<void>((resolve, reject) => {
    const element = document.createElement('script');
    element.src = src;
    element.crossOrigin = 'anonymous';
    element.onload = () => resolve();
    element.onerror = () => {
      element.remove();
      reject(new DetectorMissing(src));
    };
    document.head.append(element);
  });

/** Downloads the detector the first time, asks for the microphone, and reports every 32 ms of sound. */
export async function listen(onChunk: (speech: number, chunk: Float32Array) => void): Promise<Detector> {
  if (!window.vad) {
    await script(`${ORT}ort.wasm.min.js`);
    await script(`${VAD}bundle.min.js`);
  }
  if (!window.vad) throw new DetectorMissing('vad');
  const detector = await window.vad.MicVAD.new({
    model: 'v5',
    startOnLoad: false,
    baseAssetPath: VAD,
    onnxWASMBasePath: ORT,
    onFrameProcessed: (result, chunk) => onChunk(result.isSpeech, chunk),
  });
  await detector.start();
  return detector;
}
