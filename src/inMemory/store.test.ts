import { describe, expect, it } from 'vitest';
import { eyamAccounts } from '../demo/eyam';
import { createLedgerState } from '../domain/ledger';
import { createInMemoryAuctionApi, createManualClock } from './createInMemoryAuctionApi';
import { createBrowserStore } from './store';
import { imageDeps } from './testSupport';

/** A fake browser: one shared Storage, and an event bus per "tab" that receives other tabs' writes. */
function fakeBrowser() {
  const data = new Map<string, string>();
  const tabs = new Set<(e: Event) => void>();
  const storage: Storage = {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => {
      data.set(k, v);
      // Real browsers fire `storage` only in OTHER tabs; emulate by skipping the writer.
      for (const fire of tabs) if (fire !== writer) fire(Object.assign(new Event('storage'), { key: k }));
    },
  };
  let writer: ((e: Event) => void) | null = null;
  const tab = () => {
    let handler: ((e: Event) => void) | null = null;
    const events = {
      addEventListener: (_t: string, h: EventListenerOrEventListenerObject) => {
        handler = h as (e: Event) => void;
        tabs.add(handler);
      },
      removeEventListener: () => handler && tabs.delete(handler),
    } as unknown as Pick<Window, 'addEventListener' | 'removeEventListener'>;
    const store = createBrowserStore({ key: 'test', storage, events, locks: null, initial: () => createLedgerState(eyamAccounts()) });
    const asWriter = <T,>(fn: () => Promise<T>) => {
      writer = handler;
      return fn().finally(() => (writer = null));
    };
    return { store, asWriter };
  };
  return { tab, storage };
}

describe('browser store', () => {
  it('shares one ledger between tabs and notifies the other tab', async () => {
    const browser = fakeBrowser();
    const clock = createManualClock(1_000);
    const config = { settlementStepMs: 0, starterCredits: 120 };
    const a = browser.tab();
    const b = browser.tab();
    const apiA = createInMemoryAuctionApi({ clock, store: a.store, config, ...imageDeps() }).api;
    const apiB = createInMemoryAuctionApi({ clock, store: b.store, config, ...imageDeps() }).api;
    await apiB.listAccounts(); // first read seeds storage
    let bHeard = 0;
    apiB.subscribe(() => (bHeard += 1));

    const created = await a.asWriter(() => apiA.createAccount({ displayName: 'Jo', role: 'villager' }));
    expect(bHeard).toBe(1);
    expect(await apiB.getAccount(created.id)).toEqual(created);
    expect(a.store.coordination).toBe('unlocked');
  });

  it('applies each write to the latest state, so writes from different tabs both survive', async () => {
    const browser = fakeBrowser();
    const clock = createManualClock(1_000);
    const config = { settlementStepMs: 0, starterCredits: 120 };
    const a = browser.tab();
    const b = browser.tab();
    const apiA = createInMemoryAuctionApi({ clock, store: a.store, config, ...imageDeps() }).api;
    const apiB = createInMemoryAuctionApi({ clock, store: b.store, config, ...imageDeps() }).api;
    await apiA.listAccounts(); // tab A has a cached copy
    await b.asWriter(() => apiB.createAccount({ displayName: 'From B', role: 'villager' }));
    await a.asWriter(() => apiA.createAccount({ displayName: 'From A', role: 'villager' }));
    const names = (await apiB.listAccounts()).map((x) => x.displayName);
    expect(names).toContain('From A');
    expect(names).toContain('From B');
  });

  it('fails loudly on corrupt stored data', () => {
    const browser = fakeBrowser();
    browser.storage.setItem('test', JSON.stringify({ v: 1 }));
    const { store } = browser.tab();
    expect(() => store.read()).toThrow(/bug: stored ledger has version 1/);
  });
});
