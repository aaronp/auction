import { describe, expect, it } from 'vitest';
import type { TradeDetail } from '../api/AuctionApi';
import type { Sale } from '../api/schemas';
import { auctioneerCall } from './components/Countdown';
import { formatDay } from './format';
import { parseHash, toHash, type Route } from './routes';
import { auctioneerWords, formatClock, placeProgress, saleClock } from './view';

const sale = (over: Partial<Sale>): Sale => ({
  id: 'sale-1', auctionId: 'auc-1', lotId: 'lot-1', instrumentId: 'ins-1', sellerId: 'committee', unitNumber: 1, unitsInLot: 2,
  status: 'open', settings: { mode: 'timed', durationMs: 45_000, openingBid: 10, reserve: null }, softCloseMs: 15_000,
  openedAt: 0, endsAt: 45_000, calls: 0, closedAt: null, passReason: null, bids: [], tradeId: null,
  ...over,
});

const detail = (status: TradeDetail['trade']['status']): TradeDetail => ({
  trade: {
    id: 'trade-1', auctionId: 'auc-1', saleId: 'sale-1', instrumentId: 'ins-1', buyerId: 'alice', sellerId: 'committee', quantity: 1, price: 30,
    evidence: { winningBidId: 'bid-1', closedAt: 0, submittedBy: 'auction' }, status, executedAt: 0, clearedAt: null, settledAt: null,
    obligationIds: [], receiptId: null, failureReason: status === 'failed' ? 'Alice no longer has 30 credits free.' : null,
  },
  obligations: [],
  receipt: null,
});

describe('saleClock', () => {
  it('reports remaining time, fraction and urgency for timed sales', () => {
    expect(saleClock(sale({}), 0)).toEqual({ remainingMs: 45_000, fraction: 1, urgent: false, closed: false });
    expect(saleClock(sale({}), 35_000)).toMatchObject({ remainingMs: 10_000, urgent: true });
    expect(saleClock(sale({}), 50_000)).toMatchObject({ remainingMs: 0, closed: true, urgent: false });
  });
  it('has no clock for manual sales', () => {
    expect(saleClock(sale({ settings: { mode: 'manual', durationMs: 45_000, openingBid: 10, reserve: null }, endsAt: null }), 0)).toBeNull();
  });
  it('formats clocks', () => {
    expect(formatClock(61_001)).toBe('1:02');
    expect(formatClock(0)).toBe('0:00');
  });
});

describe('calls', () => {
  it('manual sales show the auctioneer’s call, then the outcome', () => {
    expect(auctioneerWords(sale({ calls: 0 }))).toBeNull();
    expect(auctioneerWords(sale({ calls: 1 }))).toBe('Going once');
    expect(auctioneerWords(sale({ calls: 2 }))).toBe('Going twice');
    expect(auctioneerWords(sale({ status: 'passed' }))).toBe('Passed');
  });
  it('the auctioneer countdown style calls through the soft-close window on timed sales', () => {
    const c = (remainingMs: number) => ({ remainingMs, fraction: 0, urgent: remainingMs <= 15_000, closed: remainingMs === 0 });
    expect(auctioneerCall(c(20_000), 15_000)).toBeNull();
    expect(auctioneerCall(c(14_000), 15_000)).toBe('Going once');
    expect(auctioneerCall(c(8_000), 15_000)).toBe('Going twice');
    expect(auctioneerCall(c(2_000), 15_000)).toBe('Final call');
    expect(auctioneerCall(c(0), 15_000)).toBe('Sold!');
  });
});

describe('placeProgress', () => {
  const states = (s: TradeDetail['trade']['status'], used = false) => placeProgress(detail(s), used).map((p) => p.state);
  it('walks won → held → swapped → used', () => {
    expect(states('executed')).toEqual(['done', 'active', 'todo', 'todo']);
    expect(states('cleared')).toEqual(['done', 'done', 'active', 'todo']);
    expect(states('settled')).toEqual(['done', 'done', 'done', 'waiting']);
    expect(states('settled', true)).toEqual(['done', 'done', 'done', 'done']);
    expect(states('failed')).toEqual(['done', 'failed', 'todo', 'todo']);
  });
});

describe('routes', () => {
  it('round-trips every route through a plain hash', () => {
    const routes: readonly Route[] = [
      { name: 'home' },
      { name: 'create' },
      { name: 'pick-auction' },
      { name: 'auction', auctionId: 'auc-3', page: 'screen' },
      { name: 'auction', auctionId: 'auc-3', page: 'manage' },
      { name: 'person', auctionId: 'auc-3', accountId: 'paddle-12' },
    ];
    for (const r of routes) {
      const h = toHash(r);
      expect(h).toMatch(/^#[a-z0-9-]+$/);
      expect(parseHash(h)).toEqual(r);
    }
  });
  it('treats empty as home and junk as not found', () => {
    expect(parseHash('')).toEqual({ name: 'home' });
    expect(parseHash('#auc-1-bid-alice')).toEqual({ name: 'not-found', hash: '#auc-1-bid-alice' });
    expect(parseHash('#nope')).toMatchObject({ name: 'not-found' });
  });
});

describe('formatDay', () => {
  it('formats calendar dates without time-zone drift and rejects junk', () => {
    expect(formatDay('2027-05-15')).toBe('Sat 15 May 2027');
    expect(() => formatDay('15/05/2027')).toThrow(/bug/);
  });
});

describe('pictures', async () => {
  const { slideAt } = await import('./components/LotImages');
  const { fitWithin } = await import('./images');
  it('slideshow position comes from the lot’s elapsed time, so every screen agrees', () => {
    expect(slideAt(0, 3, 6000)).toBe(0);
    expect(slideAt(6000, 3, 6000)).toBe(1);
    expect(slideAt(18_500, 3, 6000)).toBe(0);
    expect(slideAt(9000, 1, 6000)).toBe(0);
    expect(slideAt(9000, 3, 0)).toBe(0);
    expect(() => slideAt(0, 0, 6000)).toThrow(/bug/);
  });
  it('fits pictures within the long edge without enlarging', () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(900, 2000, 1600)).toEqual({ width: 720, height: 1600 });
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });
});
