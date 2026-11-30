/**
 * Audio snippets attached to detected events (a few seconds around each event), so the user can
 * listen to what happened — e.g. the next morning. Microphone snippets persist in IndexedDB
 * (16-bit PCM with a per-snippet scale); demo snippets live in memory only.
 */
export interface Snippet {
  sampleRate: number;
  samples: Float32Array;
  /** Stream time (s) of the first sample, to relate it to the event. */
  start: number;
}

interface StoredSnippet {
  id: string;
  sampleRate: number;
  start: number;
  scale: number;
  pcm: Int16Array;
}

const DB_NAME = "spectrometer";
const STORE = "snippets";
const memory = new Map<string, Snippet>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function db(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  dbPromise ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE, { keyPath: "id" });
      };
      req.onsuccess = () => {
        resolve(req.result);
      };
      req.onerror = () => {
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function tx<T>(
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T> | undefined,
): Promise<T | null> {
  return db().then(
    (d) =>
      new Promise<T | null>((resolve) => {
        if (!d) {
          resolve(null);
          return;
        }
        try {
          const t = d.transaction(STORE, mode);
          const req = fn(t.objectStore(STORE));
          t.oncomplete = () => {
            resolve(req ? req.result : null);
          };
          t.onerror = () => {
            resolve(null);
          };
        } catch {
          resolve(null);
        }
      }),
  );
}

export async function saveSnippet(id: string, snippet: Snippet, persist: boolean): Promise<void> {
  memory.set(id, snippet);
  if (!persist) return;
  let peak = 0;
  for (const v of snippet.samples) peak = Math.max(peak, Math.abs(v));
  const scale = peak > 0 ? peak / 32767 : 1;
  const pcm = new Int16Array(snippet.samples.length);
  for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(snippet.samples[i] / scale);
  const row: StoredSnippet = { id, sampleRate: snippet.sampleRate, start: snippet.start, scale, pcm };
  await tx("readwrite", (s) => s.put(row));
}

export async function loadSnippet(id: string): Promise<Snippet | null> {
  const hit = memory.get(id);
  if (hit) return hit;
  const row = await tx<StoredSnippet | undefined>(
    "readonly",
    (s) => s.get(id) as IDBRequest<StoredSnippet | undefined>,
  );
  if (!row) return null;
  const samples = new Float32Array(row.pcm.length);
  for (let i = 0; i < samples.length; i++) samples[i] = row.pcm[i] * row.scale;
  const snippet = { sampleRate: row.sampleRate, samples, start: row.start };
  memory.set(id, snippet);
  return snippet;
}

export async function deleteSnippets(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  for (const id of ids) memory.delete(id);
  await tx("readwrite", (s) => {
    for (const id of ids) s.delete(id);
    return undefined;
  });
}

export function hasSnippetInMemory(id: string): boolean {
  return memory.has(id);
}
