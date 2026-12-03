import { useState } from 'react';
import type { Auction, Lot, LotSettings } from '../../api/schemas';
import { LotImage, LotThumb } from '../components/LotImages';
import { DURATIONS, ErrorNote, Field, Pill, ShareLink, durationLabel, fromLocalInput, toLocalInput } from '../components/common';
import { credits, formatDay, formatWhen, units } from '../format';
import { useAuctionApi, useCommand } from '../hooks';
import { auctionHref, personHref } from '../routes';
import { accountOf, acceptedLotsInOrder, lotProgress, lotStarted, lotsAwaitingReview, type AuctionView } from '../view';
import { AuctionRulesFields } from './CreateAuctionScreen';

/** Organiser's home for one auction. Acts as the auction's organiser (no sign-in in the prototype). */
export function ManageScreen({ view, auction: a }: { readonly view: AuctionView; readonly auction: Auction }) {
  const api = useAuctionApi();
  const cmd = useCommand();
  const organiser = accountOf(view, a.organiserId);
  const review = lotsAwaitingReview(view, a);

  return (
    <div className="page stack" style={{ gap: 28 }}>
      <header className="spread" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div className="stack" style={{ gap: 6 }}>
          <span className="eyebrow">Managing as {organiser.displayName}</span>
          <h1 className="h1">{a.title}</h1>
          <span className="row muted" style={{ flexWrap: 'wrap', gap: 10 }}>
            {{ planning: <Pill tone="accent">Planning</Pill>, live: <Pill tone="live">Live now</Pill>, ended: <Pill tone="plain">Ended</Pill> }[a.status]}
            {a.scheduledStart !== null && <span>Planned for {formatWhen(a.scheduledStart)}</span>}
            <span>{a.listingsOpen ? 'Taking items' : 'Not taking items'}</span>
          </span>
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {a.status === 'planning' && (
            <button type="button" className="btn primary" disabled={cmd.busy} onClick={() => cmd.run(() => api.startAuction({ auctionId: a.id, by: a.organiserId }))}>
              Start the auction
            </button>
          )}
          {a.status !== 'planning' && <a className="btn primary" href={auctionHref(a.id, 'auctioneer')}>Auctioneer view</a>}
          <a className="btn" href={auctionHref(a.id, 'settlement')}>Settlement</a>
        </div>
      </header>
      <ErrorNote message={cmd.error} />

      <section className="card stack" aria-labelledby="links-h" style={{ gap: 12 }}>
        <h2 id="links-h" className="h2">Links for the night</h2>
        <div className="share-grid">
          <ShareLink label="Big screen" hint="Open on the projector. No controls, just the room view." hash={auctionHref(a.id, 'screen')} />
          <ShareLink label="Bidders" hint="Share with the room (QR code later). Each phone gets a paddle." hash={auctionHref(a.id, 'bid')} />
          <ShareLink label="Auctioneer" hint="Current and next lot, calls, hammer, running order." hash={auctionHref(a.id, 'auctioneer')} />
          <ShareLink label="Donors" hint="Send to people offering items." hash={auctionHref(a.id, 'list')} />
        </div>
      </section>

      {review.length > 0 && (
        <section className="stack" aria-labelledby="review-h">
          <h2 id="review-h" className="h2">Waiting for you to accept</h2>
          {review.map((lot) => <ReviewCard key={lot.id} lot={lot} view={view} auction={a} />)}
        </section>
      )}

      <RunningOrder view={view} auction={a} />
      {a.status !== 'ended' && <DetailsForm key={`${a.id}-${a.status}`} auction={a} />}
    </div>
  );
}

function ReviewCard({ lot, view, auction }: { readonly lot: Lot; readonly view: AuctionView; readonly auction: Auction }) {
  const api = useAuctionApi();
  const cmd = useCommand();
  const [note, setNote] = useState('');
  const t = lot.terms;
  const rows: readonly (readonly [string, string])[] = [
    ['From', accountOf(view, lot.donorId).displayName],
    ['How many', units(t.capacity)],
    ['Used on', t.useOn ? formatDay(t.useOn) : 'Any time'],
    ['Can be passed on until', t.transferCutoff ? formatDay(t.transferCutoff) : 'Not transferable'],
    ['Suggested opening bid', credits(t.suggestedOpeningBid)],
    ['How it’s used', t.redemptionTerms],
  ];
  return (
    <div className="card stack" style={{ gap: 14 }}>
      <span className="h3">{t.title}</span>
      {t.description && <p className="muted" style={{ margin: 0 }}>{t.description}</p>}
      {t.imageIds.length > 0 && (
        <div className="review-pics">
          {t.imageIds.map((id, i) => <LotImage key={id} id={id} alt={`${t.title}, picture ${i + 1}`} className="review-pic" />)}
        </div>
      )}
      <dl className="dl">
        {rows.map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
      <Field id={`note-${lot.id}`} label="Note to the donor (needed to ask for changes)">
        <input id={`note-${lot.id}`} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <ErrorNote message={cmd.error} />
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button type="button" className="btn primary" disabled={cmd.busy} onClick={() => cmd.run(() => api.reviewLot({ lotId: lot.id, reviewerId: auction.organiserId, decision: 'accept', note: null }))}>Accept</button>
        <button type="button" className="btn" disabled={cmd.busy} onClick={() => cmd.run(() => api.reviewLot({ lotId: lot.id, reviewerId: auction.organiserId, decision: 'return', note }))}>Ask for changes</button>
      </div>
    </div>
  );
}

function RunningOrder({ view, auction: a }: { readonly view: AuctionView; readonly auction: Auction }) {
  const api = useAuctionApi();
  const cmd = useCommand();
  const [editing, setEditing] = useState<string | null>(null);
  const lots = acceptedLotsInOrder(view, a);
  const move = (from: number, to: number) => {
    const order = [...a.lotOrder];
    const [id] = order.splice(from, 1);
    if (id === undefined) throw new Error(`bug: no lot at position ${from}`);
    order.splice(to, 0, id);
    return cmd.run(() => api.reorderLots({ auctionId: a.id, by: a.organiserId, lotOrder: order }));
  };

  return (
    <section className="stack" aria-labelledby="order-h" style={{ gap: 12 }}>
      <div className="spread">
        <h2 id="order-h" className="h2">Running order</h2>
        <span className="muted" style={{ fontSize: 14 }}>{lots.reduce((n, l) => n + l.saleIds.length, 0)} units in {lots.length} lots</span>
      </div>
      <ErrorNote message={cmd.error} />
      {lots.length === 0 && <div className="card muted">Accepted items appear here in the order they’ll be sold.</div>}
      <ol className="order-list">
        {lots.map((lot, i) => {
          const started = lotStarted(view, lot);
          const canUp = i > 0 && !started && !lotStarted(view, lots[i - 1] ?? lot);
          const canDown = i < lots.length - 1 && !started;
          const s = lot.settings ?? (() => { throw new Error(`bug: accepted lot ${lot.id} without settings`); })();
          const progress = lotProgress(view, lot);
          return (
            <li key={lot.id} className="order-item">
              <div className="order-row">
                <span className="order-num">{i + 1}</span>
                <LotThumb imageIds={lot.terms.imageIds} alt="" size={48} />
                <div className="stack" style={{ gap: 4, flex: 1, minWidth: 0 }}>
                  <b>{lot.terms.title}</b>
                  <span className="muted" style={{ fontSize: 13 }}>
                    {accountOf(view, lot.donorId).displayName} · {units(lot.saleIds.length)} · {s.mode === 'timed' ? `Timed, ${durationLabel(s.durationMs)}` : 'Auctioneer'} · opens at {credits(s.openingBid)}
                    {s.reserve !== null && ` · reserve ${credits(s.reserve)}`}
                  </span>
                </div>
                <Pill tone={progress.tone}>{progress.label}</Pill>
                <div className="row" style={{ gap: 4 }}>
                  <button type="button" className="btn icon" aria-label={`Move ${lot.terms.title} up`} disabled={!canUp || cmd.busy} onClick={() => move(i, i - 1)}>↑</button>
                  <button type="button" className="btn icon" aria-label={`Move ${lot.terms.title} down`} disabled={!canDown || cmd.busy} onClick={() => move(i, i + 1)}>↓</button>
                  <button type="button" className="btn small" disabled={started} aria-expanded={editing === lot.id} onClick={() => setEditing(editing === lot.id ? null : lot.id)}>
                    {editing === lot.id ? 'Close' : 'Settings'}
                  </button>
                </div>
              </div>
              {editing === lot.id && !started && <LotSettingsEditor lot={lot} auction={a} settings={s} onDone={() => setEditing(null)} />}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function LotSettingsEditor({ lot, auction, settings, onDone }: { readonly lot: Lot; readonly auction: Auction; readonly settings: LotSettings; readonly onDone: () => void }) {
  const api = useAuctionApi();
  const cmd = useCommand();
  const [s, setS] = useState<LotSettings>(settings);
  const set = <K extends keyof LotSettings>(k: K, v: LotSettings[K]) => setS((x) => ({ ...x, [k]: v }));
  return (
    <form
      className="lot-editor"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await cmd.run(() => api.updateLotSettings({ lotId: lot.id, by: auction.organiserId, settings: s }));
        if (r) onDone();
      }}
    >
      <div className="seg" role="group" aria-label="How this lot is sold">
        <button type="button" aria-pressed={s.mode === 'timed'} onClick={() => set('mode', 'timed')}>Timed</button>
        <button type="button" aria-pressed={s.mode === 'manual'} onClick={() => set('mode', 'manual')}>Auctioneer</button>
      </div>
      <div className="editor-grid">
        <Field id={`dur-${lot.id}`} label="Clock">
          <select id={`dur-${lot.id}`} value={s.durationMs} disabled={s.mode === 'manual'} onChange={(e) => set('durationMs', Number(e.target.value))}>
            {DURATIONS.map((d) => <option key={d.ms} value={d.ms}>{d.label}</option>)}
          </select>
        </Field>
        <Field id={`open-${lot.id}`} label="Opening bid">
          <input id={`open-${lot.id}`} type="number" min={1} value={s.openingBid} onChange={(e) => set('openingBid', Number.parseInt(e.target.value || '0', 10))} />
        </Field>
        <Field id={`res-${lot.id}`} label="Reserve" hint="Hidden from bidders; they only see whether it’s met.">
          <input id={`res-${lot.id}`} type="number" min={1} placeholder="None" value={s.reserve ?? ''} onChange={(e) => set('reserve', e.target.value === '' ? null : Number.parseInt(e.target.value, 10))} />
        </Field>
      </div>
      <ErrorNote message={cmd.error} />
      <div className="row">
        <button type="submit" className="btn primary small" disabled={cmd.busy}>Save</button>
        <button type="button" className="btn small ghost" onClick={onDone}>Cancel</button>
        <a className="muted small-link" href={personHref(auction.id, lot.donorId)}>Donor’s page</a>
      </div>
    </form>
  );
}

function DetailsForm({ auction: a }: { readonly auction: Auction }) {
  const api = useAuctionApi();
  const cmd = useCommand();
  const [title, setTitle] = useState(a.title);
  const [description, setDescription] = useState(a.description);
  const [start, setStart] = useState(a.scheduledStart === null ? '' : toLocalInput(a.scheduledStart));
  const [listingsOpen, setListingsOpen] = useState(a.listingsOpen);
  const [settings, setSettings] = useState(a.settings);
  const [saved, setSaved] = useState(false);

  return (
    <form
      className="card stack"
      style={{ gap: 16 }}
      aria-labelledby="details-h"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaved(false);
        const r = await cmd.run(() => api.updateAuction({ auctionId: a.id, by: a.organiserId, title, description, scheduledStart: fromLocalInput(start), listingsOpen, settings }));
        if (r) setSaved(true);
      }}
    >
      <h2 id="details-h" className="h2">Details and rules</h2>
      <div className="grid2">
        <Field id="m-title" label="Name"><input id="m-title" value={title} onChange={(e) => setTitle(e.target.value)} required minLength={3} /></Field>
        <Field id="m-start" label="Planned start"><input id="m-start" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
      </div>
      <Field id="m-desc" label="About it"><textarea id="m-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      <label className="check"><input type="checkbox" checked={listingsOpen} onChange={(e) => setListingsOpen(e.target.checked)} /> Taking new items from donors</label>
      <AuctionRulesFields settings={settings} onChange={setSettings} proceedsLocked={a.lotOrder.length > 0} />
      <span className="hint">Default changes apply to items you accept from now on. Each lot keeps its own settings.</span>
      <ErrorNote message={cmd.error} />
      <div className="row">
        <button type="submit" className="btn primary" disabled={cmd.busy}>Save changes</button>
        {saved && <span className="muted" role="status">Saved</span>}
      </div>
    </form>
  );
}
