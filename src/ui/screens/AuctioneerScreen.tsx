import { useMemo, useState } from 'react';
import type { Auction, Sale, Timestamp } from '../../api/schemas';
import { ErrorNote, Pill, durationLabel } from '../components/common';
import { LotThumb } from '../components/LotImages';
import { credits, formatWhen } from '../format';
import { useAuctionApi, useCommand } from '../hooks';
import { useDemoRivals, type RivalSettings } from '../demoRivals';
import { auctionHref } from '../routes';
import {
  accountOf,
  auctioneerWords,
  auctionTotals,
  currentSale,
  effectiveSettings,
  formatClock,
  fullName,
  isReserveMet,
  lastClosedSale,
  leadingBid,
  lotOf,
  nextSale,
  outcomeText,
  saleClock,
  salesInOrder,
  type AuctionView,
} from '../view';

/** The auctioneer's console: what's on the block, the calls and hammer, what's next, the running sheet. */
export function AuctioneerScreen({ view, now, auction: a }: { readonly view: AuctionView; readonly now: Timestamp; readonly auction: Auction }) {
  const api = useAuctionApi();
  const cmd = useCommand();
  const [rivals, setRivals] = useState<RivalSettings>({ enabled: false, seed: 7, ceiling: 40 });
  const rivalIds = useMemo(() => view.accounts.filter((x) => x.role === 'villager').map((x) => x.id), [view.accounts]);
  const rivalError = useDemoRivals(view, a, rivals, rivalIds);
  const open = currentSale(view, a);
  const next = nextSale(view, a);
  const last = lastClosedSale(view, a);
  const totals = auctionTotals(view, a);
  const by = a.organiserId;

  return (
    <div className="page wide-page stack" style={{ gap: 20 }}>
      <header className="spread" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div className="stack" style={{ gap: 6 }}>
          <span className="eyebrow">Auctioneer · {accountOf(view, by).displayName}</span>
          <h1 className="h1">{a.title}</h1>
          <span className="row muted" style={{ flexWrap: 'wrap', gap: 10 }}>
            {{ planning: <Pill tone="accent">Not started</Pill>, live: <Pill tone="live">Live</Pill>, ended: <Pill tone="plain">Ended</Pill> }[a.status]}
            <span>{credits(totals.raised + totals.onTheWay)} raised · {totals.sold} sold · {totals.passed} passed · {totals.remaining} to go</span>
          </span>
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <a className="btn small" href={auctionHref(a.id, 'screen')} target="_blank" rel="noreferrer">Big screen ↗</a>
          <a className="btn small" href={auctionHref(a.id, 'manage')}>Manage</a>
          {a.status === 'planning' && <button type="button" className="btn primary" disabled={cmd.busy} onClick={() => cmd.run(() => api.startAuction({ auctionId: a.id, by }))}>Start the auction</button>}
          {a.status === 'live' && !open && <button type="button" className="btn" disabled={cmd.busy} onClick={() => cmd.run(() => api.endAuction({ auctionId: a.id, by }))}>End the auction</button>}
        </div>
      </header>
      <ErrorNote message={cmd.error} />

      <div className="split">
        <section className="wide stack" style={{ gap: 16 }} aria-label="On the block">
          {open ? (
            <OnTheBlock view={view} now={now} auction={a} sale={open} />
          ) : (
            <div className="card stack block-card" style={{ gap: 16 }}>
              {last && <div className={`notice ${last.status === 'sold' ? 'good' : 'warn'}`}>{lotOf(view, last.lotId).terms.title}: {outcomeText(view, last, null)}</div>}
              {a.status === 'planning' && <p className="muted" style={{ margin: 0 }}>{a.scheduledStart !== null ? `Planned for ${formatWhen(a.scheduledStart)}. ` : ''}Start the auction to open the first lot.</p>}
              {a.status === 'live' && next && (
                <>
                  <span className="eyebrow">Ready</span>
                  <span className="row" style={{ gap: 14 }}>
                    <LotThumb imageIds={lotOf(view, next.lotId).terms.imageIds} alt="" size={72} />
                    <span className="h2">{lotOf(view, next.lotId).terms.title}</span>
                  </span>
                  <SaleSummary view={view} sale={next} />
                  <button type="button" className="btn primary big" disabled={cmd.busy} onClick={() => cmd.run(() => api.openNextSale({ auctionId: a.id, by }))}>Open this lot</button>
                </>
              )}
              {a.status === 'live' && !next && <p style={{ margin: 0 }}>Every lot has been offered. End the auction when you’re ready.</p>}
              {a.status === 'ended' && <p style={{ margin: 0 }}>The auction has ended. <a href={auctionHref(a.id, 'settlement')}>See settlement</a>.</p>}
            </div>
          )}
        </section>

        <aside className="narrow stack" style={{ gap: 16 }} aria-label="Next and running order">
          {open && next && (
            <div className="card stack" style={{ gap: 8 }}>
              <span className="eyebrow">Next up</span>
              <span className="row" style={{ gap: 10 }}>
                <LotThumb imageIds={lotOf(view, next.lotId).terms.imageIds} alt="" size={44} />
                <b>{lotOf(view, next.lotId).terms.title}</b>
              </span>
              <SaleSummary view={view} sale={next} />
            </div>
          )}
          <div className="card stack" style={{ gap: 6 }}>
            <span className="eyebrow">Running order</span>
            <ol className="sheet-list">
              {salesInOrder(view, a).map((s) => {
                const lot = lotOf(view, s.lotId);
                const tone = s.status === 'open' ? 'live' : s.status === 'sold' ? 'good' : s.status === 'passed' ? 'warn' : 'plain';
                const label = { scheduled: 'To come', open: 'Now', sold: `${leadingBid(s)?.amount ?? 0} cr`, passed: 'Passed', withdrawn: 'Withdrawn' }[s.status];
                return (
                  <li key={s.id} className={s.status === 'open' ? 'now' : undefined}>
                    <span className="sheet-title">{lot.terms.title}{s.unitsInLot > 1 ? ` (${s.unitNumber}/${s.unitsInLot})` : ''}</span>
                    <Pill tone={tone}>{label}</Pill>
                  </li>
                );
              })}
            </ol>
          </div>
          <details className="card">
            <summary>Demo: rival bidders</summary>
            <div className="stack" style={{ gap: 10, marginTop: 12 }}>
              <label className="check"><input type="checkbox" checked={rivals.enabled} onChange={(e) => setRivals({ ...rivals, enabled: e.target.checked })} /> Paddles bid by themselves</label>
              <div className="grid2">
                <label className="field"><span className="label">Seed</span><input type="number" value={rivals.seed} onChange={(e) => setRivals({ ...rivals, seed: Number.parseInt(e.target.value || '0', 10) })} /></label>
                <label className="field"><span className="label">Stop at</span><input type="number" value={rivals.ceiling} onChange={(e) => setRivals({ ...rivals, ceiling: Number.parseInt(e.target.value || '0', 10) })} /></label>
              </div>
              <span className="hint">Same seed, same bids. Runs only in this tab.</span>
              {rivalError && <div className="notice bad" role="alert">Rival bid refused: {rivalError}</div>}
            </div>
          </details>
        </aside>
      </div>
    </div>
  );
}

function SaleSummary({ view, sale }: { readonly view: AuctionView; readonly sale: Sale }) {
  const s = effectiveSettings(view, sale);
  const lot = lotOf(view, sale.lotId);
  return (
    <span className="muted" style={{ fontSize: 14 }}>
      {sale.unitsInLot > 1 && `${sale.unitNumber} of ${sale.unitsInLot} · `}
      {accountOf(view, lot.donorId).displayName} · {s.mode === 'timed' ? `timed, ${durationLabel(s.durationMs)}` : 'auctioneer'} · opens at {credits(s.openingBid)}
      {s.reserve !== null ? ` · reserve ${credits(s.reserve)}` : ' · no reserve'}
    </span>
  );
}

function OnTheBlock({ view, now, auction, sale }: { readonly view: AuctionView; readonly now: Timestamp; readonly auction: Auction; readonly sale: Sale }) {
  const api = useAuctionApi();
  const cmd = useCommand();
  const lot = lotOf(view, sale.lotId);
  const s = effectiveSettings(view, sale);
  const lead = leadingBid(sale);
  const met = isReserveMet(sale);
  const clock = saleClock(sale, now);
  const words = auctioneerWords(sale);
  const by = auction.organiserId;

  return (
    <div className="card stack block-card" style={{ gap: 18 }}>
      <div className="spread" style={{ alignItems: 'flex-start' }}>
        <div className="row" style={{ gap: 14, alignItems: 'flex-start' }}>
          <LotThumb imageIds={lot.terms.imageIds} alt="" size={88} />
          <div className="stack" style={{ gap: 4 }}>
            <span className="eyebrow">On the block{sale.unitsInLot > 1 ? ` · ${sale.unitNumber} of ${sale.unitsInLot}` : ''}</span>
            <span className="h2">{lot.terms.title}</span>
            <span className="muted" style={{ fontSize: 14 }}>From {accountOf(view, lot.donorId).displayName}</span>
          </div>
        </div>
        {clock ? (
          <div className="stack" style={{ alignItems: 'flex-end', gap: 2 }}>
            <span className="clock" style={{ fontSize: 44, color: clock.urgent ? 'var(--accent)' : 'var(--ink)' }}>{formatClock(clock.remainingMs)}</span>
            <span className="muted" style={{ fontSize: 13 }}>{clock.urgent ? 'Late bids add time' : 'Closes by itself'}</span>
          </div>
        ) : (
          <span className="call-chip" aria-live="polite">{words ?? 'Taking bids'}</span>
        )}
      </div>
      {clock && <div className={`track${clock.urgent ? ' urgent' : ''}`} aria-hidden="true"><div style={{ width: `${clock.fraction * 100}%` }} /></div>}

      <div className="spread" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div className="stack" style={{ gap: 4 }}>
          <span className="muted" style={{ fontSize: 13 }}>{lead ? 'Current bid' : 'Opening bid'}</span>
          <span className="bignum" key={sale.bids.length}>{lead?.amount ?? s.openingBid}<span className="unit">credits</span></span>
          <span style={{ fontWeight: 600 }}>{lead ? fullName(accountOf(view, lead.bidderId)) : 'No bids yet'}</span>
        </div>
        <div className="stack" style={{ alignItems: 'flex-end', gap: 4 }}>
          {s.reserve !== null ? (
            <Pill tone={met ? 'good' : 'warn'}>Reserve {credits(s.reserve)} · {met ? 'met' : 'not met'}</Pill>
          ) : (
            <Pill tone="plain">No reserve</Pill>
          )}
        </div>
      </div>

      {s.mode === 'manual' && (
        <div className="hammer-row">
          <button type="button" className="btn" disabled={cmd.busy || sale.bids.length === 0 || sale.calls !== 0} onClick={() => cmd.run(() => api.callSale({ saleId: sale.id, by }))}>Going once</button>
          <button type="button" className="btn" disabled={cmd.busy || sale.calls !== 1} onClick={() => cmd.run(() => api.callSale({ saleId: sale.id, by }))}>Going twice</button>
          <button type="button" className={`btn ${met ? 'primary' : ''}`} disabled={cmd.busy} onClick={() => cmd.run(() => api.hammerSale({ saleId: sale.id, by }))}>
            {met ? `Sold — ${credits(lead?.amount ?? 0)}` : lead ? 'Pass (reserve not met)' : 'Pass (no bids)'}
          </button>
        </div>
      )}
      {s.mode === 'manual' && <span className="hint">A new bid resets the calls.</span>}
      <ErrorNote message={cmd.error} />

      <div className="history" aria-label="Bids">
        {[...sale.bids].reverse().slice(0, 6).map((b) => (
          <div key={b.id}>
            <span>{fullName(accountOf(view, b.bidderId))}</span>
            <span className="muted num">{credits(b.amount)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
