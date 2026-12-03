import { useState } from 'react';
import type { Auction } from '../../api/schemas';
import { Pill } from '../components/common';
import { CheckInPanel, CheckInSheet, PlaceCard } from '../components/places';
import { credits } from '../format';
import { auctionHref, personHref } from '../routes';
import {
  accountOf,
  auctionTotals,
  deskStatus,
  fullName,
  lotOf,
  lotProgress,
  outcomeText,
  participants,
  personInAuction,
  saleOf,
  salesInOrder,
  spendable,
  tradesOfAuction,
  type AuctionView,
  type DeskStatus,
} from '../view';

const TONE: Readonly<Record<DeskStatus, 'warn' | 'good' | 'bad'>> = { held: 'warn', complete: 'good', attention: 'bad' };
type Filter = 'all' | DeskStatus;

/** Whole-auction settlement: totals, every trade with who owes what, every person, every unsold unit. */
export function AuctionSettlementScreen({ view, auction: a }: { readonly view: AuctionView; readonly auction: Auction }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const t = auctionTotals(view, a);
  const trades = tradesOfAuction(view, a.id);
  const visible = trades.filter((d) => filter === 'all' || deskStatus(d).status === filter);
  const sel = trades.find((d) => d.trade.id === selected) ?? trades[0] ?? null;
  const unsold = salesInOrder(view, a).filter((s) => s.status === 'passed' || s.status === 'withdrawn');
  const filters: readonly { readonly id: Filter; readonly label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'held', label: 'In progress' },
    { id: 'complete', label: 'Complete' },
    { id: 'attention', label: 'Needs attention' },
  ];

  return (
    <div className="page wide-page stack" style={{ gap: 24 }}>
      <header className="spread" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div className="stack" style={{ gap: 6 }}>
          <span className="eyebrow">Settlement · organiser view</span>
          <h1 className="h1">{a.title}</h1>
        </div>
        <a className="btn small" href={auctionHref(a.id, 'manage')}>Manage</a>
      </header>

      <div className="tiles">
        <div className="tile"><span>Raised</span><b>{t.raised}</b><span>credits paid and handed over</span></div>
        <div className="tile"><span>On the way</span><b>{t.onTheWay}</b><span>credits being settled</span></div>
        <div className="tile"><span>Sold</span><b>{t.sold}</b><span>{t.passed} passed · {t.withdrawn} withdrawn · {t.remaining} to come</span></div>
        <div className="tile"><span>Needs attention</span><b>{t.attention}</b><span>{t.attention === 0 ? 'nothing stuck' : 'see below'}</span></div>
      </div>

      <section className="stack" style={{ gap: 12 }} aria-labelledby="trades-h">
        <div className="spread" style={{ flexWrap: 'wrap' }}>
          <h2 id="trades-h" className="h2">Sales</h2>
          <div className="seg" role="group" aria-label="Filter sales">
            {filters.map((f) => (
              <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                {f.label} <span style={{ opacity: 0.7 }}>{trades.filter((d) => f.id === 'all' || deskStatus(d).status === f.id).length}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="split">
          <div className="wide table-box">
            <table>
              <thead><tr><th scope="col">Lot</th><th scope="col">Buyer</th><th scope="col">Seller</th><th scope="col" className="r">Price</th><th scope="col">Status</th></tr></thead>
              <tbody>
                {visible.map((d) => {
                  const sale = saleOf(view, d.trade.saleId);
                  const st = deskStatus(d);
                  const isSel = sel?.trade.id === d.trade.id;
                  return (
                    <tr key={d.trade.id} className={isSel ? 'selected' : undefined}>
                      <td>
                        <button type="button" className="rowbtn" aria-pressed={isSel} onClick={() => setSelected(d.trade.id)}>
                          <b>{lotOf(view, sale.lotId).terms.title}</b>
                          {sale.unitsInLot > 1 && <span className="muted" style={{ fontSize: 13 }}>{sale.unitNumber} of {sale.unitsInLot}</span>}
                        </button>
                      </td>
                      <td><a href={personHref(a.id, d.trade.buyerId)}>{fullName(accountOf(view, d.trade.buyerId))}</a></td>
                      <td>{accountOf(view, d.trade.sellerId).displayName}</td>
                      <td className="r num">{credits(d.trade.price)}</td>
                      <td><Pill tone={TONE[st.status]}>{st.label}</Pill></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {visible.length === 0 && <p className="muted" style={{ margin: 0, padding: '20px 16px' }}>Nothing here yet.</p>}
          </div>
          {sel && (
            <aside className="narrow card stack" aria-label="Selected sale" style={{ gap: 12 }}>
              <span className="muted" style={{ fontSize: 13 }}>{lotOf(view, saleOf(view, sel.trade.saleId).lotId).terms.title}</span>
              <span className="h3">{{ executed: 'Winning bid recorded', cleared: 'Setting aside both sides', settled: 'Paid and handed over', failed: 'Could not complete' }[sel.trade.status]}</span>
              <span className="eyebrow">Who owes what</span>
              {sel.obligations.length === 0 ? (
                <span className="muted" style={{ fontSize: 14 }}>{sel.trade.status === 'failed' ? sel.trade.failureReason : 'Worked out in a moment, once both sides are checked.'}</span>
              ) : (
                sel.obligations.map((o) => (
                  <div key={o.id} className="owe">
                    <span>{accountOf(view, o.debtorId).displayName} → {accountOf(view, o.creditorId).displayName}: {o.asset.kind === 'unit' ? `${o.asset.quantity} item` : credits(o.asset.amount)}</span>
                    <b style={{ color: o.status === 'discharged' ? 'var(--good)' : 'var(--warn)' }}>{o.status === 'discharged' ? 'Done' : 'Held'}</b>
                  </div>
                ))
              )}
              <div className="spread muted" style={{ fontSize: 13, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
                <span>Receipt</span><span className="num">{sel.receipt?.reference ?? 'Not yet issued'}</span>
              </div>
            </aside>
          )}
        </div>
      </section>

      <section className="stack" style={{ gap: 12 }} aria-labelledby="people-h">
        <h2 id="people-h" className="h2">People</h2>
        <div className="table-box">
          <table>
            <thead><tr><th scope="col">Name</th><th scope="col" className="r">Won</th><th scope="col" className="r">Paid</th><th scope="col" className="r">Held</th><th scope="col" className="r">Received</th><th scope="col">Items listed</th></tr></thead>
            <tbody>
              {participants(view, a).map((p) => (
                <tr key={p.account.id}>
                  <td><a href={personHref(a.id, p.account.id)}>{fullName(p.account)}</a></td>
                  <td className="r num">{p.won.length}</td>
                  <td className="r num">{p.paid}</td>
                  <td className="r num">{p.held}</td>
                  <td className="r num">{p.received}</td>
                  <td>{p.listed.length === 0 ? '—' : p.listed.map((l) => l.terms.title).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {unsold.length > 0 && (
        <section className="stack" style={{ gap: 10 }} aria-labelledby="unsold-h">
          <h2 id="unsold-h" className="h2">Not sold</h2>
          <ul className="plain-list card">
            {unsold.map((s) => (
              <li key={s.id} className="spread">
                <span>{lotOf(view, s.lotId).terms.title}{s.unitsInLot > 1 ? ` (${s.unitNumber} of ${s.unitsInLot})` : ''}</span>
                <span className="muted">{outcomeText(view, s, null)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** One person's statement for one auction: what they won, what they listed, money, check-in. */
export function PersonSettlementScreen({ view, auction: a, accountId }: { readonly view: AuctionView; readonly auction: Auction; readonly accountId: string }) {
  const account = view.accounts.find((x) => x.id === accountId);
  if (!account) return <div className="page"><div className="card">No one with that link. <a href={auctionHref(a.id, 'settlement')}>Back to settlement</a></div></div>;
  const p = personInAuction(view, a, accountId);
  const pending = view.checkIns.find((c) => c.holderId === accountId && c.status === 'pending') ?? null;

  return (
    <div className="page narrow-page stack" style={{ gap: 22, position: 'relative' }}>
      <div className="stack" style={{ gap: 4 }}>
        <span className="eyebrow">{a.title} · statement</span>
        <h1 className="h1">{fullName(account)}</h1>
      </div>
      <div className="tiles small">
        {account.role === 'villager' && <div className="tile"><span>Spendable now</span><b>{spendable(account)}</b></div>}
        {p.won.length > 0 && <div className="tile"><span>Paid</span><b>{p.paid}</b><span>{p.held > 0 ? `${p.held} held` : 'all settled'}</span></div>}
        {p.sold.length > 0 && <div className="tile"><span>Received</span><b>{p.received}</b><span>from {p.sold.length} {p.sold.length === 1 ? 'sale' : 'sales'}</span></div>}
      </div>

      {p.won.length > 0 && (
        <section className="stack" style={{ gap: 18 }} aria-labelledby="won-h">
          <h2 id="won-h" className="h2">Won</h2>
          {p.won.map((d) => <PlaceCard key={d.trade.id} detail={d} view={view} holderId={accountId} />)}
        </section>
      )}

      {p.listed.length > 0 && (
        <section className="stack" style={{ gap: 14 }} aria-labelledby="listed-h">
          <h2 id="listed-h" className="h2">Listed</h2>
          {p.listed.map((lot) => {
            const progress = lot.status === 'accepted' ? lotProgress(view, lot) : null;
            const sold = lot.saleIds.map((id) => saleOf(view, id)).filter((s) => s.status !== 'scheduled' && s.status !== 'open');
            return (
              <div key={lot.id} className="card stack" style={{ gap: 12 }}>
                <div className="spread" style={{ alignItems: 'flex-start' }}>
                  <span className="h3">{lot.terms.title}</span>
                  {progress ? <Pill tone={progress.tone}>{progress.label}</Pill> : <Pill tone="accent">{lot.status === 'submitted' ? 'Waiting for review' : 'Changes asked'}</Pill>}
                </div>
                {sold.map((s) => <span key={s.id} className="muted" style={{ fontSize: 14 }}>{s.unitsInLot > 1 ? `${s.unitNumber} of ${s.unitsInLot}: ` : ''}{outcomeText(view, s, null)}</span>)}
                {lot.instrumentId && sold.some((s) => s.status === 'sold') && (
                  <>
                    <span className="eyebrow">Check-in</span>
                    <CheckInPanel instrumentId={lot.instrumentId} view={view} donorId={accountId} />
                  </>
                )}
              </div>
            );
          })}
        </section>
      )}

      {p.won.length === 0 && p.listed.length === 0 && p.sold.length === 0 && <div className="card muted">Nothing to settle in this auction yet.</div>}
      <a className="btn ghost" href={auctionHref(a.id, 'settlement')}>Whole auction →</a>
      {pending && <CheckInSheet view={view} request={pending} />}
    </div>
  );
}
