import type { RoomStore } from './types';

/** Default: nothing is saved, meetings end when the server stops. */
export class MemoryStore implements RoomStore {
  readonly kind = 'memory' as const;
  constructor(readonly ok = true) {}
  onStatus() {}
  room() {}
  participant() {}
  participantRemoved() {}
  topic() {}
  topicRemoved() {}
  card() {}
  link() {}
  cardRemoved() {}
  messageRemoved() {}
  linkRemoved() {}
  message() {}
  async load() {
    return null;
  }
  async flush() {}
}
