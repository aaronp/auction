/**
 * Pure domain core: (state, input, at) → new state.
 *
 * No clocks, no randomness, no I/O. Every function takes the time it acts at, so the same
 * inputs always give the same outputs. Immer gives structurally-shared immutable updates
 * while keeping the rules readable. The state is plain JSON so a store can persist it.
 *
 * Lifecycle (matches the DSD walkthrough):
 *   createAuction → submitLot → reviewLot(accept)        Register + Issue
 *   startAuction → openNextSale → placeBid… → close       Execute (trade recorded at close)
 *     timed: closes itself at endsAt (advance)
 *     manual: callSale ×2 → hammerSale
 *   advance: executed → cleared                           Clear  — reserve both sides, two obligations
 *   advance: cleared  → settled                           Settle — atomic swap, discharge, receipt
 *   requestCheckIn → respondCheckIn                       Redeem
 */
import { produce, type Draft } from 'immer';
import { ApiError, bug } from '../api/errors';
import type {
  Account,
  AccountId,
  Auction,
  AuctionActionInput,
  CheckIn,
  CreateAccountInput,
  CreateAuctionInput,
  Holding,
  InstrumentId,
  Lot,
  LotSettings,
  Obligation,
  PlaceBidInput,
  Receipt,
  ReorderLotsInput,
  RequestCheckInInput,
  RespondCheckInInput,
  ReviewLotInput,
  Sale,
  SaleActionInput,
  SubmitLotInput,
  Timestamp,
  Trade,
  UpdateAuctionInput,
  UpdateLotSettingsInput,
  Instrument,
} from '../api/schemas';

export interface LedgerConfig {
  /** Simulated time each settlement stage takes (executed→cleared, cleared→settled). Lets the UI show progress; 0 = instant. */
  readonly settlementStepMs: number;
  /** Credits a newly registered villager starts with (demo festival credits). */
  readonly starterCredits: number;
}

export type IdPrefix = 'acc' | 'auc' | 'lot' | 'ins' | 'sale' | 'bid' | 'trade' | 'obl' | 'rcpt' | 'chk';
const PREFIXES: readonly IdPrefix[] = ['acc', 'auc', 'lot', 'ins', 'sale', 'bid', 'trade', 'obl', 'rcpt', 'chk'];

export interface LedgerState {
  readonly v: 2;
  readonly seq: Readonly<Record<IdPrefix, number>>;
  readonly accounts: Readonly<Record<string, Account>>;
  /** Keyed by holdingKey(accountId, instrumentId). */
  readonly holdings: Readonly<Record<string, Holding>>;
  readonly auctions: Readonly<Record<string, Auction>>;
  readonly lots: Readonly<Record<string, Lot>>;
  readonly instruments: Readonly<Record<string, Instrument>>;
  readonly sales: Readonly<Record<string, Sale>>;
  readonly trades: Readonly<Record<string, Trade>>;
  readonly obligations: Readonly<Record<string, Obligation>>;
  readonly receipts: Readonly<Record<string, Receipt>>;
  readonly checkIns: Readonly<Record<string, CheckIn>>;
}

export interface Applied<T> {
  readonly state: LedgerState;
  readonly result: T;
}

export const holdingKey = (accountId: AccountId, instrumentId: InstrumentId): string => `${accountId}|${instrumentId}`;

export function createLedgerState(accounts: readonly Account[]): LedgerState {
  const byId: Record<string, Account> = {};
  for (const a of accounts) {
    if (byId[a.id]) throw new Error(`bug: duplicate account id "${a.id}"`);
    if (a.reservedCredits !== 0) throw new Error(`bug: account "${a.id}" must start with no reserved credits`);
    if ((a.role === 'villager') !== (a.paddle !== null)) throw new Error(`bug: account "${a.id}": villagers, and only villagers, have paddles`);
    byId[a.id] = a;
  }
  const seq = Object.fromEntries(PREFIXES.map((p) => [p, 0])) as Record<IdPrefix, number>;
  return produce(
    { v: 2, seq, accounts: byId, holdings: {}, auctions: {}, lots: {}, instruments: {}, sales: {}, trades: {}, obligations: {}, receipts: {}, checkIns: {} } satisfies LedgerState,
    () => undefined,
  );
}

/** Structural check for state loaded from storage. Throws with the first problem found. */
export function assertLedgerState(x: unknown): asserts x is LedgerState {
  const o = x as Partial<Record<keyof LedgerState, unknown>> | null;
  if (typeof o !== 'object' || o === null) throw new Error('bug: stored ledger is not an object');
  if (o.v !== 2) throw new Error(`bug: stored ledger has version ${String(o.v)}, expected 2`);
  for (const k of ['seq', 'accounts', 'holdings', 'auctions', 'lots', 'instruments', 'sales', 'trades', 'obligations', 'receipts', 'checkIns'] as const) {
    if (typeof o[k] !== 'object' || o[k] === null) throw new Error(`bug: stored ledger is missing "${k}"`);
  }
}

// ---------------------------------------------------------------------------
// Helpers (drafts)
// ---------------------------------------------------------------------------

type D = Draft<LedgerState>;

function nextId(d: D, prefix: IdPrefix): string {
  d.seq[prefix] += 1;
  return `${prefix}-${d.seq[prefix]}`;
}

function need<T>(record: Record<string, T>, id: string, what: string): T {
  const v = record[id];
  if (v === undefined) throw new ApiError('not_found', `No ${what} "${id}".`, { id });
  return v;
}

function requireRole(d: D, accountId: AccountId, role: Account['role'], action: string): Draft<Account> {
  const acc = need(d.accounts, accountId, 'account');
  if (acc.role !== role) throw new ApiError('forbidden', `Only ${role === 'organiser' ? 'an organiser' : `a ${role}`} can ${action}.`, { accountId, role: acc.role });
  return acc;
}

function requireOrganiser(d: D, auction: Draft<Auction>, by: AccountId, action: string): void {
  requireRole(d, by, 'organiser', action);
  if (auction.organiserId !== by) throw new ApiError('forbidden', `Only this auction’s organiser can ${action}.`, { by });
}

function holding(d: D, accountId: AccountId, instrumentId: InstrumentId): Draft<Holding> {
  const key = holdingKey(accountId, instrumentId);
  if (!d.holdings[key]) d.holdings[key] = { accountId, instrumentId, quantity: 0, reserved: 0 };
  return d.holdings[key] ?? bug('holding vanished after creation');
}

export const spendableCredits = (a: Pick<Account, 'credits' | 'reservedCredits'>): number => a.credits - a.reservedCredits;
export const availableUnits = (h: Pick<Holding, 'quantity' | 'reserved'>): number => h.quantity - h.reserved;

/** Lowest acceptable next bid for an open sale. */
export function minimumNextBid(sale: Pick<Sale, 'bids' | 'settings'>): number {
  const settings = sale.settings ?? bug('minimumNextBid on a sale that has not opened');
  const last = sale.bids[sale.bids.length - 1];
  return last ? last.amount + 1 : settings.openingBid;
}

/** Whether the leading bid meets the reserve (true when there is no reserve and at least one bid). */
export function reserveMet(sale: Pick<Sale, 'bids' | 'settings'>): boolean {
  const last = sale.bids[sale.bids.length - 1];
  if (!last) return false;
  const reserve = sale.settings?.reserve ?? null;
  return reserve === null || last.amount >= reserve;
}

/** Sales of an auction in running order (lot order, then unit number). */
export function salesInRunningOrder(state: Pick<LedgerState, 'auctions' | 'lots' | 'sales'>, auctionId: string): readonly Sale[] {
  const auction = state.auctions[auctionId] ?? bug(`auction ${auctionId} missing`);
  return auction.lotOrder.flatMap((lotId) => {
    const lot = state.lots[lotId] ?? bug(`lot ${lotId} in running order but missing`);
    return lot.saleIds.map((id) => state.sales[id] ?? bug(`sale ${id} missing`));
  });
}

function apply<T>(state: LedgerState, mutate: (d: D) => string, read: (s: LedgerState, id: string) => T): Applied<T> {
  let id: string | undefined;
  const next = produce(state, (d) => {
    id = mutate(d);
  });
  if (id === undefined) bug('mutation returned no id');
  return { state: next, result: read(next, id) };
}

type Collection = Exclude<keyof LedgerState, 'seq' | 'v'>;
type ItemOf<K extends Collection> = LedgerState[K] extends Readonly<Record<string, infer V>> ? V : never;

const read =
  <K extends Collection>(key: K, what: string) =>
  (s: LedgerState, id: string): ItemOf<K> => {
    const v = (s[key] as Readonly<Record<string, ItemOf<K>>>)[id];
    if (v === undefined) return bug(`${what} "${id}" missing after write`);
    return v;
  };

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

export function createAccount(state: LedgerState, input: CreateAccountInput, _at: Timestamp, config: LedgerConfig): Applied<Account> {
  const name = input.displayName.trim();
  if (name === '') throw new ApiError('invalid_input', 'Give a name.');
  return apply(
    state,
    (d) => {
      const id = nextId(d, 'acc');
      if (d.accounts[id]) bug(`generated account id ${id} already exists`);
      const paddle = input.role === 'villager' ? Object.values(d.accounts).reduce((m, a) => Math.max(m, a.paddle ?? 0), 0) + 1 : null;
      d.accounts[id] = { id, displayName: name, role: input.role, paddle, credits: input.role === 'villager' ? config.starterCredits : 0, reservedCredits: 0 };
      return id;
    },
    read('accounts', 'account'),
  );
}

// ---------------------------------------------------------------------------
// Auctions: planning
// ---------------------------------------------------------------------------

export function createAuction(state: LedgerState, input: CreateAuctionInput, _at: Timestamp): Applied<Auction> {
  return apply(
    state,
    (d) => {
      requireRole(d, input.organiserId, 'organiser', 'create an auction');
      const id = nextId(d, 'auc');
      d.auctions[id] = {
        id,
        title: input.title.trim(),
        description: input.description.trim(),
        organiserId: input.organiserId,
        scheduledStart: input.scheduledStart,
        listingsOpen: true,
        status: 'planning',
        startedAt: null,
        endedAt: null,
        settings: input.settings,
        lotOrder: [],
      };
      return id;
    },
    read('auctions', 'auction'),
  );
}

export function updateAuction(state: LedgerState, input: UpdateAuctionInput, _at: Timestamp): Applied<Auction> {
  return apply(
    state,
    (d) => {
      const a = need(d.auctions, input.auctionId, 'auction');
      requireOrganiser(d, a, input.by, 'change the auction');
      if (a.status === 'ended') throw new ApiError('invalid_state', 'This auction has ended.');
      if (input.settings.proceedsTo !== a.settings.proceedsTo && a.lotOrder.length > 0) {
        throw new ApiError('invalid_state', 'Who receives the proceeds can’t change once lots have been accepted.');
      }
      a.title = input.title.trim();
      a.description = input.description.trim();
      a.scheduledStart = input.scheduledStart;
      a.listingsOpen = input.listingsOpen;
      a.settings = input.settings;
      return a.id;
    },
    read('auctions', 'auction'),
  );
}

export function submitLot(state: LedgerState, input: SubmitLotInput, at: Timestamp): Applied<Lot> {
  const { useOn, transferCutoff } = input.terms;
  if (useOn !== null && transferCutoff !== null && transferCutoff > useOn) {
    throw new ApiError('invalid_input', 'The last day to pass it on must be on or before the day it’s used.', { transferCutoff, useOn });
  }
  return apply(
    state,
    (d) => {
      requireRole(d, input.donorId, 'donor', 'list an item');
      const a = need(d.auctions, input.auctionId, 'auction');
      if (a.status === 'ended') throw new ApiError('invalid_state', 'This auction has ended.');
      if (!a.listingsOpen) throw new ApiError('invalid_state', 'This auction isn’t taking new items.');
      const id = nextId(d, 'lot');
      d.lots[id] = { id, auctionId: a.id, donorId: input.donorId, terms: input.terms, status: 'submitted', submittedAt: at, reviewNote: null, settings: null, instrumentId: null, saleIds: [] };
      return id;
    },
    read('lots', 'lot'),
  );
}

export function reviewLot(state: LedgerState, input: ReviewLotInput, _at: Timestamp): Applied<Lot> {
  return apply(
    state,
    (d) => {
      const lot = need(d.lots, input.lotId, 'lot');
      const a = need(d.auctions, lot.auctionId, 'auction');
      requireOrganiser(d, a, input.reviewerId, 'review items');
      if (lot.status !== 'submitted') throw new ApiError('invalid_state', `This item has already been ${lot.status}.`, { status: lot.status });
      if (a.status === 'ended') throw new ApiError('invalid_state', 'This auction has ended.');

      switch (input.decision) {
        case 'return': {
          const note = input.note?.trim() ?? '';
          if (note === '') throw new ApiError('invalid_input', 'Say what needs changing when returning an item.');
          lot.status = 'returned';
          lot.reviewNote = note;
          return lot.id;
        }
        case 'accept': {
          const cap = lot.terms.capacity;
          const holderId = (() => {
            switch (a.settings.proceedsTo) {
              case 'organiser':
                return a.organiserId;
              case 'donor':
                return lot.donorId;
              default:
                return bug(`unknown proceedsTo ${JSON.stringify(a.settings.proceedsTo)}`);
            }
          })();
          const insId = nextId(d, 'ins');
          d.instruments[insId] = { id: insId, lotId: lot.id, issuerId: lot.donorId, terms: lot.terms, issueCap: cap, issued: cap, redeemed: 0 };
          holding(d, holderId, insId).quantity += cap;
          const saleIds: string[] = [];
          for (let unit = 1; unit <= cap; unit += 1) {
            const saleId = nextId(d, 'sale');
            d.sales[saleId] = {
              id: saleId,
              auctionId: a.id,
              lotId: lot.id,
              instrumentId: insId,
              sellerId: holderId,
              unitNumber: unit,
              unitsInLot: cap,
              status: 'scheduled',
              settings: null,
              softCloseMs: 0,
              openedAt: null,
              endsAt: null,
              calls: 0,
              closedAt: null,
              passReason: null,
              bids: [],
              tradeId: null,
            };
            saleIds.push(saleId);
          }
          lot.status = 'accepted';
          lot.settings = { mode: a.settings.defaultMode, durationMs: a.settings.defaultDurationMs, openingBid: lot.terms.suggestedOpeningBid, reserve: null };
          lot.instrumentId = insId;
          lot.saleIds = saleIds;
          a.lotOrder.push(lot.id);
          return lot.id;
        }
        default:
          return bug(`unknown review decision ${JSON.stringify(input.decision)}`);
      }
    },
    read('lots', 'lot'),
  );
}

const hasStarted = (d: D, lot: Draft<Lot>): boolean => lot.saleIds.some((id) => need(d.sales, id, 'sale').status !== 'scheduled');

export function updateLotSettings(state: LedgerState, input: UpdateLotSettingsInput, _at: Timestamp): Applied<Lot> {
  const s: LotSettings = input.settings;
  if (s.reserve !== null && s.reserve < s.openingBid) throw new ApiError('invalid_input', 'The reserve must be at least the opening bid.');
  return apply(
    state,
    (d) => {
      const lot = need(d.lots, input.lotId, 'lot');
      requireOrganiser(d, need(d.auctions, lot.auctionId, 'auction'), input.by, 'change lot settings');
      if (lot.status !== 'accepted') throw new ApiError('invalid_state', 'Accept the item before setting how it sells.');
      if (hasStarted(d, lot)) throw new ApiError('invalid_state', 'This lot has already gone under the hammer.');
      lot.settings = s;
      return lot.id;
    },
    read('lots', 'lot'),
  );
}

export function reorderLots(state: LedgerState, input: ReorderLotsInput, _at: Timestamp): Applied<Auction> {
  return apply(
    state,
    (d) => {
      const a = need(d.auctions, input.auctionId, 'auction');
      requireOrganiser(d, a, input.by, 'change the running order');
      if (a.status === 'ended') throw new ApiError('invalid_state', 'This auction has ended.');
      const current = [...a.lotOrder];
      const next = input.lotOrder;
      if (next.length !== current.length || new Set(next).size !== next.length || !next.every((id) => current.includes(id))) {
        throw new ApiError('invalid_input', 'The new order must list every accepted lot exactly once.');
      }
      const started = current.filter((id) => hasStarted(d, need(d.lots, id, 'lot')));
      if (!started.every((id, i) => next[i] === id)) throw new ApiError('invalid_state', 'Lots that have already been offered stay where they are.');
      a.lotOrder = [...next];
      return a.id;
    },
    read('auctions', 'auction'),
  );
}

// ---------------------------------------------------------------------------
// Auctions: running (Execute)
// ---------------------------------------------------------------------------

export function startAuction(state: LedgerState, input: AuctionActionInput, at: Timestamp): Applied<Auction> {
  return apply(
    state,
    (d) => {
      const a = need(d.auctions, input.auctionId, 'auction');
      requireOrganiser(d, a, input.by, 'start the auction');
      if (a.status !== 'planning') throw new ApiError('invalid_state', a.status === 'live' ? 'The auction is already live.' : 'This auction has ended.');
      if (a.lotOrder.length === 0) throw new ApiError('invalid_state', 'Accept at least one item first.');
      a.status = 'live';
      a.startedAt = at;
      return a.id;
    },
    read('auctions', 'auction'),
  );
}

export function openNextSale(state: LedgerState, input: AuctionActionInput, at: Timestamp): Applied<Sale> {
  return apply(
    state,
    (d) => {
      const a = need(d.auctions, input.auctionId, 'auction');
      requireOrganiser(d, a, input.by, 'open a lot');
      if (a.status !== 'live') throw new ApiError('invalid_state', a.status === 'planning' ? 'Start the auction first.' : 'This auction has ended.');
      const order = salesInRunningOrder(d, a.id);
      const open = order.find((s) => s.status === 'open');
      if (open) throw new ApiError('invalid_state', 'A lot is already under the hammer.', { saleId: open.id });
      const next = order.find((s) => s.status === 'scheduled');
      if (!next) throw new ApiError('invalid_state', 'Every lot has been offered.');
      const sale = need(d.sales, next.id, 'sale');
      const lot = need(d.lots, sale.lotId, 'lot');
      const settings = lot.settings ?? bug(`accepted lot ${lot.id} without settings`);
      sale.status = 'open';
      sale.settings = { ...settings };
      sale.softCloseMs = a.settings.softCloseMs;
      sale.openedAt = at;
      sale.calls = 0;
      switch (settings.mode) {
        case 'timed':
          sale.endsAt = at + settings.durationMs;
          break;
        case 'manual':
          sale.endsAt = null;
          break;
        default:
          bug(`unknown sale mode ${JSON.stringify(settings.mode)}`);
      }
      return sale.id;
    },
    read('sales', 'sale'),
  );
}

function manualSale(d: D, input: SaleActionInput, action: string): Draft<Sale> {
  const sale = need(d.sales, input.saleId, 'sale');
  requireOrganiser(d, need(d.auctions, sale.auctionId, 'auction'), input.by, action);
  if (sale.status !== 'open') throw new ApiError('invalid_state', 'This lot isn’t under the hammer.');
  if (sale.settings?.mode !== 'manual') throw new ApiError('invalid_state', 'This lot runs on a clock; it closes by itself.');
  return sale;
}

export function callSale(state: LedgerState, input: SaleActionInput, _at: Timestamp): Applied<Sale> {
  return apply(
    state,
    (d) => {
      const sale = manualSale(d, input, 'call the lot');
      if (sale.bids.length === 0) throw new ApiError('invalid_state', 'Wait for a first bid, or pass the lot.');
      if (sale.calls >= 2) throw new ApiError('invalid_state', 'Already at “Going twice”. Bring the hammer down.');
      sale.calls += 1;
      return sale.id;
    },
    read('sales', 'sale'),
  );
}

export function hammerSale(state: LedgerState, input: SaleActionInput, at: Timestamp): Applied<Sale> {
  return apply(
    state,
    (d) => {
      const sale = manualSale(d, input, 'close the lot');
      closeSale(d, sale, at);
      return sale.id;
    },
    read('sales', 'sale'),
  );
}

export function endAuction(state: LedgerState, input: AuctionActionInput, at: Timestamp): Applied<Auction> {
  return apply(
    state,
    (d) => {
      const a = need(d.auctions, input.auctionId, 'auction');
      requireOrganiser(d, a, input.by, 'end the auction');
      if (a.status !== 'live') throw new ApiError('invalid_state', a.status === 'planning' ? 'The auction hasn’t started.' : 'This auction has already ended.');
      const order = salesInRunningOrder(d, a.id);
      if (order.some((s) => s.status === 'open')) throw new ApiError('invalid_state', 'Close the lot under the hammer first.');
      for (const s of order) if (s.status === 'scheduled') need(d.sales, s.id, 'sale').status = 'withdrawn';
      a.status = 'ended';
      a.endedAt = at;
      a.listingsOpen = false;
      return a.id;
    },
    read('auctions', 'auction'),
  );
}

export function placeBid(state: LedgerState, input: PlaceBidInput, at: Timestamp): Applied<Sale> {
  return apply(
    state,
    (d) => {
      const bidder = requireRole(d, input.bidderId, 'villager', 'bid');
      const sale = need(d.sales, input.saleId, 'sale');
      if (sale.status !== 'open') throw new ApiError('invalid_state', 'Bidding on this lot is closed.', { status: sale.status });
      const settings = sale.settings ?? bug('open sale without settings');
      if (settings.mode === 'timed' && at >= (sale.endsAt ?? bug('timed sale without endsAt'))) throw new ApiError('invalid_state', 'Bidding on this lot has just closed.');
      if (bidder.id === sale.sellerId) throw new ApiError('forbidden', 'You cannot bid on your own lot.');
      const leader = sale.bids[sale.bids.length - 1];
      if (leader?.bidderId === bidder.id) throw new ApiError('invalid_state', 'You are already the highest bidder.');
      const min = minimumNextBid(sale);
      if (input.amount < min) throw new ApiError('bid_too_low', `Bid at least ${min} credits.`, { minimum: min });
      if (input.amount > spendableCredits(bidder)) {
        throw new ApiError('insufficient_credits', `You have ${spendableCredits(bidder)} credits to spend.`, { spendable: spendableCredits(bidder) });
      }
      sale.bids.push({ id: nextId(d, 'bid'), bidderId: bidder.id, amount: input.amount, at });
      if (settings.mode === 'manual') sale.calls = 0;
      else {
        const endsAt = sale.endsAt ?? bug('timed sale without endsAt');
        if (endsAt - at < sale.softCloseMs) sale.endsAt = at + sale.softCloseMs;
      }
      return sale.id;
    },
    read('sales', 'sale'),
  );
}

/** Close an open sale at `at`: sold (trade executed) or passed. */
function closeSale(d: D, sale: Draft<Sale>, at: Timestamp): void {
  sale.closedAt = at;
  const winning = sale.bids[sale.bids.length - 1];
  if (!winning) {
    sale.status = 'passed';
    sale.passReason = 'no_bids';
    return;
  }
  if (!reserveMet(sale)) {
    sale.status = 'passed';
    sale.passReason = 'reserve_not_met';
    return;
  }
  const tradeId = nextId(d, 'trade');
  d.trades[tradeId] = {
    id: tradeId,
    auctionId: sale.auctionId,
    saleId: sale.id,
    instrumentId: sale.instrumentId,
    buyerId: winning.bidderId,
    sellerId: sale.sellerId,
    quantity: 1,
    price: winning.amount,
    evidence: { winningBidId: winning.id, closedAt: at, submittedBy: 'auction' },
    status: 'executed',
    executedAt: at,
    clearedAt: null,
    settledAt: null,
    obligationIds: [],
    receiptId: null,
    failureReason: null,
  };
  sale.status = 'sold';
  sale.tradeId = tradeId;
}

// ---------------------------------------------------------------------------
// Time-driven progress: close timed sales, clear, settle
// ---------------------------------------------------------------------------

/**
 * Bring the ledger up to `at`. Idempotent, and returns the SAME object when nothing is due.
 * Stage times are logical (closedAt = endsAt, clearedAt = executedAt + step, …) so jumping
 * the clock far ahead produces exactly the same records as ticking through it.
 */
export function advance(state: LedgerState, at: Timestamp, config: LedgerConfig): LedgerState {
  return produce(state, (d) => {
    for (const sale of Object.values(d.sales)) {
      if (sale.status !== 'open' || sale.settings?.mode !== 'timed') continue;
      const endsAt = sale.endsAt ?? bug('timed sale without endsAt');
      if (at >= endsAt) closeSale(d, sale, endsAt);
    }
    const byTime = Object.values(d.trades).sort((a, b) => a.executedAt - b.executedAt || a.id.localeCompare(b.id, 'en', { numeric: true }));
    for (const trade of byTime) {
      if (trade.status === 'executed' && at >= trade.executedAt + config.settlementStepMs) clear(d, trade, trade.executedAt + config.settlementStepMs);
      if (trade.status === 'cleared') {
        const clearedAt = trade.clearedAt ?? bug('cleared trade without clearedAt');
        if (at >= clearedAt + config.settlementStepMs) settle(d, trade, clearedAt + config.settlementStepMs);
      }
    }
  });
}

function clear(d: D, trade: Draft<Trade>, at: Timestamp): void {
  const fail = (reason: string) => {
    trade.status = 'failed';
    trade.failureReason = reason;
  };
  const sale = need(d.sales, trade.saleId, 'sale');
  const seller = need(d.accounts, trade.sellerId, 'account');
  const buyer = need(d.accounts, trade.buyerId, 'account');

  // Authority: only the auction service may submit, and only for units this sale may sell.
  if (trade.evidence.submittedBy !== 'auction' || sale.sellerId !== seller.id) return fail('The auction is not allowed to sell this unit.');
  const sellerHolding = holding(d, seller.id, trade.instrumentId);
  if (availableUnits(sellerHolding) < trade.quantity) return fail(`${seller.displayName} has no free unit left to hand over.`);
  if (spendableCredits(buyer) < trade.price) return fail(`${buyer.displayName} no longer has ${trade.price} credits free.`);

  sellerHolding.reserved += trade.quantity;
  buyer.reservedCredits += trade.price;

  const unitOb = nextId(d, 'obl');
  d.obligations[unitOb] = { id: unitOb, tradeId: trade.id, debtorId: seller.id, creditorId: buyer.id, asset: { kind: 'unit', instrumentId: trade.instrumentId, quantity: trade.quantity }, status: 'open' };
  const creditOb = nextId(d, 'obl');
  d.obligations[creditOb] = { id: creditOb, tradeId: trade.id, debtorId: buyer.id, creditorId: seller.id, asset: { kind: 'credits', amount: trade.price }, status: 'open' };
  trade.obligationIds = [unitOb, creditOb];
  trade.status = 'cleared';
  trade.clearedAt = at;
}

function settle(d: D, trade: Draft<Trade>, at: Timestamp): void {
  const seller = need(d.accounts, trade.sellerId, 'account');
  const buyer = need(d.accounts, trade.buyerId, 'account');
  const sellerHolding = holding(d, seller.id, trade.instrumentId);
  const buyerHolding = holding(d, buyer.id, trade.instrumentId);
  if (sellerHolding.reserved < trade.quantity || buyer.reservedCredits < trade.price) bug(`trade ${trade.id} settling without reservations`);

  sellerHolding.reserved -= trade.quantity;
  sellerHolding.quantity -= trade.quantity;
  buyerHolding.quantity += trade.quantity;
  buyer.reservedCredits -= trade.price;
  buyer.credits -= trade.price;
  seller.credits += trade.price;
  for (const obId of trade.obligationIds) need(d.obligations, obId, 'obligation').status = 'discharged';

  const sale = need(d.sales, trade.saleId, 'sale');
  const num = (id: string) => id.replace(/^[a-z]+-/, '');
  const rcptId = nextId(d, 'rcpt');
  d.receipts[rcptId] = { id: rcptId, tradeId: trade.id, settledAt: at, reference: `A${num(sale.auctionId)}-L${num(sale.lotId)}-U${sale.unitNumber}-${String(trade.price).padStart(3, '0')}` };
  trade.receiptId = rcptId;
  trade.status = 'settled';
  trade.settledAt = at;
}

// ---------------------------------------------------------------------------
// Redeem
// ---------------------------------------------------------------------------

export function requestCheckIn(state: LedgerState, input: RequestCheckInInput, at: Timestamp): Applied<CheckIn> {
  return apply(
    state,
    (d) => {
      const ins = need(d.instruments, input.instrumentId, 'instrument');
      if (ins.issuerId !== input.requestedBy) throw new ApiError('forbidden', 'Only the donor of this item can check people in.');
      const h = d.holdings[holdingKey(input.holderId, ins.id)];
      if (!h || availableUnits(h) < 1) throw new ApiError('insufficient_units', 'This person has nothing left to use.');
      const pending = Object.values(d.checkIns).find((c) => c.status === 'pending' && c.holderId === input.holderId && c.instrumentId === ins.id);
      if (pending) throw new ApiError('invalid_state', 'Already waiting for them to approve.', { checkInId: pending.id });
      const id = nextId(d, 'chk');
      d.checkIns[id] = { id, instrumentId: ins.id, requestedBy: input.requestedBy, holderId: input.holderId, status: 'pending', requestedAt: at, respondedAt: null };
      return id;
    },
    read('checkIns', 'check-in'),
  );
}

export function respondCheckIn(state: LedgerState, input: RespondCheckInInput, at: Timestamp): Applied<CheckIn> {
  return apply(
    state,
    (d) => {
      const chk = need(d.checkIns, input.checkInId, 'check-in');
      if (chk.holderId !== input.holderId) throw new ApiError('forbidden', 'Only the holder can answer this.');
      if (chk.status !== 'pending') throw new ApiError('invalid_state', 'This check-in has already been answered.', { status: chk.status });
      chk.respondedAt = at;
      if (!input.approve) {
        chk.status = 'declined';
        return chk.id;
      }
      const h = d.holdings[holdingKey(chk.holderId, chk.instrumentId)];
      if (!h || availableUnits(h) < 1) throw new ApiError('insufficient_units', 'There is nothing left to use.');
      h.quantity -= 1;
      need(d.instruments, chk.instrumentId, 'instrument').redeemed += 1;
      chk.status = 'approved';
      return chk.id;
    },
    read('checkIns', 'check-in'),
  );
}
