/**
 * Where uploaded image bytes live, kept apart from the ledger: pictures are large, and the
 * ledger is rewritten on every bid. Two implementations behind one interface:
 *
 *  - createMemoryImageStore: a Map. Tests, and browsers that block IndexedDB.
 *  - createIndexedDbImageStore: IndexedDB, which every tab of the same browser can read,
 *    so a picture the donor uploads in one tab shows on the big screen in another.
 *
 * Images are immutable and content-addressed (id = hash of bytes), so a write can never
 * conflict with another tab's write: the same id always means the same bytes.
 */
import type { ImageMeta } from '../api/schemas';

export interface StoredImage {
  readonly meta: ImageMeta;
  readonly data: Uint8Array;
}

export interface ImageStore {
  put(image: StoredImage): Promise<void>;
  get(id: string): Promise<StoredImage | null>;
  /** Delete every image (used by "Clear all data"). */
  clear(): Promise<void>;
  /** True when other tabs see the same images. Shown to the user when false. */
  readonly sharedAcrossTabs: boolean;
}

export function createMemoryImageStore(): ImageStore {
  const images = new Map<string, StoredImage>();
  return {
    put(image) {
      images.set(image.meta.id, image);
      return Promise.resolve();
    },
    get: (id) => Promise.resolve(images.get(id) ?? null),
    clear() {
      images.clear();
      return Promise.resolve();
    },
    sharedAcrossTabs: false,
  };
}

const STORE = 'images';

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('bug: IndexedDB request failed without an error'));
  });
}

/** Opens (and if needed creates) the database. Rejects if this browser or frame forbids IndexedDB. */
export async function createIndexedDbImageStore(idb: IDBFactory, dbName: string): Promise<ImageStore> {
  const open = idb.open(dbName, 1);
  open.onupgradeneeded = () => {
    if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE, { keyPath: 'meta.id' });
  };
  const db = await request(open);
  const tx = (mode: IDBTransactionMode) => db.transaction(STORE, mode).objectStore(STORE);
  return {
    async put(image) {
      await request(tx('readwrite').put({ meta: image.meta, data: image.data }));
    },
    async get(id) {
      const row: unknown = await request(tx('readonly').get(id));
      if (row === undefined) return null;
      const r = row as Partial<StoredImage>;
      if (!r.meta || !(r.data instanceof Uint8Array)) throw new Error(`bug: image "${id}" is stored in an unexpected shape`);
      return { meta: r.meta, data: r.data };
    },
    async clear() {
      await request(tx('readwrite').clear());
    },
    sharedAcrossTabs: true,
  };
}

/** SHA-256 via Web Crypto (browsers and Node 20+). */
export async function webCryptoSha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(data)));
}
