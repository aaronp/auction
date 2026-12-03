/**
 * A read model assembled from AuctionApi queries, plus pure selectors over it.
 * Screens never compute business rules themselves; they select from the view.
 */
import type { AuctionApi, TradeDetail } from '../api/AuctionApi';
import { bug } from '../api/errors';
import type { Account, Auction, CheckIn, Holding, Instrument, Lot, LotSettings, Sale, Timestamp } from '../api/schemas';
import { minimumNextBid, reserveMet } from '../domain/ledger';

export interface AuctionView {
  readonly now: Timestamp;
  readonly accounts: readonly Account[];
  readonly auctions: readonly Auction[];
  readonly lots: readonly Lot[];
  readonly instruments: readonly Instrument[];
  readonly sales: readonly Sale[];
  readonly trades: readonly TradeDetail[];
  readonly holdings: readonly Holding[];
  readonly checkIns: readonly CheckIn[];
}

export async function loadAuctionView(api: AuctionApi): Promise<AuctionView> {
  const [now, accounts, auctions, lots, sales, trades, checkIns] = await Promise.all([
    api.now(),
    api.listAccounts(),
    api.listAuctions(),
    api.listLots({}),
    api.listSales({}),
    api.listTrades({}),
    api.listCheckIns({}),
  ]);
  const instrumentIds = lots.flatMap((l) => (l.instrumentId ? [l.instrumentId] : []));
  const [instruments, holdingLists] = await Promise.all([Promise.all(instrumentIds.map((id) => api.getInstrument(id))), Promise.all(accounts.map((a) => api.listHoldings(a.id)))]);
  return { now, accounts, auctions, lots, instruments, sales, trades, holdings: holdingLists.flat(), checkIns };
}

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

export const accountOf = (v: AuctionView, id: string): Account => v.accounts.find((a) => a.id === id) ?? bug(`account ${id} not in view`);
export const findAuction = (v: AuctionView, id: string): Auction | null => v.auctions.find((a) => a.id === id) ?? null;
export const lotOf = (v: AuctionView, id: string): Lot => v.lots.find((l) => l.id === id) ?? bug(`lot ${id} not in view`);
export const instrumentOf = (v: AuctionView, id: string): Instrument => v.instruments.find((i) => i.id === id) ?? bug(`instrument ${id} not in view`);
export const saleOf = (v: AuctionView, id: string): Sale => v.sales.find((s) => s.id === id) ?? bug(`sale ${id} not in view`);
export const tradeForSale = (v: AuctionView, saleId: string): TradeDetail | null => v.trades.find((t) => t.trade.saleId === saleId) ?? null;
export const spendable = (a: Account): number => a.credits - a.reservedCredits;

/** Public label: paddle for bidders (big screen never shows names), name for everyone else. */
export const publicName = (a: Account): string => (a.paddle !== null ? `Paddle ${a.paddle}` : a.displayName);
/** Organiser-facing label: name and paddle. */
export const fullName = (a: Account): string => (a.paddle !== null ? `${a.displayName} · Paddle ${a.paddle}` : a.displayName);

// ---------------------------------------------------------------------------
// Auction structure
// ---------------------------------------------------------------------------

export const acceptedLotsInOrder = (v: AuctionView, a: Auction): readonly Lot[] => a.lotOrder.map((id) => lotOf(v, id));
export const lotsAwaitingReview = (v: AuctionView, a: Auction): readonly Lot[] => v.lots.filter((l) => l.auctionId === a.id && l.status === 'submitted').sort((x, y) => x.submittedAt - y.submittedAt);
export const salesInOrder = (v: AuctionView, a: Auction): readonly Sale[] => acceptedLotsInOrder(v, a).flatMap((l) => l.saleIds.map((id) => saleOf(v, id)));
export const currentSale = (v: AuctionView, a: Auction): Sale | null => salesInOrder(v, a).find((s) => s.status === 'open') ?? null;
export const nextSale = (v: AuctionView, a: Auction): Sale | null => salesInOrder(v, a).find((s) => s.status === 'scheduled') ?? null;
export const lastClosedSale = (v: AuctionView, a: Auction): Sale | null =>
  salesInOrder(v, a)
    .filter((s) => s.closedAt !== null)
    .reduce<Sale | null>((best, s) => (best === null || (s.closedAt ?? 0) > (best.closedAt ?? 0) ? s : best), null);

/** Settings that apply to a sale: its snapshot once opened, the lot's before. */
export function effectiveSettings(v: AuctionView, sale: Sale): LotSettings {
  return sale.settings ?? lotOf(v, sale.lotId).settings ?? bug(`sale ${sale.id}: accepted lot without settings`);
}

export const lotStarted = (v: AuctionView, lot: Lot): boolean => lot.saleIds.some((id) => saleOf(v, id).status !== 'scheduled');

export type LotProgress = { readonly label: string; readonly tone: 'plain' | 'live' | 'good' | 'warn' };
export function lotProgress(v: AuctionView, lot: Lot): LotProgress {
  const sales = lot.saleIds.map((id) => saleOf(v, id));
  if (sales.some((s) => s.status === 'open')) return { label: 'Under the hammer', tone: 'live' };
  const sold = sales.filter((s) => s.status === 'sold').length;
  const done = sales.filter((s) => s.status !== 'scheduled').length;
  if (done === 0) return { label: 'Not yet offered', tone: 'plain' };
  if (done < sales.length) return { label: `${sold} of ${sales.length} sold so far`, tone: 'warn' };
  if (sales.every((s) => s.status === 'withdrawn')) return { label: 'Withdrawn', tone: 'plain' };
  return sold === 0 ? { label: 'Not sold', tone: 'warn' } : { label: sold === sales.length ? 'Sold' : `${sold} of ${sales.length} sold`, tone: 'good' };
}

// ---------------------------------------------------------------------------
// Live sale
// ---------------------------------------------------------------------------

export interface SaleClock {
  readonly remainingMs: number;
  /** 0..1 of the original duration left. */
  readonly fraction: number;
  readonly urgent: boolean;
  readonly closed: boolean;
}

/** Timed sales only; null for manual sales (they have no clock). */
export function saleClock(sale: Sale, now: Timestamp): SaleClock | null {
  const settings = sale.settings;
  if (settings === null || settings.mode === 'manual') return null;
  const endsAt = sale.endsAt ?? bug(`timed sale ${sale.id} has no endsAt`);
  const remainingMs = sale.status === 'open' ? Math.max(0, endsAt - now) : 0;
  return {
    remainingMs,
    fraction: Math.max(0, Math.min(1, remainingMs / settings.durationMs)),
    urgent: remainingMs > 0 && remainingMs <= sale.softCloseMs,
    closed: remainingMs === 0,
  };
}

export const leadingBid = (sale: Sale) => sale.bids[sale.bids.length - 1] ?? null;
export const nextBidFloor = (sale: Sale): number => minimumNextBid(sale);
export const isReserveMet = (sale: Sale): boolean => reserveMet(sale);
export const hasReserve = (s: LotSettings): boolean => s.reserve !== null;

/** What the auctioneer is calling on a manual sale, or the outcome once closed. */
export function auctioneerWords(sale: Sale): string | null {
  switch (sale.status) {
    case 'open':
      return sale.calls === 1 ? 'Going once' : sale.calls === 2 ? 'Going twice' : null;
    case 'sold':
      return 'Sold!';
    case 'passed':
      return 'Passed';
    case 'scheduled':
    case 'withdrawn':
      return null;
    default:
      return bug(`unknown sale status ${JSON.stringify(sale.status satisfies never)}`);
  }
}

export const formatClock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** One-line plain outcome of a closed sale. */
export function outcomeText(v: AuctionView, sale: Sale, viewerId: string | null): string {
  const lead = leadingBid(sale);
  switch (sale.status) {
    case 'sold': {
      const win = lead ?? bug('sold sale without bids');
      const who = win.bidderId === viewerId ? 'you' : publicName(accountOf(v, win.bidderId));
      return `Sold to ${who} for ${win.amount} credits`;
    }
    case 'passed':
      return sale.passReason === 'reserve_not_met' ? 'Not sold — the reserve wasn’t reached' : 'Not sold — no bids';
    case 'withdrawn':
      return 'Withdrawn — not offered';
    case 'open':
    case 'scheduled':
      return bug(`outcomeText on a ${sale.status} sale`);
    default:
      return bug(`unknown sale status ${JSON.stringify(sale.status satisfies never)}`);
  }
}

// ---------------------------------------------------------------------------
// Settlement
// ---------------------------------------------------------------------------

export type StepState = 'done' | 'active' | 'todo' | 'failed' | 'waiting';
export interface ProgressStep {
  readonly key: 'won' | 'held' | 'swapped' | 'used';
  readonly title: string;
  readonly body: string;
  readonly state: StepState;
}

/** Winner-facing progress, in plain words. `used` is true once the holder has redeemed. */
export function placeProgress(detail: TradeDetail, used: boolean): readonly ProgressStep[] {
  const { trade } = detail;
  const rank = { executed: 1, cleared: 2, settled: 3, failed: -1 }[trade.status];
  const stateFor = (i: number): StepState => {
    if (trade.status === 'failed') return i === 0 ? 'done' : i === 1 ? 'failed' : 'todo';
    if (i === 3) return used ? 'done' : rank >= 3 ? 'waiting' : 'todo';
    return i < rank ? 'done' : i === rank ? 'active' : 'todo';
  };
  return [
    { key: 'won', title: 'Winning bid recorded', body: `You won it for ${trade.price} credits.`, state: stateFor(0) },
    {
      key: 'held',
      title: trade.status === 'failed' ? 'Could not set aside' : 'Item and credits set aside',
      body: trade.status === 'failed' ? (trade.failureReason ?? bug('failed trade without reason')) : `The item and ${trade.price} of your credits are held, so neither can go anywhere else.`,
      state: stateFor(1),
    },
    { key: 'swapped', title: 'Swapped together', body: `It became yours and the seller received ${trade.price} credits in the same moment. All or nothing.`, state: stateFor(2) },
    { key: 'used', title: used ? 'Used' : 'Use it', body: used ? 'Checked in. Enjoy!' : 'Show this screen when you use it. The donor will ask you to approve check-in.', state: stateFor(3) },
  ];
}

export type DeskStatus = 'held' | 'complete' | 'attention';
export function deskStatus(detail: TradeDetail): { readonly status: DeskStatus; readonly label: string } {
  switch (detail.trade.status) {
    case 'executed':
      return { status: 'held', label: 'Won' };
    case 'cleared':
      return { status: 'held', label: 'Setting aside' };
    case 'settled':
      return { status: 'complete', label: 'Complete' };
    case 'failed':
      return { status: 'attention', label: 'Needs attention' };
    default:
      return bug(`unknown trade status ${JSON.stringify(detail.trade.status satisfies never)}`);
  }
}

export const hasRedeemed = (v: AuctionView, holderId: string, instrumentId: string): boolean =>
  v.checkIns.some((c) => c.holderId === holderId && c.instrumentId === instrumentId && c.status === 'approved');

export const tradesOfAuction = (v: AuctionView, auctionId: string): readonly TradeDetail[] =>
  v.trades.filter((t) => t.trade.auctionId === auctionId).sort((a, b) => b.trade.executedAt - a.trade.executedAt);

export interface AuctionTotals {
  readonly raised: number;
  readonly onTheWay: number;
  readonly sold: number;
  readonly passed: number;
  readonly withdrawn: number;
  readonly remaining: number;
  readonly attention: number;
}

export function auctionTotals(v: AuctionView, a: Auction): AuctionTotals {
  const sales = salesInOrder(v, a);
  const trades = tradesOfAuction(v, a.id);
  return {
    raised: trades.filter((t) => t.trade.status === 'settled').reduce((n, t) => n + t.trade.price, 0),
    onTheWay: trades.filter((t) => t.trade.status === 'executed' || t.trade.status === 'cleared').reduce((n, t) => n + t.trade.price, 0),
    sold: sales.filter((s) => s.status === 'sold').length,
    passed: sales.filter((s) => s.status === 'passed').length,
    withdrawn: sales.filter((s) => s.status === 'withdrawn').length,
    remaining: sales.filter((s) => s.status === 'scheduled' || s.status === 'open').length,
    attention: trades.filter((t) => t.trade.status === 'failed').length,
  };
}

export interface PersonInAuction {
  readonly account: Account;
  readonly won: readonly TradeDetail[];
  readonly sold: readonly TradeDetail[];
  readonly listed: readonly Lot[];
  readonly paid: number;
  readonly held: number;
  readonly received: number;
}

export function personInAuction(v: AuctionView, a: Auction, accountId: string): PersonInAuction {
  const trades = tradesOfAuction(v, a.id);
  const won = trades.filter((t) => t.trade.buyerId === accountId);
  const sold = trades.filter((t) => t.trade.sellerId === accountId);
  const sum = (ts: readonly TradeDetail[], pred: (t: TradeDetail) => boolean) => ts.filter(pred).reduce((n, t) => n + t.trade.price, 0);
  return {
    account: accountOf(v, accountId),
    won,
    sold,
    listed: v.lots.filter((l) => l.auctionId === a.id && l.donorId === accountId),
    paid: sum(won, (t) => t.trade.status === 'settled'),
    held: sum(won, (t) => t.trade.status === 'cleared'),
    received: sum(sold, (t) => t.trade.status === 'settled'),
  };
}

/** Everyone with something to settle in an auction: buyers, sellers, donors. */
export function participants(v: AuctionView, a: Auction): readonly PersonInAuction[] {
  const ids = new Set<string>();
  for (const t of tradesOfAuction(v, a.id)) {
    ids.add(t.trade.buyerId);
    ids.add(t.trade.sellerId);
  }
  for (const l of v.lots) if (l.auctionId === a.id) ids.add(l.donorId);
  return [...ids].map((id) => personInAuction(v, a, id)).sort((x, y) => x.account.displayName.localeCompare(y.account.displayName));
}
