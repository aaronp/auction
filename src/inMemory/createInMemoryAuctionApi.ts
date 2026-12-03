/**
 * In-memory implementation of AuctionApi over the pure ledger in ../domain.
 *
 * Side effects live here and in the store only: the injected clock and the store's
 * persistence/notification. Time is never read implicitly — pass a `clock` (tests use a
 * manual one) and call `tick()` from the edge so timed lots close and settlements progress
 * even when nobody issues a command.
 */
import { Value } from '@sinclair/typebox/value';
import type { Static, TSchema } from '@sinclair/typebox';
import type { AuctionApi, TradeDetail } from '../api/AuctionApi';
import { ApiError, bug } from '../api/errors';
import {
  AccountId,
  AuctionActionInput,
  AuctionId,
  CreateAccountInput,
  CreateAuctionInput,
  ImageId,
  InstrumentId,
  LotId,
  PlaceBidInput,
  ReorderLotsInput,
  RequestCheckInInput,
  RespondCheckInInput,
  ReviewLotInput,
  SaleActionInput,
  SaleId,
  SubmitLotInput,
  TradeId,
  UpdateAuctionInput,
  UpdateLotSettingsInput,
  UploadImageInput,
  type ImageMediaType,
  type ImageMeta,
  type Timestamp,
} from '../api/schemas';
import * as ledger from '../domain/ledger';
import type { LedgerConfig, LedgerState } from '../domain/ledger';
import type { ImageStore, StoredImage } from './imageStore';
import type { LedgerStore } from './store';

export interface Clock {
  now(): Timestamp;
}

export interface InMemoryOptions {
  readonly clock: Clock;
  readonly store: LedgerStore;
  readonly config: LedgerConfig;
  /** Where image bytes live (kept out of the ledger). */
  readonly images: ImageStore;
  /** Turn stored bytes into a displayable URL (browser: a blob: URL). Called at most once per image. */
  readonly imageUrl: (image: StoredImage) => string;
  /** SHA-256 of bytes, for content-addressed image ids. Injected so tests need no Web Crypto quirks. */
  readonly sha256: (data: Uint8Array) => Promise<Uint8Array>;
}

export interface InMemoryAuction {
  readonly api: AuctionApi;
  readonly store: LedgerStore;
  /** Bring the ledger up to clock.now(). Notifies only if something changed. Call from the edge. */
  tick(): Promise<void>;
}

function check<S extends TSchema>(schema: S, value: unknown, what: string): Static<S> {
  if (Value.Check(schema, value)) return value;
  const first = Value.Errors(schema, value).First();
  throw new ApiError('invalid_input', `Invalid ${what}: ${first ? `${first.path || '(root)'} ${first.message}` : 'unknown problem'}`, { path: first?.path ?? null });
}

/** First bytes of each accepted format, so a mislabelled upload is refused rather than shown broken. */
const SIGNATURES: Readonly<Record<ImageMediaType, (d: Uint8Array) => boolean>> = {
  'image/jpeg': (d) => d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff,
  'image/png': (d) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => d[i] === b),
  'image/webp': (d) => String.fromCharCode(...d.slice(0, 4)) === 'RIFF' && String.fromCharCode(...d.slice(8, 12)) === 'WEBP',
};

export function createInMemoryAuctionApi({ clock, store, config, images, imageUrl, sha256 }: InMemoryOptions): InMemoryAuction {
  if (config.settlementStepMs < 0 || config.starterCredits < 0) throw new Error('bug: config values must be ≥ 0');

  /** Validate, then run a pure command at "now" after applying anything that fell due. */
  const command = <S extends TSchema, T>(schema: S, what: string, input: unknown, fn: (s: LedgerState, input: Static<S>, at: Timestamp) => ledger.Applied<T>): Promise<T> => {
    try {
      const valid = check(schema, input, what);
      const at = clock.now();
      return store.transact((s) => fn(ledger.advance(s, at, config), valid, at));
    } catch (e) {
      return Promise.reject(e);
    }
  };

  const query = <T>(fn: (s: LedgerState) => T): Promise<T> => {
    try {
      return Promise.resolve(fn(store.read()));
    } catch (e) {
      return Promise.reject(e);
    }
  };

  const need = <T>(rec: Readonly<Record<string, T>>, id: string, what: string): T => {
    const v = rec[id];
    if (v === undefined) throw new ApiError('not_found', `No ${what} "${id}".`, { id });
    return v;
  };

  const tradeDetail = (s: LedgerState, tradeId: string): TradeDetail => {
    const trade = need(s.trades, tradeId, 'trade');
    return {
      trade,
      obligations: trade.obligationIds.map((id) => s.obligations[id] ?? bug(`obligation ${id} missing`)),
      receipt: trade.receiptId === null ? null : (s.receipts[trade.receiptId] ?? bug(`receipt ${trade.receiptId} missing`)),
    };
  };

  const urls = new Map<string, string>();
  const needImage = async (id: string): Promise<StoredImage> => {
    const img = await images.get(id);
    if (!img) throw new ApiError('not_found', `No image "${id}" here. It may have been uploaded in a browser that can’t share pictures with this one.`, { id });
    return img;
  };

  const uploadImage = async (input: unknown): Promise<ImageMeta> => {
    const i = check(UploadImageInput, input, 'image');
    if (!store.read().accounts[i.uploadedBy]) throw new ApiError('not_found', `No account "${i.uploadedBy}".`, { id: i.uploadedBy });
    if (!SIGNATURES[i.mediaType](i.data)) throw new ApiError('invalid_input', `That file isn’t a valid ${i.mediaType.replace('image/', '').toUpperCase()} image.`);
    const digest = await sha256(i.data);
    const id = `img-${[...digest.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
    const existing = await images.get(id);
    if (existing) return existing.meta;
    const meta: ImageMeta = { id, mediaType: i.mediaType, width: i.width, height: i.height, byteLength: i.data.byteLength, uploadedBy: i.uploadedBy };
    await images.put({ meta, data: i.data });
    return meta;
  };

  /** Images live outside the ledger, so their existence is checked here before the pure command runs. */
  const submitLot = async (input: unknown) => {
    const valid = check(SubmitLotInput, input, 'item');
    for (const id of valid.terms.imageIds) await needImage(id);
    return command(SubmitLotInput, 'item', valid, ledger.submitLot);
  };

  const api: AuctionApi = {
    subscribe: (listener) => store.subscribe(listener),

    now: () => query(() => clock.now()),
    listAccounts: () => query((s) => Object.values(s.accounts)),
    getAccount: (id) => query((s) => need(s.accounts, check(AccountId, id, 'account id'), 'account')),
    listAuctions: () => query((s) => Object.values(s.auctions)),
    getAuction: (id) => query((s) => need(s.auctions, check(AuctionId, id, 'auction id'), 'auction')),
    listLots: (f) => query((s) => Object.values(s.lots).filter((l) => (f.auctionId === undefined || l.auctionId === f.auctionId) && (f.donorId === undefined || l.donorId === f.donorId))),
    getLot: (id) => query((s) => need(s.lots, check(LotId, id, 'lot id'), 'lot')),
    getInstrument: (id) => query((s) => need(s.instruments, check(InstrumentId, id, 'instrument id'), 'instrument')),
    listSales: (f) => query((s) => Object.values(s.sales).filter((x) => f.auctionId === undefined || x.auctionId === f.auctionId)),
    getSale: (id) => query((s) => need(s.sales, check(SaleId, id, 'sale id'), 'sale')),
    listHoldings: (accountId) => query((s) => Object.values(s.holdings).filter((h) => h.accountId === check(AccountId, accountId, 'account id'))),
    listHolders: (instrumentId) => query((s) => Object.values(s.holdings).filter((h) => h.instrumentId === check(InstrumentId, instrumentId, 'instrument id'))),
    listTrades: (f) =>
      query((s) =>
        Object.values(s.trades)
          .filter((t) => (f.auctionId === undefined || t.auctionId === f.auctionId) && (f.accountId === undefined || t.buyerId === f.accountId || t.sellerId === f.accountId))
          .map((t) => tradeDetail(s, t.id)),
      ),
    getTrade: (id) => query((s) => tradeDetail(s, check(TradeId, id, 'trade id'))),
    listCheckIns: (f) =>
      query((s) => Object.values(s.checkIns).filter((c) => (f.holderId === undefined || c.holderId === f.holderId) && (f.instrumentId === undefined || c.instrumentId === f.instrumentId))),

    getImage: async (id) => (await needImage(check(ImageId, id, 'image id'))).meta,
    getImageUrl: async (id) => {
      const known = urls.get(check(ImageId, id, 'image id'));
      if (known) return known;
      const url = imageUrl(await needImage(id));
      urls.set(id, url);
      return url;
    },
    uploadImage,

    createAccount: (input) => command(CreateAccountInput, 'account', input, (s, i, at) => ledger.createAccount(s, i, at, config)),
    createAuction: (input) => command(CreateAuctionInput, 'auction', input, ledger.createAuction),
    updateAuction: (input) => command(UpdateAuctionInput, 'auction update', input, ledger.updateAuction),
    submitLot,
    reviewLot: (input) => command(ReviewLotInput, 'review', input, ledger.reviewLot),
    updateLotSettings: (input) => command(UpdateLotSettingsInput, 'lot settings', input, ledger.updateLotSettings),
    reorderLots: (input) => command(ReorderLotsInput, 'running order', input, ledger.reorderLots),
    startAuction: (input) => command(AuctionActionInput, 'start', input, ledger.startAuction),
    openNextSale: (input) => command(AuctionActionInput, 'opening', input, ledger.openNextSale),
    callSale: (input) => command(SaleActionInput, 'call', input, ledger.callSale),
    hammerSale: (input) => command(SaleActionInput, 'hammer', input, ledger.hammerSale),
    endAuction: (input) => command(AuctionActionInput, 'end', input, ledger.endAuction),
    placeBid: (input) => command(PlaceBidInput, 'bid', input, ledger.placeBid),
    requestCheckIn: (input) => command(RequestCheckInInput, 'check-in request', input, ledger.requestCheckIn),
    respondCheckIn: (input) => command(RespondCheckInInput, 'check-in answer', input, ledger.respondCheckIn),
  };

  return {
    api,
    store,
    tick: () => {
      const at = clock.now();
      return store.transact((s) => ({ state: ledger.advance(s, at, config), result: undefined }));
    },
  };
}

/** A clock that only moves when told to. For tests and deterministic demos. */
export function createManualClock(start: Timestamp): Clock & { set(t: Timestamp): void; advanceBy(ms: number): void } {
  let t = start;
  return {
    now: () => t,
    set: (next) => {
      if (next < t) throw new Error(`bug: manual clock cannot go backwards (${next} < ${t})`);
      t = next;
    },
    advanceBy: (ms) => {
      if (ms < 0) throw new Error('bug: advanceBy needs ms ≥ 0');
      t += ms;
    },
  };
}

export const systemClock: Clock = { now: () => Date.now() };
