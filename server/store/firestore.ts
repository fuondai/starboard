// Cloud Firestore through the Admin SDK, on the server only. Browsers never talk to the database.
import { readFileSync } from 'node:fs';
import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { initializeFirestore } from 'firebase-admin/firestore';
import type { DocumentBackend } from './types';

export function firestoreBackend(keyFile: string | null): DocumentBackend {
  let credential;
  let projectId: string | undefined;
  if (keyFile) {
    let account: { project_id?: string };
    try {
      account = JSON.parse(readFileSync(keyFile, 'utf8'));
    } catch (error) {
      // Never include file content in the message.
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
      throw new Error(missing ? `Service account file not found: ${keyFile}` : `Service account file is not valid JSON: ${keyFile}`);
    }
    credential = cert(keyFile);
    projectId = account.project_id;
  } else {
    credential = applicationDefault();
  }
  const app = getApps()[0] ?? initializeApp({ credential, projectId });
  // REST instead of gRPC: it also works behind campus and company proxies.
  const db = initializeFirestore(app, { preferRest: true });
  return {
    set: async (path, data) => void (await db.doc(path).set(data as Record<string, unknown>)),
    delete: async (path) => void (await db.doc(path).delete()),
    get: async (path) => (await db.doc(path).get()).data() ?? null,
    list: async (path) => (await db.collection(path).get()).docs.map((d) => d.data()),
  };
}
