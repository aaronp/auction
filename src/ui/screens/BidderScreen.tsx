import { useState } from 'react';
import type { Auction, Sale, Timestamp } from '../../api/schemas';
import { ChooseIdentity, ErrorNote, Pill } from '../components/common';
import { Countdown } from '../components/Countdown';
import { Alert, Check } from '../components/icons';
import { LotHero } from '../components/LotHero';
import { LotGallery, LotThumb } from '../components/LotImages';
import { CheckInSheet, PlaceCard } from '../components/places';
import { credits, formatDay, formatWhen } from '../format';
import { useAuctionApi, useCommand, useIdentity } from '../hooks';
import { personHref } from '../routes';
import type { CountdownStyle, Effect, Theme } from '../theme';
import {
  accountOf,
  acceptedLotsInOrder,
  auctioneerWords,
  currentSale,
  effectiveSettings,
  isReserveMet,
  lastClosedSale,
  leadingBid,
  lotOf,
  lotProgress,
  nextBidFloor,
  nextSale,
  outcomeText,
  personInAuction,
  publicName,
  saleClock,
  spendable,
  type AuctionView,
} from '../view';

interface Props {
  readonly view: AuctionView;
  readonly now: Timestamp;
  readonly auction: Auction;
  readonly theme: Theme;
  readonly effect: Effect;
  readonly countdown: CountdownStyle;
}

export function BidderScreen(props: Props) {
  const { view, auction: a } = props;
  const { accountId, setAccountId } = useIdentity();
  const [tab, setTab] = useState<'live' | 'lots' | 'mine'>('live');
  const me = accountId ? view.accounts.find((x) => x.id === accountId) ?? null : null;

  if (!me || me.role !== 'villager') {
    return (
      <div className="page center">
        <ChooseIdentity view={view} role="villager" title={`Bid at ${a.title}`} lead="Get a paddle number for tonight. Nothing leaves your account unless you win." />
      </div>
    );
  }
  const pending = view.checkIns.find((c) => c.holderId === me.id && c.status === 'pending') ?? null;

  return (
    <div className="main-phone">
      <div className="phone">
        <div className="phone-head">
          <div className="stack" style={{ gap: 2 }}>
            <span className="eyebrow">{a.title}</span>
            <span style={{ fontWeight: 600 }}>
              {me.displayName} · Paddle {me.paddle} <button type="button" className="linklike" onClick={() => setAccountId(null)}>switch</button>
            </span>
          </div>
          {{ planning: <Pill tone="accent">Soon</Pill>, live: <Pill tone="live">Live</Pill>, ended: <Pill tone="plain">Ended</Pill> }[a.status]}
        </div>
        <div className="phone-body">
          {tab === 'live' && <LiveTab {...props} meId={me.id} onMine={() => setTab('mine')} />}
          {tab === 'lots' && <LotsTab view={view} auction={a} />}
          {tab === 'mine' && <MineTab view={view} auction={a} meId={me.id} />}
        </div>
        <nav className="tabs-bottom three" aria-label="Sections">
          <button type="button" aria-pressed={tab === 'live'} onClick={() => setTab('live')}>Live</button>
          <button type="button" aria-pressed={tab === 'lots'} onClick={() => setTab('lots')}>All lots</button>
          <button type="button" aria-pressed={tab === 'mine'} onClick={() => setTab('mine')}>Mine</button>
        </nav>
        {pending && <CheckInSheet view={view} request={pending} />}
      </div>
    </div>
  );
}

function LiveTab({ view, now, auction: a, theme, effect, countdown, meId, onMine }: Props & { readonly meId: string; readonly onMine: () => void }) {
  const open = currentSale(view, a);
  if (open) return <SalePanel key={open.id} sale={open} view={view} now={now} auction={a} theme={theme} effect={effect} countdown={countdown} meId={meId} />;

  const last = lastClosedSale(view, a);
  const next = nextSale(view, a);
  const iWon = last?.status === 'sold' && leadingBid(last)?.bidderId === meId;
  return (
    <div className="stack pad" style={{ gap: 16, paddingTop: 12 }}>
      {a.status === 'planning' && (
        <div className="card stack" style={{ gap: 6 }}>
          <span className="h2">{a.scheduledStart !== null ? `Starts ${formatWhen(a.scheduledStart)}` : 'Starting soon'}</span>
          <span className="muted">Keep this open. It updates by itself when bidding starts.</span>
        </div>
      )}
      {a.status === 'live' && last && (
        <div className={`notice ${iWon ? 'good' : ''}`} role="status">
          {iWon ? <Check /> : <Alert />}
          <span>{lotOf(view, last.lotId).terms.title}: {outcomeText(view, last, meId)}</span>
        </div>
      )}
      {iWon && <button type="button" className="btn primary big" onClick={onMine}>See what you won</button>}
      {a.status === 'live' && next && (
        <div className="card stack" style={{ gap: 6 }}>
          <span className="eyebrow">Next up</span>
          <span className="row" style={{ gap: 12 }}>
            <LotThumb imageIds={lotOf(view, next.lotId).terms.imageIds} alt="" size={56} />
            <span className="h3">{lotOf(view, next.lotId).terms.title}</span>
          </span>
          <span className="muted">Opens at {credits(effectiveSettings(view, next).openingBid)}</span>
        </div>
      )}
      {a.status === 'live' && !next && <p className="muted">That was the last lot.</p>}
      {a.status === 'ended' && <div className="card"><span className="h3">The auction has ended.</span> <button type="button" className="linklike" onClick={onMine}>See yours</button></div>}
    </div>
  );
}

function SalePanel({ sale, view, now, auction, theme, effect, countdown, meId }: Omit<Props, 'auction'> & { readonly auction: Auction; readonly sale: Sale; readonly meId: string }) {
  const api = useAuctionApi();
  const cmd = useCommand();
  const [extra, setExtra] = useState<0 | 1 | 4>(0);
  const lot = lotOf(view, sale.lotId);
  const me = accountOf(view, meId);
  const s = effectiveSettings(view, sale);
  const lead = leadingBid(sale);
  const clock = saleClock(sale, now);
  const closingLocally = clock?.closed ?? false;
  const youLead = lead?.bidderId === meId;
  const floor = nextBidFloor(sale);
  const amount = floor + extra;
  const canAfford = amount <= spendable(me);
  const words = auctioneerWords(sale);
  const who = (id: string) => (id === meId ? 'You' : publicName(accountOf(view, id)));
  const eyebrow = `Lot ${auction.lotOrder.indexOf(lot.id) + 1}${sale.unitsInLot > 1 ? ` · ${sale.unitNumber} of ${sale.unitsInLot}` : ''}`;
  const subtitle = lot.terms.useOn ? formatDay(lot.terms.useOn) : lot.terms.description;

  return (
    <>
      {lot.terms.imageIds.length > 0 ? (
        <LotGallery key={lot.id} imageIds={lot.terms.imageIds} eyebrow={eyebrow} title={lot.terms.title} subtitle={subtitle} />
      ) : (
        <LotHero theme={theme} effect={effect} eyebrow={eyebrow} title={lot.terms.title} subtitle={subtitle} pulseKey={sale.bids.length} />
      )}
      <div className="stack" style={{ flex: 1, padding: '18px 20px', gap: 14 }}>
        <div className="spread" style={{ alignItems: 'flex-end' }}>
          <div className="stack" style={{ gap: 4 }}>
            <span className="muted" style={{ fontSize: 13 }}>{lead ? 'Current bid' : 'Opening bid'}</span>
            <span key={sale.bids.length} className="bignum pop">{lead?.amount ?? s.openingBid}<span className="unit">credits</span></span>
          </div>
          {clock ? (
            <Countdown clock={clock} softCloseMs={sale.softCloseMs} style={countdown} size="phone" accent="var(--accent)" baseColor="var(--ink)" />
          ) : (
            <span className="call-chip small" aria-live="polite">{words ?? 'Taking bids'}</span>
          )}
        </div>
        {clock && (countdown === 'bar' || countdown === 'numerals') && (
          <div className={`track${clock.urgent ? ' urgent' : ''}`} aria-hidden="true"><div style={{ width: `${clock.fraction * 100}%` }} /></div>
        )}
        <div className={`notice ${youLead ? 'good' : ''}`} role="status">
          {youLead ? <Check /> : <Alert />}
          <span>{lead ? (youLead ? 'You are the highest bidder' : `${who(lead.bidderId)} is the highest bidder`) : 'No bids yet'}</span>
        </div>
        {s.reserve !== null && lead && <span className={`reserve-line ${isReserveMet(sale) ? 'met' : ''}`}>{isReserveMet(sale) ? 'Reserve met — it will sell' : 'Reserve not met yet — it won’t sell below the reserve'}</span>}

        {!closingLocally && (
          <div className="stack">
            <div className="chips" role="group" aria-label="Choose your bid">
              {([0, 1, 4] as const).map((x) => (
                <button key={x} type="button" aria-pressed={extra === x} onClick={() => setExtra(x)}>{floor + x}</button>
              ))}
            </div>
            <ErrorNote message={cmd.error} />
            <button
              type="button"
              className="btn primary big"
              disabled={cmd.busy || youLead || !canAfford}
              onClick={async () => {
                const r = await cmd.run(() => api.placeBid({ saleId: sale.id, bidderId: meId, amount }));
                if (r) setExtra(0);
              }}
            >
              {youLead ? 'You’re winning' : `Bid ${credits(amount)}`}
            </button>
            <span className="muted" style={{ fontSize: 13, textAlign: 'center' }}>
              {canAfford ? `You have ${credits(spendable(me))} to spend. Nothing leaves your account unless you win.` : `That’s more than your ${credits(spendable(me))}.`}
            </span>
          </div>
        )}
        <div className="history" aria-label="Recent bids">
          {[...sale.bids].reverse().slice(0, 3).map((b) => (
            <div key={b.id}>
              <span style={{ fontWeight: b.bidderId === meId ? 700 : 500 }}>{who(b.bidderId)}</span>
              <span className="muted num">{credits(b.amount)}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function LotsTab({ view, auction }: { readonly view: AuctionView; readonly auction: Auction }) {
  const lots = acceptedLotsInOrder(view, auction);
  return (
    <ol className="catalogue">
      {lots.map((l, i) => {
        const p = lotProgress(view, l);
        return (
          <li key={l.id}>
            <span className="order-num">{i + 1}</span>
            <LotThumb imageIds={l.terms.imageIds} alt="" size={64} />
            <div className="stack" style={{ gap: 4, flex: 1, minWidth: 0 }}>
              <b>{l.terms.title}</b>
              {l.terms.description && <span className="muted" style={{ fontSize: 13 }}>{l.terms.description}</span>}
              <span className="muted" style={{ fontSize: 13 }}>
                {l.saleIds.length > 1 ? `${l.saleIds.length} available · ` : ''}opens at {credits(l.settings?.openingBid ?? l.terms.suggestedOpeningBid)}
              </span>
              <span><Pill tone={p.tone}>{p.label}</Pill></span>
            </div>
          </li>
        );
      })}
      {lots.length === 0 && <li className="muted">The lots will appear here.</li>}
    </ol>
  );
}

function MineTab({ view, auction, meId }: { readonly view: AuctionView; readonly auction: Auction; readonly meId: string }) {
  const p = personInAuction(view, auction, meId);
  return (
    <div className="stack pad" style={{ gap: 18, paddingTop: 12, paddingBottom: 20 }}>
      <div className="tiles small">
        <div className="tile"><span>Spendable</span><b>{spendable(p.account)}</b></div>
        <div className="tile"><span>Paid</span><b>{p.paid}</b></div>
        <div className="tile"><span>Held</span><b>{p.held}</b></div>
      </div>
      {p.won.length === 0 && <p className="muted" style={{ margin: 0 }}>Things you win appear here.</p>}
      {p.won.map((d) => <PlaceCard key={d.trade.id} detail={d} view={view} holderId={meId} />)}
      <a className="btn ghost" href={personHref(auction.id, meId)}>Full statement →</a>
    </div>
  );
}
