import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/errors';
import { BREAD_WORKSHOP, eyamAccounts, rivalBidDecision, seedEyamAuction } from '../demo/eyam';
import { createLedgerState } from '../domain/ledger';
import { createInMemoryAuctionApi, createManualClock } from './createInMemoryAuctionApi';
import { createMemoryStore } from './store';
import { JPEG_BYTES, PNG_BYTES, imageDeps } from './testSupport';

const T0 = 1_800_000_000_000;
const STEP = 1000;

/** Fresh, isolated world per test: no shared state between tests. */
function world() {
  const clock = createManualClock(T0);
  const store = createMemoryStore(createLedgerState(eyamAccounts()));
  const auction = createInMemoryAuctionApi({ clock, store, config: { settlementStepMs: STEP, starterCredits: 120 }, ...imageDeps() });
  const tickAt = async (t: number) => {
    clock.set(t);
    await auction.tick();
  };
  return { clock, store, api: auction.api, tickAt };
}

async function rejects(p: Promise<unknown>, code: ApiError['code']) {
  await expect(p).rejects.toSatisfy((e: unknown) => e instanceof ApiError && e.code === code);
}

async function liveEyam(w: ReturnType<typeof world>) {
  const auction = await seedEyamAuction(w.api, T0 + 60_000);
  await w.api.startAuction({ auctionId: auction.id, by: 'committee' });
  return w.api.getAuction(auction.id);
}

describe('accounts', () => {
  it('gives new villagers the next paddle and starter credits; others get neither', async () => {
    const { api } = world();
    const v = await api.createAccount({ displayName: '  Jo ', role: 'villager' });
    expect(v).toMatchObject({ id: 'acc-1', displayName: 'Jo', paddle: 20, credits: 120 });
    expect(await api.createAccount({ displayName: 'Farm shop', role: 'donor' })).toMatchObject({ paddle: null, credits: 0 });
    await rejects(api.createAccount({ displayName: ' ', role: 'villager' }), 'invalid_input');
  });
});

describe('planning', () => {
  it('accepting a lot issues a capped instrument to whoever receives proceeds and appends it to the running order', async () => {
    const { api } = world();
    const auction = await seedEyamAuction(api, T0);
    expect(auction.lotOrder).toHaveLength(3);
    const bread = await api.getLot(auction.lotOrder[0]!);
    expect(bread.settings).toEqual({ mode: 'timed', durationMs: 45_000, openingBid: 10, reserve: null });
    const ins = await api.getInstrument(bread.instrumentId!);
    expect(ins).toMatchObject({ issuerId: 'baker', issueCap: 2, issued: 2 });
    expect((await api.listHoldings('committee')).find((h) => h.instrumentId === ins.id)?.quantity).toBe(2);
  });

  it('with proceeds to donors, units are issued to the donor and the donor is the seller', async () => {
    const { api } = world();
    const a = await api.createAuction({ organiserId: 'committee', title: 'Craft fair', description: '', scheduledStart: null, settings: { defaultMode: 'manual', defaultDurationMs: 60_000, softCloseMs: 15_000, proceedsTo: 'donor' } });
    const lot = await api.submitLot({ auctionId: a.id, donorId: 'baker', terms: BREAD_WORKSHOP });
    const accepted = await api.reviewLot({ lotId: lot.id, reviewerId: 'committee', decision: 'accept', note: null });
    expect((await api.listHoldings('baker'))[0]).toMatchObject({ instrumentId: accepted.instrumentId, quantity: 2 });
    expect((await api.getSale(accepted.saleIds[0]!)).sellerId).toBe('baker');
    await rejects(api.updateAuction({ auctionId: a.id, by: 'committee', title: a.title, description: '', scheduledStart: null, listingsOpen: true, settings: { ...a.settings, proceedsTo: 'organiser' } }), 'invalid_state');
  });

  it('checks roles: donors list, only this auction’s organiser reviews and manages', async () => {
    const { api } = world();
    const other = await api.createAccount({ displayName: 'Other club', role: 'organiser' });
    const a = await seedEyamAuction(api, T0);
    await rejects(api.submitLot({ auctionId: a.id, donorId: 'alice', terms: BREAD_WORKSHOP }), 'forbidden');
    const lot = await api.submitLot({ auctionId: a.id, donorId: 'baker', terms: BREAD_WORKSHOP });
    await rejects(api.reviewLot({ lotId: lot.id, reviewerId: other.id, decision: 'accept', note: null }), 'forbidden');
    await rejects(api.startAuction({ auctionId: a.id, by: other.id }), 'forbidden');
  });

  it('refuses listings when closed, and validates terms', async () => {
    const { api } = world();
    const a = await seedEyamAuction(api, T0);
    await rejects(api.submitLot({ auctionId: a.id, donorId: 'baker', terms: { ...BREAD_WORKSHOP, transferCutoff: '2027-06-01' } }), 'invalid_input');
    await rejects(api.submitLot({ auctionId: a.id, donorId: 'baker', terms: { ...BREAD_WORKSHOP, capacity: 0 } }), 'invalid_input');
    await api.updateAuction({ auctionId: a.id, by: 'committee', title: a.title, description: a.description, scheduledStart: a.scheduledStart, listingsOpen: false, settings: a.settings });
    await rejects(api.submitLot({ auctionId: a.id, donorId: 'baker', terms: BREAD_WORKSHOP }), 'invalid_state');
  });

  it('reorders lots, but only as a permutation and never moving lots already offered', async () => {
    const w = world();
    const a = await seedEyamAuction(w.api, T0);
    const [bread, tea, walk] = a.lotOrder as [string, string, string];
    await rejects(w.api.reorderLots({ auctionId: a.id, by: 'committee', lotOrder: [tea, bread] }), 'invalid_input');
    const r = await w.api.reorderLots({ auctionId: a.id, by: 'committee', lotOrder: [walk, bread, tea] });
    expect(r.lotOrder).toEqual([walk, bread, tea]);
    await w.api.startAuction({ auctionId: a.id, by: 'committee' });
    await w.api.openNextSale({ auctionId: a.id, by: 'committee' });
    await rejects(w.api.reorderLots({ auctionId: a.id, by: 'committee', lotOrder: [bread, walk, tea] }), 'invalid_state');
    await w.api.reorderLots({ auctionId: a.id, by: 'committee', lotOrder: [walk, tea, bread] });
  });

  it('lot settings: reserve ≥ opening bid, frozen once the lot goes under the hammer', async () => {
    const w = world();
    const a = await liveEyam(w);
    const bread = a.lotOrder[0]!;
    await rejects(w.api.updateLotSettings({ lotId: bread, by: 'committee', settings: { mode: 'timed', durationMs: 30_000, openingBid: 20, reserve: 10 } }), 'invalid_input');
    await w.api.openNextSale({ auctionId: a.id, by: 'committee' });
    await rejects(w.api.updateLotSettings({ lotId: bread, by: 'committee', settings: { mode: 'timed', durationMs: 30_000, openingBid: 5, reserve: null } }), 'invalid_state');
  });
});

describe('running', () => {
  it('cannot open lots before starting; opens units in running order, one at a time', async () => {
    const w = world();
    const a = await seedEyamAuction(w.api, T0);
    await rejects(w.api.openNextSale({ auctionId: a.id, by: 'committee' }), 'invalid_state');
    await w.api.startAuction({ auctionId: a.id, by: 'committee' });
    const first = await w.api.openNextSale({ auctionId: a.id, by: 'committee' });
    expect(first).toMatchObject({ unitNumber: 1, status: 'open', endsAt: T0 + 45_000 });
    await rejects(w.api.openNextSale({ auctionId: a.id, by: 'committee' }), 'invalid_state');
  });

  it('timed: enforces minimum bids and credits, soft-closes, and records the trade at endsAt', async () => {
    const w = world();
    const a = await liveEyam(w);
    const sale = await w.api.openNextSale({ auctionId: a.id, by: 'committee' });
    await rejects(w.api.placeBid({ saleId: sale.id, bidderId: 'alice', amount: 9 }), 'bid_too_low');
    await rejects(w.api.placeBid({ saleId: sale.id, bidderId: 'alice', amount: 121 }), 'insufficient_credits');
    await w.api.placeBid({ saleId: sale.id, bidderId: 'paddle-12', amount: 28 });
    w.clock.set(T0 + 40_000);
    const s2 = await w.api.placeBid({ saleId: sale.id, bidderId: 'alice', amount: 30 });
    expect(s2.endsAt).toBe(T0 + 55_000);
    await rejects(w.api.placeBid({ saleId: sale.id, bidderId: 'alice', amount: 31 }), 'invalid_state');
    await w.tickAt(T0 + 55_000);
    const closed = await w.api.getSale(sale.id);
    expect(closed).toMatchObject({ status: 'sold', closedAt: T0 + 55_000 });
    expect((await w.api.getTrade(closed.tradeId!)).trade).toMatchObject({ buyerId: 'alice', sellerId: 'committee', price: 30, status: 'executed' });
  });

  it('manual: calls reset on a new bid; hammer passes below the reserve and sells at or above it', async () => {
    const w = world();
    const a = await liveEyam(w);
    await w.api.reorderLots({ auctionId: a.id, by: 'committee', lotOrder: [a.lotOrder[1]!, a.lotOrder[0]!, a.lotOrder[2]!] });
    const tea = await w.api.openNextSale({ auctionId: a.id, by: 'committee' });
    expect(tea).toMatchObject({ endsAt: null, settings: { mode: 'manual', reserve: 25 } });
    await rejects(w.api.callSale({ saleId: tea.id, by: 'committee' }), 'invalid_state'); // no bids yet
    await w.api.placeBid({ saleId: tea.id, bidderId: 'alice', amount: 20 });
    expect((await w.api.callSale({ saleId: tea.id, by: 'committee' })).calls).toBe(1);
    expect((await w.api.placeBid({ saleId: tea.id, bidderId: 'paddle-4', amount: 22 })).calls).toBe(0);
    await w.api.callSale({ saleId: tea.id, by: 'committee' });
    await w.api.callSale({ saleId: tea.id, by: 'committee' });
    await rejects(w.api.callSale({ saleId: tea.id, by: 'committee' }), 'invalid_state');
    const passed = await w.api.hammerSale({ saleId: tea.id, by: 'committee' });
    expect(passed).toMatchObject({ status: 'passed', passReason: 'reserve_not_met', tradeId: null });

    // Second auction run of a manual lot that meets its reserve.
    const w2 = world();
    const b = await liveEyam(w2);
    await w2.api.reorderLots({ auctionId: b.id, by: 'committee', lotOrder: [b.lotOrder[1]!, b.lotOrder[0]!, b.lotOrder[2]!] });
    const tea2 = await w2.api.openNextSale({ auctionId: b.id, by: 'committee' });
    await w2.api.placeBid({ saleId: tea2.id, bidderId: 'alice', amount: 25 });
    expect((await w2.api.hammerSale({ saleId: tea2.id, by: 'committee' })).status).toBe('sold');
    await rejects(w2.api.hammerSale({ saleId: tea2.id, by: 'committee' }), 'invalid_state');
  });

  it('timed lots ignore manual controls; no bids → passed', async () => {
    const w = world();
    const a = await liveEyam(w);
    const s = await w.api.openNextSale({ auctionId: a.id, by: 'committee' });
    await rejects(w.api.hammerSale({ saleId: s.id, by: 'committee' }), 'invalid_state');
    await w.tickAt(T0 + 45_000);
    expect(await w.api.getSale(s.id)).toMatchObject({ status: 'passed', passReason: 'no_bids' });
  });

  it('ending withdraws units never offered, but not while a lot is open', async () => {
    const w = world();
    const a = await liveEyam(w);
    await w.api.openNextSale({ auctionId: a.id, by: 'committee' });
    await rejects(w.api.endAuction({ auctionId: a.id, by: 'committee' }), 'invalid_state');
    await w.tickAt(T0 + 45_000);
    const ended = await w.api.endAuction({ auctionId: a.id, by: 'committee' });
    expect(ended).toMatchObject({ status: 'ended', listingsOpen: false });
    const statuses = (await w.api.listSales({ auctionId: a.id })).map((s) => s.status);
    expect(statuses).toEqual(['passed', 'withdrawn', 'withdrawn', 'withdrawn']);
  });
});

describe('settlement and redemption', () => {
  it('Alice wins a place for 30; both sides swap atomically; she redeems it', async () => {
    const w = world();
    const a = await liveEyam(w);
    const sale = await w.api.openNextSale({ auctionId: a.id, by: 'committee' });
    await w.api.placeBid({ saleId: sale.id, bidderId: 'paddle-12', amount: 28 });
    await w.api.placeBid({ saleId: sale.id, bidderId: 'alice', amount: 30 });
    await w.tickAt(T0 + 45_000);
    const tradeId = (await w.api.getSale(sale.id)).tradeId!;

    await w.tickAt(T0 + 45_000 + STEP);
    const cleared = await w.api.getTrade(tradeId);
    expect(cleared.trade.status).toBe('cleared');
    expect(cleared.obligations.map((o) => [o.debtorId, o.creditorId, o.asset.kind, o.status])).toEqual([
      ['committee', 'alice', 'unit', 'open'],
      ['alice', 'committee', 'credits', 'open'],
    ]);
    expect((await w.api.getAccount('alice')).reservedCredits).toBe(30);

    await w.tickAt(T0 + 45_000 + 2 * STEP);
    const settled = await w.api.getTrade(tradeId);
    expect(settled.trade.status).toBe('settled');
    expect(settled.obligations.every((o) => o.status === 'discharged')).toBe(true);
    expect(settled.receipt?.reference).toBe('A1-L1-U1-030');
    expect(await w.api.getAccount('alice')).toMatchObject({ credits: 90, reservedCredits: 0 });
    expect((await w.api.getAccount('committee')).credits).toBe(30);
    expect(await w.api.listTrades({ accountId: 'alice' })).toHaveLength(1);

    const ins = (await w.api.getLot(sale.lotId)).instrumentId!;
    await rejects(w.api.requestCheckIn({ instrumentId: ins, requestedBy: 'tearoom', holderId: 'alice' }), 'forbidden');
    const chk = await w.api.requestCheckIn({ instrumentId: ins, requestedBy: 'baker', holderId: 'alice' });
    await rejects(w.api.respondCheckIn({ checkInId: chk.id, holderId: 'paddle-4', approve: true }), 'forbidden');
    await w.api.respondCheckIn({ checkInId: chk.id, holderId: 'alice', approve: true });
    const used = await w.api.getInstrument(ins);
    expect(used.issued - used.redeemed).toBe(1);
    await rejects(w.api.requestCheckIn({ instrumentId: ins, requestedBy: 'baker', holderId: 'alice' }), 'insufficient_units');
  });

  it('jumping the clock gives the same records as ticking through', async () => {
    const run = async (ticks: readonly number[]) => {
      const w = world();
      const a = await liveEyam(w);
      const sale = await w.api.openNextSale({ auctionId: a.id, by: 'committee' });
      await w.api.placeBid({ saleId: sale.id, bidderId: 'alice', amount: 30 });
      for (const t of ticks) await w.tickAt(t);
      return w.store.read();
    };
    expect(await run([T0 + 60_000])).toEqual(await run([T0 + 45_000, T0 + 46_000, T0 + 47_000, T0 + 60_000]));
  });

  it('notifies on commands and time-driven changes, not on no-op ticks', async () => {
    const w = world();
    let calls = 0;
    const off = w.api.subscribe(() => (calls += 1));
    const a = await liveEyam(w);
    const before = calls;
    await w.api.openNextSale({ auctionId: a.id, by: 'committee' });
    await w.tickAt(T0 + 5_000);
    expect(calls).toBe(before + 1);
    await w.tickAt(T0 + 45_000);
    expect(calls).toBe(before + 2);
    off();
  });
});

describe('demo rivals', () => {
  it('are deterministic for a seed and never outbid themselves', () => {
    const args = { seed: 7, bidCount: 3, minimumNext: 20, leaderId: 'paddle-4', rivals: ['paddle-4', 'paddle-12'], ceiling: 40 } as const;
    expect(rivalBidDecision(args)).toEqual(rivalBidDecision(args));
    expect(rivalBidDecision(args)?.bidderId).toBe('paddle-12');
    expect(rivalBidDecision({ ...args, minimumNext: 41 })).toBeNull();
  });
});

describe('images', () => {
  const upload = (w: ReturnType<typeof world>, data: Uint8Array, mediaType: 'image/jpeg' | 'image/png' = 'image/jpeg', uploadedBy = 'baker') =>
    w.api.uploadImage({ uploadedBy, mediaType, width: 800, height: 600, data });

  it('are content-addressed: the same bytes give the same id, different bytes a different one', async () => {
    const w = world();
    const a = await upload(w, JPEG_BYTES(1));
    expect(a).toMatchObject({ mediaType: 'image/jpeg', width: 800, height: 600, byteLength: 8, uploadedBy: 'baker' });
    expect(a.id).toMatch(/^img-[0-9a-f]{16}$/);
    expect((await upload(w, JPEG_BYTES(1))).id).toBe(a.id);
    expect((await upload(w, JPEG_BYTES(2))).id).not.toBe(a.id);
    expect(await w.api.getImage(a.id)).toEqual(a);
    expect(await w.api.getImageUrl(a.id)).toBe(`test-url:${a.id}`);
  });

  it('refuses bytes that don’t match their stated format, unknown uploaders and unknown ids', async () => {
    const w = world();
    await rejects(upload(w, PNG_BYTES, 'image/jpeg'), 'invalid_input');
    await rejects(upload(w, JPEG_BYTES(1), 'image/jpeg', 'nobody'), 'not_found');
    await rejects(upload(w, new Uint8Array(0)), 'invalid_input');
    await rejects(w.api.getImageUrl('img-0000000000000000'), 'not_found');
    expect((await upload(w, PNG_BYTES, 'image/png')).mediaType).toBe('image/png');
  });

  it('lots carry up to three uploaded images, in order, unique', async () => {
    const w = world();
    const auction = await seedEyamAuction(w.api, T0);
    const ids = await Promise.all([1, 2, 3, 4].map(async (n) => (await upload(w, JPEG_BYTES(n))).id));
    const lot = await w.api.submitLot({ auctionId: auction.id, donorId: 'baker', terms: { ...BREAD_WORKSHOP, imageIds: ids.slice(0, 3) } });
    expect(lot.terms.imageIds).toEqual(ids.slice(0, 3));
    await rejects(w.api.submitLot({ auctionId: auction.id, donorId: 'baker', terms: { ...BREAD_WORKSHOP, imageIds: ids } }), 'invalid_input');
    await rejects(w.api.submitLot({ auctionId: auction.id, donorId: 'baker', terms: { ...BREAD_WORKSHOP, imageIds: [ids[0]!, ids[0]!] } }), 'invalid_input');
    await rejects(w.api.submitLot({ auctionId: auction.id, donorId: 'baker', terms: { ...BREAD_WORKSHOP, imageIds: ['img-0000000000000000'] } }), 'not_found');
  });
});
