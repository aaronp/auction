/** Winner pass + progress, holder check-in approval, and the donor's check-in panel. */
import type { TradeDetail } from '../../api/AuctionApi';
import type { CheckIn } from '../../api/schemas';
import { credits, formatDay, units } from '../format';
import { useAuctionApi, useCommand } from '../hooks';
import { accountOf, fullName, hasRedeemed, instrumentOf, placeProgress, saleOf, type AuctionView } from '../view';
import { ErrorNote } from './common';
import { Check } from './icons';

export function PlaceCard({ detail, view, holderId }: { readonly detail: TradeDetail; readonly view: AuctionView; readonly holderId: string }) {
  const ins = instrumentOf(view, detail.trade.instrumentId);
  const sale = saleOf(view, detail.trade.saleId);
  const used = hasRedeemed(view, holderId, ins.id);
  const steps = placeProgress(detail, used);
  const badge = detail.trade.status === 'failed' ? 'Needs attention' : used ? 'Used' : detail.trade.status === 'settled' ? 'Ready to use' : 'Confirming';

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="pass">
        <div className="spread" style={{ alignItems: 'flex-start' }}>
          <div className="stack" style={{ gap: 4 }}>
            {sale.unitsInLot > 1 && <span className="pass-eyebrow">{sale.unitNumber} of {sale.unitsInLot}</span>}
            <span className="pass-title">{ins.terms.title}</span>
          </div>
          <span className="pass-badge">{badge}</span>
        </div>
        <div className="meta">
          <div><span>When</span>{ins.terms.useOn ? formatDay(ins.terms.useOn) : 'See terms'}</div>
          <div><span>Paid</span>{credits(detail.trade.price)}</div>
          <div><span>Pass on until</span>{ins.terms.transferCutoff ? formatDay(ins.terms.transferCutoff) : 'Not transferable'}</div>
        </div>
      </div>
      <ol className="timeline" aria-label="What happens next">
        {steps.map((s, i) => (
          <li key={s.key} className={s.state}>
            <div className="rail">
              <span className="dot">
                {s.state === 'done' && <Check size={14} />}
                {s.state === 'active' && <span className="spinner" />}
                {s.state === 'failed' && <span aria-hidden="true">!</span>}
              </span>
              {i < steps.length - 1 && <span className="line" />}
            </div>
            <div className="txt">
              <b>{s.title}</b>
              <span>{s.body}</span>
            </div>
          </li>
        ))}
      </ol>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>{ins.terms.redemptionTerms}</p>
      <div className="spread muted" style={{ fontSize: 12 }}>
        <span>Receipt</span>
        <span className="num">{detail.receipt?.reference ?? 'Issued when complete'}</span>
      </div>
    </div>
  );
}

/** Bottom sheet asking a holder to approve a pending check-in. */
export function CheckInSheet({ view, request }: { readonly view: AuctionView; readonly request: CheckIn }) {
  const api = useAuctionApi();
  const cmd = useCommand();
  const ins = instrumentOf(view, request.instrumentId);
  return (
    <div className="sheet-backdrop">
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="chk-title">
        <span className="grip" />
        <div className="stack" style={{ gap: 6 }}>
          <h2 id="chk-title" className="h2" style={{ fontSize: 24 }}>Let {accountOf(view, request.requestedBy).displayName} check you in?</h2>
          <span className="muted" style={{ fontSize: 15, lineHeight: 1.45 }}>This uses one “{ins.terms.title}”. It can’t be used again.</span>
        </div>
        <ErrorNote message={cmd.error} />
        <button type="button" className="btn primary big" disabled={cmd.busy} onClick={() => cmd.run(() => api.respondCheckIn({ checkInId: request.id, holderId: request.holderId, approve: true }))}>
          Yes, check me in
        </button>
        <button type="button" className="btn" disabled={cmd.busy} onClick={() => cmd.run(() => api.respondCheckIn({ checkInId: request.id, holderId: request.holderId, approve: false }))}>
          Not now
        </button>
      </div>
    </div>
  );
}

/** For the donor: who holds their item, who has used it, and a Check in button per holder. */
export function CheckInPanel({ instrumentId, view, donorId }: { readonly instrumentId: string; readonly view: AuctionView; readonly donorId: string }) {
  const api = useAuctionApi();
  const cmd = useCommand();
  const ins = instrumentOf(view, instrumentId);
  const sellerIds = new Set(view.sales.filter((s) => s.instrumentId === instrumentId).map((s) => s.sellerId));
  const checkIns = view.checkIns.filter((c) => c.instrumentId === instrumentId);
  const holderIds = [
    ...new Set([
      ...view.holdings.filter((h) => h.instrumentId === instrumentId && h.quantity > 0 && !sellerIds.has(h.accountId)).map((h) => h.accountId),
      ...checkIns.filter((c) => c.status === 'approved').map((c) => c.holderId),
    ]),
  ];
  const unsold = view.holdings.filter((h) => h.instrumentId === instrumentId && sellerIds.has(h.accountId)).reduce((n, h) => n + h.quantity, 0);

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row" style={{ alignItems: 'baseline', gap: 10 }}>
        <span className="bignum" style={{ fontSize: 40 }}>{ins.redeemed}</span>
        <span className="muted">of {units(ins.issued)} used</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${ins.issued}, minmax(0, 1fr))`, gap: 6 }} aria-hidden="true">
        {Array.from({ length: ins.issued }, (_, i) => (
          <span key={i} style={{ height: 8, borderRadius: 6, background: i < ins.redeemed ? 'var(--good)' : 'var(--line)' }} />
        ))}
      </div>
      <ErrorNote message={cmd.error} />
      <ul className="plain-list">
        {holderIds.map((id) => {
          const pending = checkIns.some((c) => c.holderId === id && c.status === 'pending');
          const usedOne = checkIns.some((c) => c.holderId === id && c.status === 'approved');
          const holdsMore = (view.holdings.find((h) => h.accountId === id && h.instrumentId === instrumentId)?.quantity ?? 0) > 0;
          return (
            <li key={id} className="spread">
              <div className="stack" style={{ gap: 2 }}>
                <b>{fullName(accountOf(view, id))}</b>
                <span className="muted" style={{ fontSize: 13 }}>{pending ? 'Waiting for them to approve' : holdsMore ? (usedOne ? 'Used one · has more' : 'Has it · not used yet') : 'Used'}</span>
              </div>
              {pending ? (
                <span className="pill"><span className="spinner" style={{ color: 'var(--accent)' }} />Asking…</span>
              ) : holdsMore ? (
                <button type="button" className="btn primary small" disabled={cmd.busy} onClick={() => cmd.run(() => api.requestCheckIn({ instrumentId, requestedBy: donorId, holderId: id }))}>Check in</button>
              ) : (
                <span className="pill good"><Check size={14} />Used</span>
              )}
            </li>
          );
        })}
        {holderIds.length === 0 && <li className="muted">Nobody holds one yet.</li>}
        {unsold > 0 && <li className="muted">{units(unsold)} not sold</li>}
      </ul>
      <span className="muted" style={{ fontSize: 13 }}>Each person approves on their own phone. Each can only be used once.</span>
    </div>
  );
}
