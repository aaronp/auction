/**
 * The seam between the UI and the settlement back end.
 *
 * The UI only ever talks to this interface. Today `createInMemoryAuctionApi` implements it
 * (shared across browser tabs through a `LedgerStore`); a `createMychainAuctionApi` can
 * implement the same interface against the mychain.dev DSD service without touching a screen.
 *
 * Rules for implementers:
 *  - Every method is async, because the real implementation is remote.
 *  - Commands either fully apply or reject with an `ApiError` (never partial effects).
 *  - Every command names who acts (`by`, `donorId`, `bidderId`…). The prototype UI does not
 *    authenticate, but the ledger checks roles; a real back end derives the actor from the session.
 *  - Queries return plain, immutable data matching the schemas in `./schemas`.
 *  - `subscribe` fires after ANY change (any tab, command, clock-driven close, settlement
 *    progress), so the UI can simply re-query. It does not say what changed.
 */
import type {
  Account,
  AccountId,
  Auction,
  AuctionActionInput,
  AuctionId,
  CheckIn,
  CreateAccountInput,
  CreateAuctionInput,
  Holding,
  ImageId,
  ImageMeta,
  Instrument,
  InstrumentId,
  Lot,
  LotId,
  Obligation,
  PlaceBidInput,
  Receipt,
  ReorderLotsInput,
  RequestCheckInInput,
  RespondCheckInInput,
  ReviewLotInput,
  Sale,
  SaleActionInput,
  SaleId,
  SubmitLotInput,
  Timestamp,
  Trade,
  TradeId,
  UpdateAuctionInput,
  UpdateLotSettingsInput,
  UploadImageInput,
} from './schemas';

export type Unsubscribe = () => void;

/** A trade with its obligations and receipt resolved, for status screens. */
export interface TradeDetail {
  readonly trade: Trade;
  readonly obligations: readonly Obligation[];
  readonly receipt: Receipt | null;
}

export interface AuctionQueries {
  /** The API's notion of "now". Screens use it for countdowns so they agree with closing rules. */
  now(): Promise<Timestamp>;
  listAccounts(): Promise<readonly Account[]>;
  getAccount(id: AccountId): Promise<Account>;
  listAuctions(): Promise<readonly Auction[]>;
  getAuction(id: AuctionId): Promise<Auction>;
  listLots(filter: { readonly auctionId?: AuctionId; readonly donorId?: AccountId }): Promise<readonly Lot[]>;
  getLot(id: LotId): Promise<Lot>;
  getInstrument(id: InstrumentId): Promise<Instrument>;
  listSales(filter: { readonly auctionId?: AuctionId }): Promise<readonly Sale[]>;
  getSale(id: SaleId): Promise<Sale>;
  /** Unit holdings of one account (credits live on the account). */
  listHoldings(accountId: AccountId): Promise<readonly Holding[]>;
  /** Every holder of one instrument — what the donor sees at the door. */
  listHolders(instrumentId: InstrumentId): Promise<readonly Holding[]>;
  listTrades(filter: { readonly auctionId?: AuctionId; readonly accountId?: AccountId }): Promise<readonly TradeDetail[]>;
  getTrade(id: TradeId): Promise<TradeDetail>;
  listCheckIns(filter: { readonly holderId?: AccountId; readonly instrumentId?: InstrumentId }): Promise<readonly CheckIn[]>;
  getImage(id: ImageId): Promise<ImageMeta>;
  /**
   * A URL the browser can put straight into <img src>. In-memory: a blob: URL valid for this tab.
   * A real back end returns an https URL (e.g. a CDN). Rejects with `not_found` if this
   * implementation has never seen the image.
   */
  getImageUrl(id: ImageId): Promise<string>;
}

export interface AuctionCommands {
  /** Register a participant (no sign-in in the prototype). */
  createAccount(input: CreateAccountInput): Promise<Account>;
  /** Store a picture for a lot. Content-addressed: uploading the same bytes again returns the same id. */
  uploadImage(input: UploadImageInput): Promise<ImageMeta>;

  // Planning ---------------------------------------------------------------
  createAuction(input: CreateAuctionInput): Promise<Auction>;
  updateAuction(input: UpdateAuctionInput): Promise<Auction>;
  /** Register: donor lists an item. Every id in terms.imageIds must have been uploaded first. */
  submitLot(input: SubmitLotInput): Promise<Lot>;
  /** Register + Issue: organiser accepts (issues the capped instrument) or returns it. */
  reviewLot(input: ReviewLotInput): Promise<Lot>;
  updateLotSettings(input: UpdateLotSettingsInput): Promise<Lot>;
  reorderLots(input: ReorderLotsInput): Promise<Auction>;

  // Running ----------------------------------------------------------------
  startAuction(input: AuctionActionInput): Promise<Auction>;
  /** Put the next unit in the running order under the hammer. */
  openNextSale(input: AuctionActionInput): Promise<Sale>;
  /** Manual sales: "Going once" → "Going twice". */
  callSale(input: SaleActionInput): Promise<Sale>;
  /** Manual sales: bring the hammer down. Sold if the reserve is met, otherwise passed. */
  hammerSale(input: SaleActionInput): Promise<Sale>;
  /** Stop selling. Units never offered are withdrawn. */
  endAuction(input: AuctionActionInput): Promise<Auction>;
  /** Execute happens when the sale closes: the leader at close becomes the trade. */
  placeBid(input: PlaceBidInput): Promise<Sale>;

  // Redeem -----------------------------------------------------------------
  requestCheckIn(input: RequestCheckInInput): Promise<CheckIn>;
  respondCheckIn(input: RespondCheckInInput): Promise<CheckIn>;
}

export interface AuctionApi extends AuctionQueries, AuctionCommands {
  subscribe(listener: () => void): Unsubscribe;
}
