/**
 * Wire-level schemas for the village auction API.
 *
 * These are the contract between the UI and whatever implements `AuctionApi`
 * (the in-memory prototype today, the mychain.dev Digital Settlement service later).
 * Every field documents WHAT it is and WHY it exists, so an implementer for the
 * real chain can map each one onto a DSD record without guessing.
 *
 * Vocabulary (DSD → UX):
 *   auction     → "auction"              (an event with a running order of lots)
 *   instrument  → "lot"                  (what is being auctioned, with an issue cap)
 *   unit        → "place" / "item"       (one of a lot's units; each is sold separately)
 *   trade       → "winning bid"          (Execute)
 *   obligation  → "who owes what"        (Clear)
 *   receipt     → "receipt"              (Settle)
 *   redemption  → "check-in"             (Redeem)
 *
 * Personas (permissions are NOT enforced in the prototype UI, but every command names
 * who acts, and the ledger checks roles so a permissioned back end can slot in):
 *   organiser — creates and runs an auction, reviews listings, is the auctioneer
 *   donor     — lists items into an auction, checks winners in on the day
 *   villager  — bids, pays, redeems
 */
import { Type, type Static } from '@sinclair/typebox';

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

export const Timestamp = Type.Integer({
  minimum: 0,
  description:
    'Milliseconds since the Unix epoch (UTC). Every time-dependent rule (closing, soft-close, settlement latency) is evaluated against an explicit timestamp so behaviour is reproducible in tests.',
  examples: [1764597600000],
});
export type Timestamp = Static<typeof Timestamp>;

export const Credits = Type.Integer({
  minimum: 0,
  description:
    'An amount of demo festival credits. Whole numbers only: the village auction never needs fractions, and integers avoid rounding bugs when the real chain is attached.',
  examples: [30],
});
export type Credits = Static<typeof Credits>;

export const IsoDate = Type.String({
  pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  description: 'A calendar date (YYYY-MM-DD) in the village’s local time, for human-facing days such as the day a place is used and the transfer cutoff.',
  examples: ['2027-05-15'],
});
export type IsoDate = Static<typeof IsoDate>;

const Id = (what: string, prefix: string) =>
  Type.String({
    pattern: `^${prefix}-[0-9]+$`,
    description: `Identifier of a ${what}. Assigned by the API (never by the UI) so it is unique; the prefix keeps logs and URLs readable.`,
    examples: [`${prefix}-1`],
  });

export const AccountId = Type.String({
  pattern: '^[a-z0-9][a-z0-9-]{0,63}$',
  description:
    'Identifier of a participant account. Lower-case slug so it can appear in URLs (e.g. a personal settlement link). On the real chain this maps to an account address.',
  examples: ['alice', 'committee', 'acc-7'],
});
export type AccountId = Static<typeof AccountId>;

export const AuctionId = Id('auction (an event with a running order of lots)', 'auc');
export type AuctionId = Static<typeof AuctionId>;
export const LotId = Id('lot (an item offered into an auction)', 'lot');
export type LotId = Static<typeof LotId>;
export const InstrumentId = Id('instrument (the registered, capped set of units a lot becomes once accepted)', 'ins');
export type InstrumentId = Static<typeof InstrumentId>;
export const SaleId = Id('sale (the auction of ONE unit of a lot)', 'sale');
export type SaleId = Static<typeof SaleId>;
export const BidId = Id('bid', 'bid');
export type BidId = Static<typeof BidId>;
export const TradeId = Id('trade (a won sale submitted for settlement)', 'trade');
export type TradeId = Static<typeof TradeId>;
export const ObligationId = Id('obligation (one side of a trade still owed)', 'obl');
export type ObligationId = Static<typeof ObligationId>;
export const ReceiptId = Id('settlement receipt', 'rcpt');
export type ReceiptId = Static<typeof ReceiptId>;
export const CheckInId = Id('check-in request', 'chk');
export type CheckInId = Static<typeof CheckInId>;

// ---------------------------------------------------------------------------
// Accounts and balances
// ---------------------------------------------------------------------------

export const Role = Type.Union([Type.Literal('villager'), Type.Literal('donor'), Type.Literal('organiser')], {
  description:
    'What the account may do. `organiser` creates and runs auctions; `donor` lists items and checks people in; `villager` bids and redeems. The ledger checks roles on every command so a permissioned back end needs no new rules.',
  examples: ['villager'],
});
export type Role = Static<typeof Role>;

export const Account = Type.Object(
  {
    id: AccountId,
    displayName: Type.String({ minLength: 1, maxLength: 60, description: 'Name shown to the person themselves and to organisers.', examples: ['Alice', 'The baker'] }),
    role: Role,
    paddle: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()], {
      description: 'Bidder paddle number (villagers only). Public screens show "Paddle 12" rather than names, so nobody is named on the big screen.',
      examples: [12, null],
    }),
    credits: Credits,
    reservedCredits: Type.Integer({
      minimum: 0,
      description:
        'Credits set aside for trades being cleared. Spendable = credits − reservedCredits. Bidding does NOT reserve; only clearing a won trade does, matching the UX promise "nothing leaves your account unless you win".',
      examples: [0, 30],
    }),
  },
  { description: 'A participant and their festival-credit balance.', additionalProperties: false },
);
export type Account = Static<typeof Account>;

export const Holding = Type.Object(
  {
    accountId: AccountId,
    instrumentId: InstrumentId,
    quantity: Type.Integer({ minimum: 0, description: 'Units held (including reserved ones). Decreases on delivery or redemption.', examples: [1] }),
    reserved: Type.Integer({ minimum: 0, description: 'Units set aside for trades being cleared, so the same unit cannot be sold twice.', examples: [0] }),
  },
  { description: 'How many units of one instrument an account holds.', additionalProperties: false },
);
export type Holding = Static<typeof Holding>;

// ---------------------------------------------------------------------------
// Images (lot photos and screenshots)
// ---------------------------------------------------------------------------

export const MAX_LOT_IMAGES = 3;
export const MAX_IMAGE_BYTES = 2_000_000;

export const ImageId = Type.String({
  pattern: '^img-[0-9a-f]{16}$',
  description:
    'Identifier of an uploaded image, derived from a hash of its bytes, so the same picture uploaded twice gets the same id and no coordination is needed between tabs or servers.',
  examples: ['img-3f9a1c0b7d2e4a61'],
});
export type ImageId = Static<typeof ImageId>;

export const ImageMediaType = Type.Union([Type.Literal('image/jpeg'), Type.Literal('image/png'), Type.Literal('image/webp')], {
  description: 'Formats every browser can show. The UI re-encodes whatever the donor drops (photos, screenshots) to JPEG before upload.',
  examples: ['image/jpeg'],
});
export type ImageMediaType = Static<typeof ImageMediaType>;

export const ImageMeta = Type.Object(
  {
    id: ImageId,
    mediaType: ImageMediaType,
    width: Type.Integer({ minimum: 1, maximum: 4096, description: 'Pixel width as encoded. Lets screens reserve space before the image loads, so nothing jumps.', examples: [1600] }),
    height: Type.Integer({ minimum: 1, maximum: 4096, description: 'Pixel height as encoded.', examples: [1200] }),
    byteLength: Type.Integer({ minimum: 1, maximum: MAX_IMAGE_BYTES, description: 'Size in bytes. Capped so a full catalogue still loads quickly on village-hall wifi.', examples: [184_000] }),
    uploadedBy: AccountId,
  },
  { description: 'What is known about an uploaded image. The bytes are fetched separately with getImageUrl.', additionalProperties: false },
);
export type ImageMeta = Static<typeof ImageMeta>;

// ---------------------------------------------------------------------------
// Auctions
// ---------------------------------------------------------------------------

export const SaleMode = Type.Union([Type.Literal('timed'), Type.Literal('manual')], {
  description:
    '`timed`: closes on its own when the clock runs out, with soft-close extensions. `manual`: no clock; the auctioneer calls "Going once", "Going twice" and brings the hammer down (Sold or Pass). A new bid resets the calls.',
  examples: ['timed'],
});
export type SaleMode = Static<typeof SaleMode>;

export const ProceedsTo = Type.Union([Type.Literal('organiser'), Type.Literal('donor')], {
  description:
    'Who receives the credits a lot raises. `organiser` = the item is a donation to the auction (village fundraiser: units are issued to the organiser, who sells them). `donor` = the donor sells their own item and the auction only runs the sale.',
  examples: ['organiser'],
});
export type ProceedsTo = Static<typeof ProceedsTo>;

export const AuctionSettings = Type.Object(
  {
    defaultMode: SaleMode,
    defaultDurationMs: Type.Integer({ minimum: 5000, maximum: 3_600_000, description: 'Clock length given to newly accepted timed lots. Each lot can override it.', examples: [60000] }),
    softCloseMs: Type.Integer({ minimum: 0, maximum: 300_000, description: 'In timed lots, a bid with less than this left pushes the close to bid time + softCloseMs. Stops last-second sniping in a room of neighbours.', examples: [15000] }),
    proceedsTo: ProceedsTo,
  },
  { description: 'Auction-wide rules and the defaults new lots start from.', additionalProperties: false },
);
export type AuctionSettings = Static<typeof AuctionSettings>;

export const AuctionStatus = Type.Union([Type.Literal('planning'), Type.Literal('live'), Type.Literal('ended')], {
  description: '`planning`: taking listings, arranging lots. `live`: the auctioneer is selling. `ended`: no more selling; settlement and check-in continue.',
});
export type AuctionStatus = Static<typeof AuctionStatus>;

export const Auction = Type.Object(
  {
    id: AuctionId,
    title: Type.String({ minLength: 3, maxLength: 120, description: 'Event name shown on every screen.', examples: ['Eyam Village Auction'] }),
    description: Type.String({ maxLength: 1000, description: 'Where, when and why, for the landing page and listing form.', examples: ['Festival fundraiser in the village hall.'] }),
    organiserId: AccountId,
    scheduledStart: Type.Union([Timestamp, Type.Null()], {
      description: 'When the auction is planned to start. Shown on screens as "Starts at…". Starting is still an explicit action by the auctioneer, so a late start never surprises the room.',
    }),
    listingsOpen: Type.Boolean({ description: 'Whether donors may still list items. Organisers close it once the catalogue is set.' }),
    status: AuctionStatus,
    startedAt: Type.Union([Timestamp, Type.Null()]),
    endedAt: Type.Union([Timestamp, Type.Null()]),
    settings: AuctionSettings,
    lotOrder: Type.Array(LotId, { description: 'Running order of ACCEPTED lots. Each lot’s units are sold one after another in this order.' }),
  },
  { description: 'An auction event.', additionalProperties: false },
);
export type Auction = Static<typeof Auction>;

// ---------------------------------------------------------------------------
// Lots (register and issue)
// ---------------------------------------------------------------------------

export const LotTerms = Type.Object(
  {
    title: Type.String({ minLength: 3, maxLength: 120, description: 'What is offered, in the donor’s words. The lot heading everywhere.', examples: ['Bread workshop at the village bakery'] }),
    description: Type.String({ maxLength: 1000, description: 'More detail for the catalogue.', examples: ['Learn to shape and bake a sourdough loaf.'] }),
    capacity: Type.Integer({ minimum: 1, maximum: 20, description: 'How many units exist (e.g. places). Becomes the instrument’s issue cap: no more can ever be created. Each unit is sold separately.', examples: [2] }),
    useOn: Type.Union([IsoDate, Type.Null()], { description: 'The day the item is used or collected, if it has one.', examples: ['2027-05-15', null] }),
    transferCutoff: Type.Union([IsoDate, Type.Null()], { description: 'Last day a winner may pass the item on. Null = not transferable after purchase. Must be on or before useOn.', examples: ['2027-05-08', null] }),
    redemptionTerms: Type.String({ minLength: 3, maxLength: 500, description: 'How the item is used or collected, shown to winners.', examples: ['Arrive by 9:30. I’ll check you in at the door.'] }),
    suggestedOpeningBid: Type.Integer({ minimum: 1, description: 'Donor’s suggestion. The organiser sets the actual opening bid and reserve when accepting.', examples: [10] }),
    imageIds: Type.Array(ImageId, {
      maxItems: MAX_LOT_IMAGES,
      uniqueItems: true,
      description:
        'Up to three pictures, in display order; the first is the cover used for thumbnails. Each must already be uploaded with uploadImage. Bidders can flick through them, and the big screen cycles through them while the lot is up.',
      examples: [['img-3f9a1c0b7d2e4a61'], []],
    }),
  },
  { description: 'Everything the donor specifies when listing an item.', additionalProperties: false },
);
export type LotTerms = Static<typeof LotTerms>;

export const LotSettings = Type.Object(
  {
    mode: SaleMode,
    durationMs: Type.Integer({ minimum: 5000, maximum: 3_600_000, description: 'Clock length for timed lots. Ignored for manual lots, but kept so switching modes back restores it.', examples: [60000] }),
    openingBid: Type.Integer({ minimum: 1, description: 'Lowest acceptable first bid for each unit.', examples: [10] }),
    reserve: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()], {
      description:
        'Lowest winning bid the organiser will accept, or null for none. ORGANISER-ONLY: bidder-facing screens show only whether it is met. A permissioned back end should redact the amount for other personas.',
      examples: [25, null],
    }),
  },
  { description: 'How the organiser sells this lot. Editable until its first unit goes under the hammer.', additionalProperties: false },
);
export type LotSettings = Static<typeof LotSettings>;

export const LotStatus = Type.Union([Type.Literal('submitted'), Type.Literal('returned'), Type.Literal('accepted')], {
  description: '`submitted` = waiting for the organiser; `returned` = organiser asked for changes (see reviewNote); `accepted` = instrument issued, units in the running order.',
});
export type LotStatus = Static<typeof LotStatus>;

export const Lot = Type.Object(
  {
    id: LotId,
    auctionId: AuctionId,
    donorId: AccountId,
    terms: LotTerms,
    status: LotStatus,
    submittedAt: Timestamp,
    reviewNote: Type.Union([Type.String(), Type.Null()], { description: 'Organiser’s note when returning a lot; null otherwise.' }),
    settings: Type.Union([LotSettings, Type.Null()], { description: 'Set when accepted (from auction defaults and the suggested opening bid).' }),
    instrumentId: Type.Union([InstrumentId, Type.Null()], { description: 'Set when accepted: the instrument representing this lot’s units.' }),
    saleIds: Type.Array(SaleId, { description: 'One sale per unit, in selling order. Empty until accepted.' }),
  },
  { description: 'An item listed into an auction.', additionalProperties: false },
);
export type Lot = Static<typeof Lot>;

export const Instrument = Type.Object(
  {
    id: InstrumentId,
    lotId: LotId,
    issuerId: AccountId,
    terms: LotTerms,
    issueCap: Type.Integer({ minimum: 1, description: 'Maximum units ever issued (= terms.capacity).', examples: [2] }),
    issued: Type.Integer({ minimum: 0, description: 'Units issued so far. Never exceeds issueCap.', examples: [2] }),
    redeemed: Type.Integer({ minimum: 0, description: 'Units used. The donor sees issued − redeemed as "still to use".', examples: [1] }),
  },
  { description: 'DSD instrument: issuer (the donor), terms and issue cap.', additionalProperties: false },
);
export type Instrument = Static<typeof Instrument>;

// ---------------------------------------------------------------------------
// Execute: sales and bids
// ---------------------------------------------------------------------------

export const Bid = Type.Object(
  { id: BidId, bidderId: AccountId, amount: Credits, at: Timestamp },
  { description: 'One accepted bid. Rejected bids are never stored.', additionalProperties: false },
);
export type Bid = Static<typeof Bid>;

export const SaleStatus = Type.Union(
  [Type.Literal('scheduled'), Type.Literal('open'), Type.Literal('sold'), Type.Literal('passed'), Type.Literal('withdrawn')],
  { description: '`scheduled` → `open` → `sold` (winner) or `passed` (no bids or reserve not met). `withdrawn` = the auction ended before this unit was offered.' },
);
export type SaleStatus = Static<typeof SaleStatus>;

export const PassReason = Type.Union([Type.Literal('no_bids'), Type.Literal('reserve_not_met'), Type.Null()], {
  description: 'Why a sale passed, so screens can say so plainly. Null unless status is `passed`.',
});

export const Sale = Type.Object(
  {
    id: SaleId,
    auctionId: AuctionId,
    lotId: LotId,
    instrumentId: InstrumentId,
    sellerId: AccountId,
    unitNumber: Type.Integer({ minimum: 1, description: '1-based unit within the lot, for "Place 1 of 2".', examples: [1] }),
    unitsInLot: Type.Integer({ minimum: 1, description: 'Total units in the lot.', examples: [2] }),
    status: SaleStatus,
    settings: Type.Union([LotSettings, Type.Null()], { description: 'Snapshot of the lot settings taken when this unit opened. Null while scheduled (screens read the lot’s settings instead).' }),
    softCloseMs: Type.Integer({ minimum: 0, description: 'Snapshot of the auction soft-close at opening (timed only).' }),
    openedAt: Type.Union([Timestamp, Type.Null()]),
    endsAt: Type.Union([Timestamp, Type.Null()], { description: 'Timed sales only: when bidding closes. Moves later when a bid lands within softCloseMs.' }),
    calls: Type.Integer({ minimum: 0, maximum: 2, description: 'Manual sales only: 0 none, 1 "Going once", 2 "Going twice". Reset to 0 by every new bid.', examples: [0] }),
    closedAt: Type.Union([Timestamp, Type.Null()]),
    passReason: PassReason,
    bids: Type.Array(Bid, { description: 'Accepted bids, oldest first. The last one leads.' }),
    tradeId: Type.Union([TradeId, Type.Null()], { description: 'Set when the sale closes with a winner.' }),
  },
  { description: 'The auction of a single unit.', additionalProperties: false },
);
export type Sale = Static<typeof Sale>;

// ---------------------------------------------------------------------------
// Clear and settle
// ---------------------------------------------------------------------------

export const TradeStatus = Type.Union(
  [Type.Literal('executed'), Type.Literal('cleared'), Type.Literal('settled'), Type.Literal('failed')],
  {
    description:
      '`executed` = winning bid recorded; `cleared` = both sides reserved, obligations open; `settled` = swapped atomically, receipt issued; `failed` = clearing found a side could not deliver (see failureReason).',
  },
);
export type TradeStatus = Static<typeof TradeStatus>;

export const Trade = Type.Object(
  {
    id: TradeId,
    auctionId: AuctionId,
    saleId: SaleId,
    instrumentId: InstrumentId,
    buyerId: AccountId,
    sellerId: AccountId,
    quantity: Type.Integer({ minimum: 1, examples: [1], description: 'Units traded. Always 1 here; explicit for the DSD record.' }),
    price: Credits,
    evidence: Type.Object(
      {
        winningBidId: BidId,
        closedAt: Timestamp,
        submittedBy: Type.Literal('auction', { description: 'Which service asserted agreement. Clearing checks this authority.' }),
      },
      { description: 'Evidence of agreement: which bid won and when the sale closed.', additionalProperties: false },
    ),
    status: TradeStatus,
    executedAt: Timestamp,
    clearedAt: Type.Union([Timestamp, Type.Null()]),
    settledAt: Type.Union([Timestamp, Type.Null()]),
    obligationIds: Type.Array(ObligationId, { description: 'The two linked obligations created at clearing.' }),
    receiptId: Type.Union([ReceiptId, Type.Null()]),
    failureReason: Type.Union([Type.String(), Type.Null()], { description: 'Plain-language reason, shown under "Needs attention".' }),
  },
  { description: 'DSD trade, from Execute through Settle.', additionalProperties: false },
);
export type Trade = Static<typeof Trade>;

export const Obligation = Type.Object(
  {
    id: ObligationId,
    tradeId: TradeId,
    debtorId: AccountId,
    creditorId: AccountId,
    asset: Type.Union(
      [
        Type.Object({ kind: Type.Literal('unit'), instrumentId: InstrumentId, quantity: Type.Integer({ minimum: 1 }) }, { additionalProperties: false }),
        Type.Object({ kind: Type.Literal('credits'), amount: Credits }, { additionalProperties: false }),
      ],
      { description: 'What is owed: units of an instrument, or credits.' },
    ),
    status: Type.Union([Type.Literal('open'), Type.Literal('discharged')], { description: 'Discharged only by settlement, both obligations together.' }),
  },
  { description: '"The committee owes Alice one place" / "Alice owes the committee 30 credits".', additionalProperties: false },
);
export type Obligation = Static<typeof Obligation>;

export const Receipt = Type.Object(
  {
    id: ReceiptId,
    tradeId: TradeId,
    settledAt: Timestamp,
    reference: Type.String({ description: 'Short human reference printed on screens: A<auction>-L<lot>-U<unit>-<price>.', examples: ['A1-L1-U1-030'] }),
  },
  { description: 'Proof of settlement, referencing the original trade.', additionalProperties: false },
);
export type Receipt = Static<typeof Receipt>;

// ---------------------------------------------------------------------------
// Redeem
// ---------------------------------------------------------------------------

export const CheckIn = Type.Object(
  {
    id: CheckInId,
    instrumentId: InstrumentId,
    requestedBy: AccountId,
    holderId: AccountId,
    status: Type.Union([Type.Literal('pending'), Type.Literal('approved'), Type.Literal('declined')], {
      description: 'The donor asks (`pending`); the holder approves (unit redeemed) or declines.',
    }),
    requestedAt: Timestamp,
    respondedAt: Type.Union([Timestamp, Type.Null()]),
  },
  { description: 'Holder authorises the issuer to redeem one unit.', additionalProperties: false },
);
export type CheckIn = Static<typeof CheckIn>;

// ---------------------------------------------------------------------------
// Command inputs (validated at the API boundary)
// ---------------------------------------------------------------------------

export const CreateAccountInput = Type.Object(
  {
    displayName: Type.String({ minLength: 1, maxLength: 60, description: 'What to call them.' }),
    role: Role,
  },
  { description: 'Register a participant. Villagers get demo credits and the next paddle number.', additionalProperties: false },
);
export type CreateAccountInput = Static<typeof CreateAccountInput>;

export const CreateAuctionInput = Type.Object(
  {
    organiserId: AccountId,
    title: Auction.properties.title,
    description: Auction.properties.description,
    scheduledStart: Auction.properties.scheduledStart,
    settings: AuctionSettings,
  },
  { additionalProperties: false },
);
export type CreateAuctionInput = Static<typeof CreateAuctionInput>;

export const UpdateAuctionInput = Type.Object(
  {
    auctionId: AuctionId,
    by: AccountId,
    title: Auction.properties.title,
    description: Auction.properties.description,
    scheduledStart: Auction.properties.scheduledStart,
    listingsOpen: Type.Boolean(),
    settings: AuctionSettings,
  },
  { description: 'Replace the editable auction fields. Settings changes apply to lots accepted afterwards (except softCloseMs, which applies to units opened afterwards).', additionalProperties: false },
);
export type UpdateAuctionInput = Static<typeof UpdateAuctionInput>;

export const SubmitLotInput = Type.Object(
  { auctionId: AuctionId, donorId: AccountId, terms: LotTerms },
  { description: 'Donor lists an item into an auction that is taking listings.', additionalProperties: false },
);
export type SubmitLotInput = Static<typeof SubmitLotInput>;

export const ReviewLotInput = Type.Object(
  {
    lotId: LotId,
    reviewerId: AccountId,
    decision: Type.Union([Type.Literal('accept'), Type.Literal('return')], { description: '`accept` issues the instrument and adds the lot to the end of the running order; `return` sends it back with a note.' }),
    note: Type.Union([Type.String({ maxLength: 500 }), Type.Null()], { description: 'Required when returning, so the donor knows what to change.' }),
  },
  { additionalProperties: false },
);
export type ReviewLotInput = Static<typeof ReviewLotInput>;

export const UpdateLotSettingsInput = Type.Object(
  { lotId: LotId, by: AccountId, settings: LotSettings },
  { additionalProperties: false },
);
export type UpdateLotSettingsInput = Static<typeof UpdateLotSettingsInput>;

export const ReorderLotsInput = Type.Object(
  {
    auctionId: AuctionId,
    by: AccountId,
    lotOrder: Type.Array(LotId, { description: 'The complete new running order. Must contain exactly the accepted lots; lots that have started selling must keep their places at the front.' }),
  },
  { additionalProperties: false },
);
export type ReorderLotsInput = Static<typeof ReorderLotsInput>;

export const AuctionActionInput = Type.Object({ auctionId: AuctionId, by: AccountId }, { additionalProperties: false });
export type AuctionActionInput = Static<typeof AuctionActionInput>;

export const SaleActionInput = Type.Object({ saleId: SaleId, by: AccountId }, { additionalProperties: false });
export type SaleActionInput = Static<typeof SaleActionInput>;

export const PlaceBidInput = Type.Object(
  { saleId: SaleId, bidderId: AccountId, amount: Credits },
  { description: 'Amount is the bidder’s total offer, not an increment.', additionalProperties: false },
);
export type PlaceBidInput = Static<typeof PlaceBidInput>;

export const RequestCheckInInput = Type.Object({ instrumentId: InstrumentId, requestedBy: AccountId, holderId: AccountId }, { additionalProperties: false });
export type RequestCheckInInput = Static<typeof RequestCheckInInput>;

export const RespondCheckInInput = Type.Object({ checkInId: CheckInId, holderId: AccountId, approve: Type.Boolean() }, { additionalProperties: false });
export type RespondCheckInInput = Static<typeof RespondCheckInInput>;

export const UploadImageInput = Type.Object(
  {
    uploadedBy: AccountId,
    mediaType: ImageMediaType,
    width: ImageMeta.properties.width,
    height: ImageMeta.properties.height,
    data: Type.Uint8Array({
      minByteLength: 1,
      maxByteLength: MAX_IMAGE_BYTES,
      description: 'The encoded image bytes. The service checks that they start with the signature of the stated mediaType.',
    }),
  },
  { description: 'Upload one image ahead of listing. Returns its id to put in LotTerms.imageIds.', additionalProperties: false },
);
export type UploadImageInput = Static<typeof UploadImageInput>;
