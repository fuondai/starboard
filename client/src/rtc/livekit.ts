// Voice through LiveKit Cloud. The participant identity is the Starboard participant id.
import { LocalAudioTrack, Room, RoomEvent, Track, DisconnectReason } from 'livekit-client';
import type { SignalData } from '../../../shared/protocol';
import type { Participant } from '../../../shared/types';
import type { PeerState, VoiceEvents, VoiceTransport } from './transport';

const CONNECT_TIMEOUT_MS = 10000;

export class LiveKitTransport implements VoiceTransport {
  readonly kind = 'livekit' as const;
  private readonly room = new Room();
  private local: LocalAudioTrack | null = null;
  private source: MediaStreamTrack | null = null;
  private readonly elements = new Set<HTMLMediaElement>();
  private connected = false;
  private closed = false;
  private talking = false;
  private playback = false;
  private work: Promise<void> = Promise.resolve();

  constructor(private readonly events: VoiceEvents, private readonly failed: () => void) {
    this.room.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind !== Track.Kind.Audio) return;
      const element = track.attach();
      element.muted = !this.playback;
      this.elements.add(element);
      document.body.appendChild(element);
    });
    this.room.on(RoomEvent.TrackUnsubscribed, (track) => {
      for (const element of track.detach()) {
        this.elements.delete(element);
        element.remove();
      }
    });
    this.room.on(RoomEvent.ParticipantConnected, () => this.report());
    this.room.on(RoomEvent.ParticipantDisconnected, () => this.report());
    this.room.on(RoomEvent.AudioPlaybackStatusChanged, () => this.events.soundBlocked(!this.room.canPlaybackAudio));
    this.room.on(RoomEvent.Disconnected, (reason) => {
      this.connected = false;
      this.report();
      // LiveKit reconnects on its own first. This event means it gave up.
      if (!this.closed && reason !== DisconnectReason.DUPLICATE_IDENTITY && navigator.onLine) this.failed();
    });
  }

  async connect(url: string, token: string): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.room.connect(url, token),
        new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('timeout')), CONNECT_TIMEOUT_MS))),
      ]);
      if (this.closed) return void this.room.disconnect();
      this.connected = true;
      this.report();
      this.publish();
      void this.room.startAudio().catch(() => this.events.soundBlocked(true));
    } catch (error) {
      console.warn('LiveKit connect failed', error);
      if (!this.closed) this.failed();
    } finally {
      clearTimeout(timer);
    }
  }

  setMic(source: MediaStreamTrack | null): void {
    this.source = source;
    this.publish();
  }

  /** Publishes one track, muted, from a clone so muting never touches the transcription track. */
  private publish(): void {
    this.work = this.work.then(async () => {
      if (!this.connected || this.closed) return;
      if (this.local) {
        await this.room.localParticipant.unpublishTrack(this.local, true);
        this.local = null;
      }
      if (!this.source || this.source.readyState !== 'live') return;
      const local = new LocalAudioTrack(this.source.clone(), undefined, true);
      await local.mute();
      await this.room.localParticipant.publishTrack(local, { source: Track.Source.Microphone, dtx: true });
      this.local = local;
      if (this.talking) await local.unmute();
    }).catch((error) => console.warn('LiveKit publish failed', error));
  }

  setTalking(talking: boolean): void {
    this.talking = talking;
    this.work = this.work.then(async () => {
      if (this.local) await (this.talking ? this.local.unmute() : this.local.mute());
    }).catch((error) => console.warn('LiveKit mute failed', error));
  }

  setPlayback(playback: boolean): void {
    this.playback = playback;
    for (const element of this.elements) element.muted = !playback;
  }

  sync(_participants: Participant[], _selfId: string): void {}
  signal(_from: string, _fromSeq: number, _toSeq: number, _data: SignalData): void {}

  private report(): void {
    const states: Record<string, PeerState> = {};
    for (const participant of this.room.remoteParticipants.values()) {
      states[participant.identity] = this.connected ? 'connected' : 'connecting';
    }
    this.events.peers(states);
  }

  resumeSound(): void {
    this.room.startAudio().then(() => this.events.soundBlocked(false)).catch(() => this.events.soundBlocked(true));
  }

  async receivedBytes(): Promise<number> {
    let total = 0;
    for (const participant of this.room.remoteParticipants.values()) {
      for (const publication of participant.audioTrackPublications.values()) {
        const report = await publication.track?.getRTCStatsReport();
        report?.forEach((entry) => {
          if (entry.type === 'inbound-rtp') total += entry.bytesReceived;
        });
      }
    }
    return total;
  }

  close(): void {
    this.closed = true;
    this.local?.stop();
    void this.room.disconnect();
    for (const element of this.elements) element.remove();
    this.elements.clear();
    this.events.peers({});
  }
}
