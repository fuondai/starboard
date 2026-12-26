// Live voice between people. Two implementations: a direct WebRTC mesh and LiveKit Cloud.
import type { SignalData } from '../../../shared/protocol';
import type { Participant } from '../../../shared/types';

export type PeerState = 'connecting' | 'connected' | 'failed';

export interface VoiceEvents {
  peers(states: Record<string, PeerState>): void;
  soundBlocked(blocked: boolean): void;
}

export interface VoiceTransport {
  readonly kind: 'mesh' | 'livekit';
  /** The microphone track to send. The transport uses its own clone. */
  setMic(track: MediaStreamTrack | null): void;
  setTalking(talking: boolean): void;
  /** False in "same room" mode: other people's voices are not played on this device. */
  setPlayback(playback: boolean): void;
  sync(participants: Participant[], selfId: string): void;
  signal(from: string, fromSeq: number, toSeq: number, data: SignalData): void;
  resumeSound(): void;
  /** Total audio bytes received from others (used by the automated test and the debug panel). */
  receivedBytes(): Promise<number>;
  close(): void;
}
