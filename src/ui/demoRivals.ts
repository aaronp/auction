import { useEffect } from 'react';
import type { Auction } from '../api/schemas';
import { mulberry32, rivalBidDecision } from '../demo/eyam';
import { useAuctionApi, useCommand } from './hooks';
import { currentSale, leadingBid, nextBidFloor, type AuctionView } from './view';

export interface RivalSettings {
  readonly enabled: boolean;
  readonly seed: number;
  readonly ceiling: number;
}

/**
 * Edge effect for demos: while enabled, seeded rival bidders bid on the open sale at seeded
 * intervals. Run it in ONE tab (the auctioneer's) so bids aren't doubled. Returns the last
 * refusal, so a rejected bot bid is visible rather than silent.
 */
export function useDemoRivals(view: AuctionView, auction: Auction, settings: RivalSettings, rivalIds: readonly string[]): string | null {
  const api = useAuctionApi();
  const { run, error } = useCommand();
  const sale = currentSale(view, auction);
  const bidCount = sale?.bids.length ?? 0;
  const rivalsKey = rivalIds.join(',');
  useEffect(() => {
    if (!settings.enabled || !sale || rivalsKey === '') return;
    const delay = 2500 + Math.floor(mulberry32(settings.seed * 7919 + bidCount)() * 4000);
    const id = setTimeout(() => {
      const decision = rivalBidDecision({
        seed: settings.seed,
        bidCount,
        minimumNext: nextBidFloor(sale),
        leaderId: leadingBid(sale)?.bidderId ?? null,
        rivals: rivalsKey.split(','),
        ceiling: settings.ceiling,
      });
      if (decision) void run(() => api.placeBid({ saleId: sale.id, bidderId: decision.bidderId, amount: decision.amount }));
    }, delay);
    return () => clearTimeout(id);
  }, [api, run, settings.enabled, settings.seed, settings.ceiling, sale, bidCount, rivalsKey]);
  return error;
}
