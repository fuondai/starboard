import type { RoomObserver, SavedRoom } from '../room/room';

/** Where meetings are saved. The server's memory stays the live copy; a store only follows behind. */
export interface RoomStore extends RoomObserver {
  readonly kind: 'memory' | 'firestore';
  /** False while saving or loading is failing. */
  readonly ok: boolean;
  onStatus(listener: (ok: boolean) => void): void;
  /** A meeting that is no longer in memory, or null. Rejects if the store cannot be read. */
  load(roomId: string): Promise<SavedRoom | null>;
  /** Tries to write everything that is still waiting. */
  flush(): Promise<void>;
}

/** The few document operations a database must offer. */
export interface DocumentBackend {
  set(path: string, data: object): Promise<void>;
  delete(path: string): Promise<void>;
  get(path: string): Promise<Record<string, unknown> | null>;
  list(collectionPath: string): Promise<Record<string, unknown>[]>;
}
