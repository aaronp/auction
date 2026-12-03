import type { Auction } from '../../api/schemas';
import { seedEyamAuction } from '../../demo/eyam';
import { ErrorNote, Pill } from '../components/common';
import { formatWhen } from '../format';
import { useAuctionApi, useCommand, useWorld } from '../hooks';
import { auctionHref } from '../routes';
import { accountOf, auctionTotals, type AuctionView } from '../view';

export function HomeScreen({ view }: { readonly view: AuctionView }) {
  const api = useAuctionApi();
  const { resetAll, coordination } = useWorld();
  const cmd = useCommand();
  const order = { live: 0, planning: 1, ended: 2 } as const;
  const auctions = [...view.auctions].sort((a, b) => order[a.status] - order[b.status] || (a.scheduledStart ?? 0) - (b.scheduledStart ?? 0));

  return (
    <div className="page stack" style={{ gap: 32 }}>
      <section className="home-hero">
        <h1 className="display">Village auctions, without the paperwork</h1>
        <p className="lede">Run a lively room on the night, and see every lot paid, handed over and used afterwards.</p>
      </section>

      <section className="choice-grid" aria-label="What would you like to do?">
        <a className="choice" href="#create">
          <span className="choice-kicker">For organisers</span>
          <span className="choice-title">Run an auction</span>
          <span className="choice-body">Set the date, take in items, arrange the running order, then run it live with a big screen and phones.</span>
          <span className="choice-go" aria-hidden="true">Start →</span>
        </a>
        <a className="choice" href="#list">
          <span className="choice-kicker">For donors and sellers</span>
          <span className="choice-title">List an item</span>
          <span className="choice-body">Offer something into an auction: a place at a workshop, a meal, a service. The organiser takes it from there.</span>
          <span className="choice-go" aria-hidden="true">List →</span>
        </a>
      </section>

      <section className="stack" style={{ gap: 14 }} aria-labelledby="auctions-h">
        <div className="spread" style={{ flexWrap: 'wrap' }}>
          <h2 id="auctions-h" className="h2">Auctions</h2>
          {view.auctions.length === 0 && (
            <button type="button" className="btn small" disabled={cmd.busy} onClick={() => cmd.run(() => seedEyamAuction(api, Date.now() + 2 * 3600_000))}>
              Load the Eyam demo
            </button>
          )}
        </div>
        <ErrorNote message={cmd.error} />
        {auctions.length === 0 ? (
          <div className="card muted">No auctions yet. Run one, or load the Eyam demo to look around.</div>
        ) : (
          <div className="auction-list">
            {auctions.map((a) => <AuctionCard key={a.id} view={view} auction={a} />)}
          </div>
        )}
      </section>

      <footer className="muted foot">
        <span>
          Prototype · data lives in this browser{coordination === 'single-tab' ? ' tab only (this browser blocks sharing between tabs)' : ' and is shared between its tabs'}.
          {coordination === 'unlocked' && ' Tabs share data without locking, so two simultaneous actions could clash.'}
        </span>
        <button type="button" className="btn small ghost" onClick={resetAll}>Clear all data</button>
      </footer>
    </div>
  );
}

function AuctionCard({ view, auction: a }: { readonly view: AuctionView; readonly auction: Auction }) {
  const t = auctionTotals(view, a);
  const waiting = view.lots.filter((l) => l.auctionId === a.id && l.status === 'submitted').length;
  const status = { planning: <Pill tone="accent">Planning</Pill>, live: <Pill tone="live">Live now</Pill>, ended: <Pill tone="plain">Ended</Pill> }[a.status];
  return (
    <article className="card stack auction-card" style={{ gap: 12 }}>
      <div className="spread" style={{ alignItems: 'flex-start' }}>
        <div className="stack" style={{ gap: 4 }}>
          <h3 className="h3">{a.title}</h3>
          <span className="muted" style={{ fontSize: 14 }}>
            {accountOf(view, a.organiserId).displayName}
            {a.scheduledStart !== null && a.status === 'planning' && ` · ${formatWhen(a.scheduledStart)}`}
          </span>
        </div>
        {status}
      </div>
      <span className="muted" style={{ fontSize: 14 }}>
        {a.lotOrder.length} {a.lotOrder.length === 1 ? 'lot' : 'lots'}
        {waiting > 0 && ` · ${waiting} waiting for review`}
        {a.status !== 'planning' && ` · ${t.raised} credits raised`}
        {a.listingsOpen && a.status !== 'ended' && ' · taking items'}
      </span>
      <nav className="link-row" aria-label={`${a.title} pages`}>
        <a href={auctionHref(a.id, 'manage')}>Manage</a>
        {a.listingsOpen && a.status !== 'ended' && <a href={auctionHref(a.id, 'list')}>List an item</a>}
        <a href={auctionHref(a.id, 'bid')}>Bid</a>
        <a href={auctionHref(a.id, 'screen')} target="_blank" rel="noreferrer">Big screen ↗</a>
        <a href={auctionHref(a.id, 'auctioneer')}>Auctioneer</a>
        <a href={auctionHref(a.id, 'settlement')}>Settlement</a>
      </nav>
    </article>
  );
}
