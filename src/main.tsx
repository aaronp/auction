/**
 * The edge: the only place that picks real time, real storage and mounts React.
 * Swap `createWorld` for a mychain.dev-backed implementation when it exists.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DEMO_STARTER_CREDITS, eyamAccounts } from './demo/eyam';
import { createLedgerState, type LedgerConfig } from './domain/ledger';
import { createInMemoryAuctionApi, systemClock } from './inMemory/createInMemoryAuctionApi';
import { createIndexedDbImageStore, createMemoryImageStore, webCryptoSha256, type ImageStore, type StoredImage } from './inMemory/imageStore';
import { createBrowserStore, createMemoryStore, type LedgerStore } from './inMemory/store';
import { App, DEFAULT_SETTINGS } from './ui/App';
import './styles.css';

const STORAGE_KEY = 'village-auction:ledger:v2';
const config: LedgerConfig = { settlementStepMs: 1500, starterCredits: DEMO_STARTER_CREDITS };
const initial = () => createLedgerState(eyamAccounts());

/** localStorage if this page may use it (sandboxed frames may forbid it), else null. */
function usableStorage(get: () => Storage): Storage | null {
  try {
    const s = get();
    const probe = `${STORAGE_KEY}:probe`;
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    // Not a silent fallback: the home page states that data is then per-tab only.
    return null;
  }
}

const local = usableStorage(() => window.localStorage);
const session = usableStorage(() => window.sessionStorage);

function createStore(): LedgerStore {
  if (!local) return createMemoryStore(initial());
  return createBrowserStore({ key: STORAGE_KEY, storage: local, events: window, locks: 'locks' in navigator ? navigator.locks : null, initial });
}

/**
 * IndexedDB if this page may use it, else a per-tab Map. Not a silent fallback: the home page
 * and the image picker say when pictures can't be shared between tabs.
 */
async function openImageStore(): Promise<ImageStore> {
  try {
    return await createIndexedDbImageStore(window.indexedDB, 'village-auction-images');
  } catch {
    return createMemoryImageStore();
  }
}
const images = await openImageStore();
const blobUrl = (img: StoredImage): string => URL.createObjectURL(new Blob([new Uint8Array(img.data)], { type: img.meta.mediaType }));

const root = document.getElementById('root');
if (!root) throw new Error('bug: #root element missing from index.html');

createRoot(root).render(
  <StrictMode>
    <App
      createWorld={() => createInMemoryAuctionApi({ clock: systemClock, store: createStore(), config, images, imageUrl: blobUrl, sha256: webCryptoSha256 })}
      clearSaved={async () => {
        local?.removeItem(STORAGE_KEY);
        await images.clear();
      }}
      imagesShared={images.sharedAcrossTabs}
      tickMs={250}
      identityStorage={session}
      initialSettings={DEFAULT_SETTINGS}
    />
  </StrictMode>,
);
