import { useCallback, useState } from 'react';
import type { Auction, Lot, LotTerms } from '../../api/schemas';
import { ChooseIdentity, ErrorNote, Field, Pill } from '../components/common';
import { Check, Clock } from '../components/icons';
import { ImagePicker, LotThumb } from '../components/LotImages';
import { credits, formatDay, formatWhen, units } from '../format';
import { useAuctionApi, useCommand, useIdentity } from '../hooks';
import { auctionHref, personHref } from '../routes';
import { accountOf, lotProgress, type AuctionView } from '../view';

/** #list — choose which auction to list into. */
export function PickAuctionScreen({ view }: { readonly view: AuctionView }) {
  const open = view.auctions.filter((a) => a.listingsOpen && a.status !== 'ended');
  return (
    <div className="page narrow-page stack" style={{ gap: 18 }}>
      <span className="eyebrow">List an item</span>
      <h1 className="h1">Which auction is it for?</h1>
      {open.length === 0 && <div className="card muted">No auction is taking items right now. Ask the organiser, or <a href="#create">run your own</a>.</div>}
      {open.map((a) => (
        <a key={a.id} className="card choice-row" href={auctionHref(a.id, 'list')}>
          <div className="stack" style={{ gap: 4 }}>
            <b className="h3">{a.title}</b>
            <span className="muted" style={{ fontSize: 14 }}>
              {accountOf(view, a.organiserId).displayName}{a.scheduledStart !== null && ` · ${formatWhen(a.scheduledStart)}`}
            </span>
            {a.description && <span className="muted" style={{ fontSize: 14 }}>{a.description}</span>}
          </div>
          <span aria-hidden="true" className="choice-go">→</span>
        </a>
      ))}
    </div>
  );
}

const BLANK_TERMS: LotTerms = { title: '', description: '', capacity: 1, useOn: null, transferCutoff: null, redemptionTerms: '', suggestedOpeningBid: 10, imageIds: [] };

/** #auc-N-list — a donor lists an item and follows what happens to it. */
export function ListItemScreen({ view, auction: a }: { readonly view: AuctionView; readonly auction: Auction }) {
  const { accountId, setAccountId } = useIdentity();
  const me = accountId ? view.accounts.find((x) => x.id === accountId) ?? null : null;
  const [composing, setComposing] = useState<boolean | null>(null);

  if (!me || me.role !== 'donor') {
    return (
      <div className="page center">
        <ChooseIdentity view={view} role="donor" title={`List an item in ${a.title}`} lead="Tell us who’s offering it. You’ll be the one who checks the winner in when it’s used." />
      </div>
    );
  }
  const mine = view.lots.filter((l) => l.auctionId === a.id && l.donorId === me.id).sort((x, y) => y.submittedAt - x.submittedAt);
  const canList = a.listingsOpen && a.status !== 'ended';
  const showForm = canList && (composing ?? mine.length === 0);

  return (
    <div className="page narrow-page stack" style={{ gap: 22 }}>
      <div className="stack" style={{ gap: 4 }}>
        <span className="eyebrow">{a.title} · {me.displayName} <button type="button" className="linklike" onClick={() => setAccountId(null)}>not you?</button></span>
        <h1 className="h1">{showForm ? 'What are you offering?' : 'Your items'}</h1>
      </div>
      {showForm ? (
        <LotForm auction={a} donorId={me.id} onDone={() => setComposing(false)} onCancel={mine.length > 0 ? () => setComposing(false) : null} />
      ) : (
        <>
          {canList ? (
            <button type="button" className="btn" onClick={() => setComposing(true)}>List another item</button>
          ) : (
            <div className="notice">This auction isn’t taking new items.</div>
          )}
          {mine.map((lot) => <MyLot key={lot.id} view={view} lot={lot} auction={a} />)}
          <a className="btn ghost" href={personHref(a.id, me.id)}>Sales, money and check-in →</a>
        </>
      )}
    </div>
  );
}

function LotForm({ auction, donorId, onDone, onCancel }: { readonly auction: Auction; readonly donorId: string; readonly onDone: () => void; readonly onCancel: (() => void) | null }) {
  const api = useAuctionApi();
  const cmd = useCommand();
  const [t, setT] = useState<LotTerms>(BLANK_TERMS);
  const set = <K extends keyof LotTerms>(k: K, v: LotTerms[K]) => setT((x) => ({ ...x, [k]: v }));
  const setImages = useCallback((update: (prev: readonly string[]) => readonly string[]) => setT((x) => ({ ...x, imageIds: [...update(x.imageIds)] })), []);

  return (
    <form
      className="stack"
      style={{ gap: 14 }}
      onSubmit={async (e) => {
        e.preventDefault();
        const lot = await cmd.run(() => api.submitLot({ auctionId: auction.id, donorId, terms: t }));
        if (lot) {
          setT(BLANK_TERMS);
          onDone();
        }
      }}
    >
      <Field id="l-title" label="What is it?"><input id="l-title" value={t.title} onChange={(e) => set('title', e.target.value)} placeholder="Bread workshop at the village bakery" required minLength={3} /></Field>
      <Field id="l-desc" label="Tell bidders about it"><textarea id="l-desc" rows={3} value={t.description} onChange={(e) => set('description', e.target.value)} /></Field>
      <ImagePicker value={t.imageIds} onChange={setImages} uploaderId={donorId} />
      <div className="grid2">
        <div className="field">
          <span className="label" id="cap-label">How many?</span>
          <div className="stepper" role="group" aria-labelledby="cap-label">
            <button type="button" aria-label="One fewer" onClick={() => set('capacity', Math.max(1, t.capacity - 1))}>−</button>
            <b aria-live="polite">{t.capacity}</b>
            <button type="button" aria-label="One more" onClick={() => set('capacity', Math.min(20, t.capacity + 1))}>+</button>
          </div>
          <span className="hint">e.g. two places. Each is sold separately.</span>
        </div>
        <Field id="l-open" label="Suggested opening bid" hint="In credits. The organiser decides.">
          <input id="l-open" type="number" inputMode="numeric" min={1} value={t.suggestedOpeningBid} onChange={(e) => set('suggestedOpeningBid', Number.parseInt(e.target.value || '0', 10))} required />
        </Field>
      </div>
      <div className="grid2">
        <Field id="l-use" label="Day it’s used (if any)"><input id="l-use" type="date" value={t.useOn ?? ''} onChange={(e) => set('useOn', e.target.value || null)} /></Field>
        <Field id="l-cut" label="Last day to pass it on" hint="Leave empty if it can’t be passed on."><input id="l-cut" type="date" value={t.transferCutoff ?? ''} onChange={(e) => set('transferCutoff', e.target.value || null)} /></Field>
      </div>
      <Field id="l-terms" label="How the winner uses it"><textarea id="l-terms" rows={2} value={t.redemptionTerms} onChange={(e) => set('redemptionTerms', e.target.value)} placeholder="Arrive by 9:30; I’ll check you in at the door." required minLength={3} /></Field>
      <ErrorNote message={cmd.error} />
      <button type="submit" className="btn primary big" disabled={cmd.busy}>Send to the organiser</button>
      {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>}
    </form>
  );
}

function MyLot({ view, lot, auction }: { readonly view: AuctionView; readonly lot: Lot; readonly auction: Auction }) {
  const position = auction.lotOrder.indexOf(lot.id);
  const progress = lot.status === 'accepted' ? lotProgress(view, lot) : null;
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div className="spread" style={{ alignItems: 'flex-start' }}>
        <span className="row" style={{ gap: 12 }}>
          <LotThumb imageIds={lot.terms.imageIds} alt={lot.terms.title} size={56} />
          <span className="h3">{lot.terms.title}</span>
        </span>
        {progress && <Pill tone={progress.tone}>{progress.label}</Pill>}
      </div>
      <span className="muted" style={{ fontSize: 14 }}>
        {units(lot.terms.capacity)}{lot.terms.useOn && ` · ${formatDay(lot.terms.useOn)}`} · suggested {credits(lot.terms.suggestedOpeningBid)}
      </span>
      {lot.status === 'submitted' && <div className="notice warn"><Clock /><span>Waiting for the organiser to accept it.</span></div>}
      {lot.status === 'returned' && <div className="notice bad"><span>The organiser asked for changes: “{lot.reviewNote}”. List it again with the changes.</span></div>}
      {lot.status === 'accepted' && <div className="notice good"><Check /><span>Accepted — lot {position + 1} in the running order. No more can ever be added.</span></div>}
    </div>
  );
}
