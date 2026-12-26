import { FIREBASE } from '../config';
import { firestoreBackend } from './firestore';
import { MemoryStore } from './memory';
import type { RoomStore } from './types';
import { WriteBehindStore } from './writeBehind';

export function createStore(): RoomStore {
  if (!FIREBASE) return new MemoryStore();
  try {
    return new WriteBehindStore(firestoreBackend(FIREBASE.keyFile));
  } catch (error) {
    console.warn(`[storage] Firestore is not usable, keeping meetings in memory only: ${(error as Error).message}`);
    return new MemoryStore(false);
  }
}
