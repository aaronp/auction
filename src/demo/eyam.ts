/**
 * Demo fixtures for the Eyam walkthrough. Everything here goes through the public
 * AuctionApi, so it doubles as an example of how a client drives the lifecycle.
 * All names and items are illustrative demo data.
 */
import type { AuctionApi } from '../api/AuctionApi';
import type { Account, Auction, LotTerms, Timestamp } from '../api/schemas';

export const DEMO_STARTER_CREDITS = 120;

export function eyamAccounts(): readonly Account[] {
  const villager = (id: string, displayName: string, paddle: number): Account => ({ id, displayName, role: 'villager', paddle, credits: DEMO_STARTER_CREDITS, reservedCredits: 0 });
  const other = (id: string, displayName: string, role: 'organiser' | 'donor'): Account => ({ id, displayName, role, paddle: null, credits: 0, reservedCredits: 0 });
  return [
    other('committee', 'Festival committee', 'organiser'),
    other('baker', 'The baker', 'donor'),
    other('tearoom', 'The tea room', 'donor'),
    other('guide', 'Village guide', 'donor'),
    villager('alice', 'Alice', 7),
    villager('paddle-4', 'Sam', 4),
    villager('paddle-12', 'Priya', 12),
    villager('paddle-19', 'Tom', 19),
  ];
}

export const BREAD_WORKSHOP: LotTerms = {
  title: 'Bread workshop at the village bakery',
  description: 'A morning learning to shape and bake a sourdough loaf. You take the loaf home.',
  capacity: 2,
  useOn: '2027-05-15',
  transferCutoff: '2027-05-08',
  redemptionTerms: 'Arrive by 9:30. I’ll check you in at the door; one place admits one person.',
  suggestedOpeningBid: 10,
  imageIds: [],
};

export const AFTERNOON_TEA: LotTerms = {
  title: 'Afternoon tea for four',
  description: 'Sandwiches, scones and cake for four in the tea room garden.',
  capacity: 1,
  useOn: null,
  transferCutoff: null,
  redemptionTerms: 'Book any weekday afternoon before the end of August. Show your pass when you arrive.',
  suggestedOpeningBid: 15,
  imageIds: [],
};

export const VILLAGE_WALK: LotTerms = {
  title: 'Guided history walk for two',
  description: 'A two-hour walk through the village’s plague-year history with a local guide.',
  capacity: 1,
  useOn: '2027-06-05',
  transferCutoff: '2027-06-01',
  redemptionTerms: 'Meet at the church gate at 10:00.',
  suggestedOpeningBid: 8,
  imageIds: [],
};

/** Create the Eyam auction with three accepted lots (one manual with a reserve). Starts at `startsAt`. */
export async function seedEyamAuction(api: AuctionApi, startsAt: Timestamp): Promise<Auction> {
  const auction = await api.createAuction({
    organiserId: 'committee',
    title: 'Eyam Village Auction',
    description: 'Festival fundraiser in the village hall. All proceeds go to the festival.',
    scheduledStart: startsAt,
    settings: { defaultMode: 'timed', defaultDurationMs: 45_000, softCloseMs: 15_000, proceedsTo: 'organiser' },
  });
  const lots = [
    await api.submitLot({ auctionId: auction.id, donorId: 'baker', terms: BREAD_WORKSHOP }),
    await api.submitLot({ auctionId: auction.id, donorId: 'tearoom', terms: AFTERNOON_TEA }),
    await api.submitLot({ auctionId: auction.id, donorId: 'guide', terms: VILLAGE_WALK }),
  ];
  for (const lot of lots) await api.reviewLot({ lotId: lot.id, reviewerId: 'committee', decision: 'accept', note: null });
  const tea = lots[1] ?? (() => { throw new Error('bug: tea lot missing'); })();
  await api.updateLotSettings({ lotId: tea.id, by: 'committee', settings: { mode: 'manual', durationMs: 45_000, openingBid: 15, reserve: 25 } });
  return api.getAuction(auction.id);
}

/**
 * Deterministic rival bidders for demos. Given a seed and the current state of a sale,
 * decide which rival bids and how much. Pure: no randomness without a seed.
 */
export function rivalBidDecision(args: {
  readonly seed: number;
  readonly bidCount: number;
  readonly minimumNext: number;
  readonly leaderId: string | null;
  readonly rivals: readonly string[];
  readonly ceiling: number;
}): { readonly bidderId: string; readonly amount: number } | null {
  if (!Number.isInteger(args.seed)) throw new Error(`bug: rival seed must be an integer, got ${args.seed}`);
  if (args.rivals.length === 0) throw new Error('bug: no rivals to bid with');
  const r = mulberry32(args.seed * 1000 + args.bidCount)();
  const amount = args.minimumNext + Math.floor(r * 3);
  if (amount > args.ceiling) return null;
  const candidates = args.rivals.filter((id) => id !== args.leaderId);
  const pick = candidates[Math.floor(r * 997) % candidates.length];
  return pick === undefined ? null : { bidderId: pick, amount };
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
