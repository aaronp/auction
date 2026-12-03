import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AuctionApi } from '../api/AuctionApi';
import { isApiError } from '../api/errors';
import type { Timestamp } from '../api/schemas';
import type { Coordination } from '../inMemory/store';
import { parseHash, toHash, type Route } from './routes';
import { loadAuctionView, type AuctionView } from './view';

// ---------------------------------------------------------------------------
// World: the API plus edge controls, provided once at the top.
// ---------------------------------------------------------------------------

export interface WorldContext {
  readonly api: AuctionApi;
  /** How tabs share this world; shown to the user when sharing is limited. */
  readonly coordination: Coordination;
  /** Whether uploaded pictures are visible in other tabs (false where IndexedDB is blocked). */
  readonly imagesShared: boolean;
  /** Wipe all saved demo data and start empty. */
  readonly resetAll: () => void;
}

const World = createContext<WorldContext | null>(null);

export function WorldProvider({ value, children }: { readonly value: WorldContext; readonly children: ReactNode }) {
  return <World.Provider value={value}>{children}</World.Provider>;
}

export function useWorld(): WorldContext {
  const w = useContext(World);
  if (!w) throw new Error('bug: useWorld used outside <WorldProvider>');
  return w;
}

export const useAuctionApi = (): AuctionApi => useWorld().api;

/** Throw an error into React's render so the nearest error boundary shows it (fail fast). */
function useCrash(): (e: unknown) => void {
  const [, set] = useState<void>();
  return useCallback((e: unknown) => set(() => { throw e; }), []);
}

/** The whole read model, reloaded whenever the API reports a change. `null` until first load. */
export function useAuctionView(): AuctionView | null {
  const api = useAuctionApi();
  const crash = useCrash();
  const [view, setView] = useState<AuctionView | null>(null);
  useEffect(() => {
    let alive = true;
    let version = 0;
    const reload = () => {
      const mine = ++version;
      loadAuctionView(api).then(
        (v) => alive && mine === version && setView(v),
        (e) => alive && crash(e),
      );
    };
    reload();
    const off = api.subscribe(reload);
    return () => {
      alive = false;
      off();
    };
  }, [api, crash]);
  return view;
}

/** The API's clock, polled. Used only for smooth countdowns between change notifications. */
export function useApiNow(intervalMs: number): Timestamp | null {
  const api = useAuctionApi();
  const crash = useCrash();
  const [now, setNow] = useState<Timestamp | null>(null);
  useEffect(() => {
    let alive = true;
    const poll = () => api.now().then((t) => alive && setNow(t), (e) => alive && crash(e));
    poll();
    const id = setInterval(poll, intervalMs);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [api, intervalMs, crash]);
  return now;
}

export interface CommandRunner {
  /** Run a command. ApiErrors become a user-facing message; anything else crashes to the error boundary. */
  readonly run: <T>(command: () => Promise<T>) => Promise<T | undefined>;
  readonly error: string | null;
  readonly busy: boolean;
  readonly clearError: () => void;
}

export function useCommand(): CommandRunner {
  const crash = useCrash();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T,>(command: () => Promise<T>): Promise<T | undefined> => {
      setBusy(true);
      setError(null);
      try {
        return await command();
      } catch (e) {
        if (isApiError(e)) {
          setError(e.message);
          return undefined;
        }
        crash(e);
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [crash],
  );
  return { run, error, busy, clearError: useCallback(() => setError(null), []) };
}

// ---------------------------------------------------------------------------
// Routing (hash)
// ---------------------------------------------------------------------------

export function useRoute(): readonly [Route, (r: Route) => void] {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const on = () => {
      setRoute(parseHash(window.location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = useCallback((r: Route) => {
    window.location.hash = toHash(r);
  }, []);
  return [route, go];
}

// ---------------------------------------------------------------------------
// Who is using this tab. Per tab (sessionStorage) so two windows can be two people.
// No sign-in: this only decides which persona's screens to show.
// ---------------------------------------------------------------------------

const IDENTITY_KEY = 'village-auction:identity';

interface IdentityContextValue {
  readonly accountId: string | null;
  readonly setAccountId: (id: string | null) => void;
}
const Identity = createContext<IdentityContextValue | null>(null);

export function IdentityProvider({ storage, children }: { readonly storage: Storage | null; readonly children: ReactNode }) {
  const [accountId, setState] = useState<string | null>(() => storage?.getItem(IDENTITY_KEY) ?? null);
  const setAccountId = useCallback(
    (id: string | null) => {
      setState(id);
      if (!storage) return; // per-tab memory only; IdentityBar shows that it won't survive a reload
      if (id === null) storage.removeItem(IDENTITY_KEY);
      else storage.setItem(IDENTITY_KEY, id);
    },
    [storage],
  );
  return <Identity.Provider value={{ accountId, setAccountId }}>{children}</Identity.Provider>;
}

export function useIdentity(): IdentityContextValue {
  const v = useContext(Identity);
  if (!v) throw new Error('bug: useIdentity used outside <IdentityProvider>');
  return v;
}
