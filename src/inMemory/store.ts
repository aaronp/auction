/**
 * Where the in-memory ledger lives. Two implementations behind one interface:
 *
 *  - createMemoryStore: a plain variable. Tests, and tabs where browser storage is unavailable.
 *  - createBrowserStore: localStorage + the `storage` event, so every tab of the same browser
 *    shares one auction (big screen in one window, bidders in others). Writes are serialised
 *    across tabs with the Web Locks API when the browser has it.
 *
 * Every write goes through `transact`, which always applies the change to the LATEST state
 * (never a stale copy), so a bid in one tab can't be overwritten by a tick in another.
 */
import type { Unsubscribe } from '../api/AuctionApi';
import { assertLedgerState, type LedgerState } from '../domain/ledger';

export type Coordination =
  | 'single-tab' // memory store: nothing to coordinate
  | 'web-locks' // browser store, cross-tab writes serialised
  | 'unlocked'; // browser store without Web Locks: rare lost-update races possible across tabs

export interface LedgerStore {
  /** Latest committed state. */
  read(): LedgerState;
  /**
   * Run `fn` on the latest state under the store's lock. If it returns a different state,
   * persist it and notify every subscriber (in every tab). Errors thrown by `fn` reject and change nothing.
   */
  transact<T>(fn: (current: LedgerState) => { readonly state: LedgerState; readonly result: T }): Promise<T>;
  subscribe(listener: () => void): Unsubscribe;
  readonly coordination: Coordination;
  /** Stop listening to other tabs. */
  dispose(): void;
}

export function createMemoryStore(initial: LedgerState): LedgerStore {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    read: () => state,
    transact(fn) {
      try {
        const { state: next, result } = fn(state);
        if (next !== state) {
          state = next;
          for (const l of [...listeners]) l();
        }
        return Promise.resolve(result);
      } catch (e) {
        return Promise.reject(e);
      }
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    coordination: 'single-tab',
    dispose: () => listeners.clear(),
  };
}

export interface BrowserStoreDeps {
  /** Storage key; bump the suffix when the state shape changes. */
  readonly key: string;
  readonly storage: Storage;
  /** Window to listen on for other tabs' writes (`storage` events). */
  readonly events: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  /** navigator.locks, or null where the browser lacks it. */
  readonly locks: LockManager | null;
  /** Used only when nothing is stored yet. */
  readonly initial: () => LedgerState;
}

export function createBrowserStore(deps: BrowserStoreDeps): LedgerStore {
  const { key, storage, events, locks } = deps;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const l of [...listeners]) l();
  };
  let cache: { readonly raw: string; readonly state: LedgerState } | null = null;

  const read = (): LedgerState => {
    const raw = storage.getItem(key);
    if (raw === null) {
      const fresh = deps.initial();
      const text = JSON.stringify(fresh);
      storage.setItem(key, text);
      cache = { raw: text, state: fresh };
      return fresh;
    }
    if (cache?.raw === raw) return cache.state;
    const parsed: unknown = JSON.parse(raw);
    assertLedgerState(parsed);
    cache = { raw, state: parsed };
    return parsed;
  };

  const runLocked = <T>(fn: (current: LedgerState) => { readonly state: LedgerState; readonly result: T }): T => {
    const current = read();
    const { state: next, result } = fn(current);
    if (next !== current) {
      const text = JSON.stringify(next);
      storage.setItem(key, text); // other tabs receive a `storage` event
      cache = { raw: text, state: next };
      notify();
    }
    return result;
  };

  const onStorage = (e: Event) => {
    const se = e as StorageEvent;
    if (se.key === key || se.key === null) notify();
  };
  events.addEventListener('storage', onStorage);

  return {
    read,
    transact(fn) {
      if (locks) return locks.request(`${key}:lock`, () => runLocked(fn));
      try {
        return Promise.resolve(runLocked(fn));
      } catch (e) {
        return Promise.reject(e);
      }
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    coordination: locks ? 'web-locks' : 'unlocked',
    dispose() {
      events.removeEventListener('storage', onStorage);
      listeners.clear();
    },
  };
}
