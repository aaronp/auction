/**
 * Hash routes. Plain `#name` hashes (letters, digits, hyphens) so they survive being shared
 * from hosted pages that only pass simple fragments, e.g. `#auc-1-screen`.
 */
export type AuctionPage = 'manage' | 'list' | 'screen' | 'bid' | 'auctioneer' | 'settlement';

export type Route =
  | { readonly name: 'home' }
  | { readonly name: 'create' }
  | { readonly name: 'pick-auction' }
  | { readonly name: 'auction'; readonly auctionId: string; readonly page: AuctionPage }
  | { readonly name: 'person'; readonly auctionId: string; readonly accountId: string }
  | { readonly name: 'not-found'; readonly hash: string };

const PAGES: readonly AuctionPage[] = ['manage', 'list', 'screen', 'bid', 'auctioneer', 'settlement'];

export function parseHash(hash: string): Route {
  const h = hash.replace(/^#/, '');
  if (h === '' || h === 'home') return { name: 'home' };
  if (h === 'create') return { name: 'create' };
  if (h === 'list') return { name: 'pick-auction' };
  const m = /^(auc-\d+)-(manage|list|screen|bid|auctioneer|settlement)(?:-([a-z0-9][a-z0-9-]*))?$/.exec(h);
  if (m) {
    const [, auctionId, page, accountId] = m as unknown as [string, string, AuctionPage, string | undefined];
    if (!PAGES.includes(page)) return { name: 'not-found', hash };
    if (accountId !== undefined) return page === 'settlement' ? { name: 'person', auctionId, accountId } : { name: 'not-found', hash };
    return { name: 'auction', auctionId, page };
  }
  return { name: 'not-found', hash };
}

export function toHash(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#home';
    case 'create':
      return '#create';
    case 'pick-auction':
      return '#list';
    case 'auction':
      return `#${route.auctionId}-${route.page}`;
    case 'person':
      return `#${route.auctionId}-settlement-${route.accountId}`;
    case 'not-found':
      return route.hash.startsWith('#') ? route.hash : `#${route.hash}`;
    default:
      throw new Error(`bug: unknown route ${JSON.stringify(route satisfies never)}`);
  }
}

export const auctionHref = (auctionId: string, page: AuctionPage): string => toHash({ name: 'auction', auctionId, page });
export const personHref = (auctionId: string, accountId: string): string => toHash({ name: 'person', auctionId, accountId });

/** Absolute URL for sharing/opening a page in another window. `base` is location.href without its hash. */
export const absoluteUrl = (base: string, hash: string): string => `${base.split('#')[0]}${hash}`;
