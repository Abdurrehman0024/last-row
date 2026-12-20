"use client";

// Keeps recorded audio on the device until its upload succeeds, so a failed upload or a
// reload doesn't lose the take. Keyed by recording id (or a local id before the server
// created the row). Every call fails soft: private browsing or blocked storage just means
// the audio lives in memory only.

export type Pending = {
  key: string; // recording id, or "local-<time>" before the row exists
  recordingId: string | null;
  blob: Blob;
  mimeType: string;
  seconds: number;
  savedAt: number;
};

const DB = "last-row";
const STORE = "pending-audio";

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "key" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await open();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => {
        db.close();
        resolve(req.result ?? null);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function savePending(p: Pending): Promise<boolean> {
  return (await run("readwrite", (s) => s.put(p))) !== null;
}

export async function deletePending(key: string): Promise<void> {
  await run("readwrite", (s) => s.delete(key));
}

export async function listPending(): Promise<Pending[]> {
  return ((await run("readonly", (s) => s.getAll())) as Pending[] | null) ?? [];
}

/** Move a take from its local key to its recording id once the server created the row. */
export async function rekeyPending(p: Pending, recordingId: string): Promise<Pending> {
  const next = { ...p, key: recordingId, recordingId };
  if (await savePending(next)) await deletePending(p.key);
  return next;
}
