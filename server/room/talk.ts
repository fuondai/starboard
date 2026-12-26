// Talk turns: connects a participant's speech pipeline to the room (captions, speaking state, cards).
import type { Provider } from '../ai/types';
import { Speaker } from '../speech/speaker';
import type { Content } from './content';
import { send, type Person, type Room } from './room';

const CAPTION_INTERVAL_MS = 200; // at most 5 caption updates per second
const MAX_TURN_MS = 62000;

export class Talk {
  constructor(private readonly provider: Provider, private readonly content: Content) {}

  speakerFor(room: Room, person: Person): Speaker {
    person.speaker ??= new Speaker(
      this.provider,
      () => ({
        lang: person.lang,
        vocabulary: [...new Set([...[...room.people.values()].map((p) => p.name), ...room.terms])].slice(0, 106),
      }),
      {
        state: (state) => send(person.socket, { type: 'speech', state }),
        interim: (turnId, text) => this.caption(room, person, turnId, text),
        result: (turnId, text, via) => {
          if (!room.people.has(person.id)) return;
          this.clearCaption(room, person, turnId);
          this.content.addCard(room, person, text.slice(0, 2000), via, turnId);
          send(person.socket, { type: 'turn', turnId, outcome: 'done' });
        },
        empty: (turnId) => {
          this.clearCaption(room, person, turnId);
          send(person.socket, { type: 'turn', turnId, outcome: 'empty' });
        },
        failed: (turnId) => {
          this.clearCaption(room, person, turnId);
          send(person.socket, { type: 'turn', turnId, outcome: 'failed' });
        },
      },
    );
    return person.speaker;
  }

  start(room: Room, person: Person, turnId: string): void {
    const someoneElse = [...room.people.values()].some((p) => p !== person && p.speaking);
    if (room.voiceMode === 'same_room' && someoneElse) {
      send(person.socket, { type: 'turn', turnId, outcome: 'busy' });
      return;
    }
    if (person.turnId) this.end(room, person, person.turnId);
    person.turnId = turnId;
    person.speaking = true;
    person.handAt = null;
    person.turnLimit = setTimeout(() => this.end(room, person, turnId), MAX_TURN_MS);
    if (this.provider.mode !== 'none') this.speakerFor(room, person).start(turnId);
    room.broadcastPeople();
  }

  audio(person: Person, chunk: Buffer): void {
    if (person.turnId) person.speaker?.audio(chunk);
  }

  private stop(room: Room, person: Person, turnId: string): boolean {
    if (person.turnId !== turnId) return false;
    clearTimeout(person.turnLimit);
    person.turnId = null;
    person.speaking = false;
    room.broadcastPeople();
    return true;
  }

  cancel(room: Room, person: Person, turnId: string): void {
    if (!this.stop(room, person, turnId)) return;
    person.speaker?.cancel(turnId);
    this.clearCaption(room, person, turnId);
    send(person.socket, { type: 'turn', turnId, outcome: 'cancelled' });
  }

  end(room: Room, person: Person, turnId: string): void {
    if (!this.stop(room, person, turnId)) return;
    if (this.provider.mode === 'none') send(person.socket, { type: 'turn', turnId, outcome: 'no_key' });
    else person.speaker?.end(turnId);
  }

  private caption(room: Room, person: Person, turnId: string, text: string): void {
    clearTimeout(person.captionTimer);
    const publish = () => {
      person.captionAt = Date.now();
      room.broadcast({ type: 'caption', participantId: person.id, turnId, text });
    };
    const wait = person.captionAt + CAPTION_INTERVAL_MS - Date.now();
    if (wait <= 0) publish();
    else person.captionTimer = setTimeout(publish, wait);
  }

  private clearCaption(room: Room, person: Person, turnId: string): void {
    clearTimeout(person.captionTimer);
    room.broadcast({ type: 'caption', participantId: person.id, turnId, text: '' });
  }
}
