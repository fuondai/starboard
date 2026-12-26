// WebRTC audio mesh (up to 6 people), signalled over the room WebSocket with perfect negotiation.
// Between two people, the one who connected later makes the first offer.
import type { SignalData } from '../../../shared/protocol';
import type { Participant } from '../../../shared/types';
import type { PeerState, VoiceEvents, VoiceTransport } from './transport';

interface Peer {
  pc: RTCPeerConnection;
  peerSeq: number;
  selfSeq: number;
  initiator: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  sender: RTCRtpSender | null;
  audio: HTMLAudioElement;
  queue: Promise<void>;
}

const ICE: RTCConfiguration = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };

export class MeshTransport implements VoiceTransport {
  readonly kind = 'mesh' as const;
  private readonly peers = new Map<string, Peer>();
  private track: MediaStreamTrack | null = null;
  private talking = false;
  private playback = false;
  private selfSeq = 0;

  constructor(
    private readonly send: (to: string, data: SignalData) => void,
    private readonly events: VoiceEvents,
  ) {}

  setMic(source: MediaStreamTrack | null): void {
    this.track?.stop();
    this.track = source?.clone() ?? null;
    this.apply();
  }

  setTalking(talking: boolean): void {
    this.talking = talking;
    this.apply();
  }

  private apply(): void {
    // Without a track nothing at all is sent, so a released button really means silence on the network.
    for (const peer of this.peers.values()) {
      peer.sender?.replaceTrack(this.talking ? this.track : null).catch((e) => console.warn('replaceTrack', e));
    }
  }

  setPlayback(playback: boolean): void {
    this.playback = playback;
    for (const peer of this.peers.values()) peer.audio.muted = !playback;
  }

  sync(participants: Participant[], selfId: string): void {
    const self = participants.find((p) => p.id === selfId);
    if (!self) return;
    this.selfSeq = self.seq;
    const online = new Map(participants.filter((p) => p.online && p.id !== selfId).map((p) => [p.id, p]));
    for (const [id, peer] of this.peers) {
      const person = online.get(id);
      if (!person || person.seq > peer.peerSeq || peer.selfSeq !== this.selfSeq) this.drop(id);
    }
    for (const person of online.values()) {
      if (!this.peers.has(person.id) && this.selfSeq > person.seq) this.open(person.id, person.seq, true);
    }
    this.report();
  }

  signal(from: string, fromSeq: number, toSeq: number, data: SignalData): void {
    if (this.selfSeq && toSeq !== this.selfSeq) return;
    this.selfSeq = toSeq;
    let peer = this.peers.get(from);
    if (peer && fromSeq < peer.peerSeq) return;
    if (!peer || fromSeq > peer.peerSeq) {
      this.drop(from);
      peer = this.open(from, fromSeq, false);
    }
    const target = peer;
    target.queue = target.queue.then(() => this.receive(from, target, data)).catch((e) => console.warn('signal', e));
  }

  private async receive(id: string, peer: Peer, { description, candidate }: SignalData): Promise<void> {
    const { pc } = peer;
    if (pc.signalingState === 'closed') return;
    if (description) {
      const collision = description.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable');
      peer.ignoreOffer = peer.initiator && collision; // the initiator is the impolite side
      if (peer.ignoreOffer) return;
      await pc.setRemoteDescription(description);
      if (description.type === 'offer') {
        const transceiver = pc.getTransceivers()[0];
        if (transceiver && !peer.sender) {
          transceiver.direction = 'sendrecv';
          peer.sender = transceiver.sender;
          if (this.talking) await peer.sender.replaceTrack(this.track);
        }
        await pc.setLocalDescription();
        this.send(id, { description: pc.localDescription!.toJSON() });
      }
    } else if (candidate) {
      try {
        await pc.addIceCandidate(candidate);
      } catch (error) {
        if (!peer.ignoreOffer) throw error;
      }
    }
  }

  private open(id: string, peerSeq: number, initiator: boolean): Peer {
    const pc = new RTCPeerConnection(ICE);
    const audio = new Audio();
    audio.autoplay = true;
    audio.muted = !this.playback;
    const peer: Peer = {
      pc, peerSeq, selfSeq: this.selfSeq, initiator, makingOffer: false, ignoreOffer: false, sender: null, audio,
      queue: Promise.resolve(),
    };
    this.peers.set(id, peer);
    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        this.send(id, { description: pc.localDescription!.toJSON() });
      } catch (error) {
        console.warn('negotiation', error);
      } finally {
        peer.makingOffer = false;
      }
    };
    pc.onicecandidate = (event) => {
      if (event.candidate) this.send(id, { candidate: event.candidate.toJSON() });
    };
    pc.ontrack = (event) => {
      audio.srcObject = new MediaStream([event.track]);
      audio.play().catch(() => this.events.soundBlocked(true));
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') pc.restartIce();
      this.report();
    };
    if (initiator) {
      peer.sender = pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
      if (this.talking) void peer.sender.replaceTrack(this.track);
    }
    return peer;
  }

  private drop(id: string): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    peer.pc.onconnectionstatechange = null;
    peer.pc.close();
    peer.audio.srcObject = null;
    this.peers.delete(id);
  }

  private report(): void {
    const states: Record<string, PeerState> = {};
    for (const [id, { pc }] of this.peers) {
      states[id] = pc.connectionState === 'connected' ? 'connected' : pc.connectionState === 'failed' ? 'failed' : 'connecting';
    }
    this.events.peers(states);
  }

  resumeSound(): void {
    Promise.all([...this.peers.values()].map((p) => (p.audio.srcObject ? p.audio.play() : undefined)))
      .then(() => this.events.soundBlocked(false))
      .catch(() => this.events.soundBlocked(true));
  }

  async receivedBytes(): Promise<number> {
    let total = 0;
    for (const { pc } of this.peers.values()) {
      (await pc.getStats()).forEach((report) => {
        if (report.type === 'inbound-rtp' && report.kind === 'audio') total += report.bytesReceived;
      });
    }
    return total;
  }

  close(): void {
    for (const id of [...this.peers.keys()]) this.drop(id);
    this.track?.stop();
    this.track = null;
    this.events.peers({});
  }
}
