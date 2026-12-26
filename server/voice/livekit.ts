// LiveKit Cloud: the server only issues short, room-limited tokens. Secrets stay here.
import { AccessToken } from 'livekit-server-sdk';
import { LIVEKIT, livekitConfigured } from '../config';

export interface LiveKitVoice {
  url: string;
  token(roomId: string, identity: string, name: string): Promise<string>;
}

export function createLiveKit(): LiveKitVoice | null {
  if (!livekitConfigured) return null;
  return {
    url: LIVEKIT.url,
    async token(roomId, identity, name) {
      const token = new AccessToken(LIVEKIT.apiKey, LIVEKIT.apiSecret, { identity, name, ttl: '6h' });
      token.addGrant({ roomJoin: true, room: `starboard-${roomId}`, canPublish: true, canSubscribe: true, canPublishData: false });
      return token.toJwt();
    },
  };
}
