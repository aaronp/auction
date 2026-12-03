import { useState } from 'react';
import type { AuctionSettings } from '../../api/schemas';
import { ChooseIdentity, DURATIONS, ErrorNote, Field, SOFT_CLOSES, fromLocalInput, toLocalInput } from '../components/common';
import { useAuctionApi, useCommand, useIdentity } from '../hooks';
import { auctionHref } from '../routes';
import { accountOf, type AuctionView } from '../view';

export const DEFAULT_AUCTION_SETTINGS: AuctionSettings = { defaultMode: 'timed', defaultDurationMs: 60_000, softCloseMs: 15_000, proceedsTo: 'organiser' };

export function CreateAuctionScreen({ view }: { readonly view: AuctionView }) {
  const { accountId, setAccountId } = useIdentity();
  const me = accountId ? view.accounts.find((a) => a.id === accountId) ?? null : null;
  if (!me || me.role !== 'organiser') {
    return (
      <div className="page center">
        <ChooseIdentity view={view} role="organiser" title="Who’s running this auction?" lead="Pick your committee or club, or add a new one. Organisers take in items, set the running order and act as auctioneer." />
      </div>
    );
  }
  return <CreateForm organiserId={me.id} organiserName={accountOf(view, me.id).displayName} onSwitch={() => setAccountId(null)} />;
}

function CreateForm({ organiserId, organiserName, onSwitch }: { readonly organiserId: string; readonly organiserName: string; readonly onSwitch: () => void }) {
  const api = useAuctionApi();
  const cmd = useCommand();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [start, setStart] = useState(() => toLocalInput(Date.now() + 24 * 3600_000));
  const [settings, setSettings] = useState<AuctionSettings>(DEFAULT_AUCTION_SETTINGS);

  return (
    <form
      className="page narrow-page stack"
      style={{ gap: 18 }}
      onSubmit={async (e) => {
        e.preventDefault();
        const a = await cmd.run(() => api.createAuction({ organiserId, title, description, scheduledStart: fromLocalInput(start), settings }));
        if (a) window.location.hash = auctionHref(a.id, 'manage');
      }}
    >
      <div className="stack" style={{ gap: 4 }}>
        <span className="eyebrow">New auction · {organiserName} <button type="button" className="linklike" onClick={onSwitch}>change</button></span>
        <h1 className="h1">Run an auction</h1>
      </div>
      <Field id="a-title" label="Name">
        <input id="a-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Eyam Village Auction" required minLength={3} />
      </Field>
      <Field id="a-desc" label="About it" hint="Where, when and what it’s for. Donors see this when listing.">
        <textarea id="a-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Field id="a-start" label="Planned start" hint="Shown on the big screen and to bidders. You start it yourself on the night.">
        <input id="a-start" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
      </Field>
      <AuctionRulesFields settings={settings} onChange={setSettings} proceedsLocked={false} />
      <ErrorNote message={cmd.error} />
      <button type="submit" className="btn primary big" disabled={cmd.busy}>Create auction</button>
    </form>
  );
}

/** Shared by create and manage. */
export function AuctionRulesFields({ settings, onChange, proceedsLocked }: { readonly settings: AuctionSettings; readonly onChange: (s: AuctionSettings) => void; readonly proceedsLocked: boolean }) {
  const set = <K extends keyof AuctionSettings>(k: K, v: AuctionSettings[K]) => onChange({ ...settings, [k]: v });
  return (
    <>
      <fieldset className="fieldset">
        <legend>How lots are sold by default</legend>
        <div className="radio-cards">
          <label className="radio-card">
            <input type="radio" name="mode" checked={settings.defaultMode === 'timed'} onChange={() => set('defaultMode', 'timed')} />
            <span><b>Timed</b><span className="muted">Each lot runs on a clock and closes by itself.</span></span>
          </label>
          <label className="radio-card">
            <input type="radio" name="mode" checked={settings.defaultMode === 'manual'} onChange={() => set('defaultMode', 'manual')} />
            <span><b>Auctioneer</b><span className="muted">No clock. You call “going once, going twice” and bring the hammer down.</span></span>
          </label>
        </div>
        <span className="hint">You can change this for each lot.</span>
      </fieldset>
      <div className="grid2">
        <Field id="a-dur" label="Clock for timed lots">
          <select id="a-dur" value={settings.defaultDurationMs} onChange={(e) => set('defaultDurationMs', Number(e.target.value))}>
            {DURATIONS.map((d) => <option key={d.ms} value={d.ms}>{d.label}</option>)}
          </select>
        </Field>
        <Field id="a-soft" label="Late bids add" hint="Stops last-second sniping on timed lots.">
          <select id="a-soft" value={settings.softCloseMs} onChange={(e) => set('softCloseMs', Number(e.target.value))}>
            {SOFT_CLOSES.map((d) => <option key={d.ms} value={d.ms}>{d.label}</option>)}
          </select>
        </Field>
      </div>
      <fieldset className="fieldset" disabled={proceedsLocked}>
        <legend>Where the money goes</legend>
        <div className="radio-cards">
          <label className="radio-card">
            <input type="radio" name="proceeds" checked={settings.proceedsTo === 'organiser'} onChange={() => set('proceedsTo', 'organiser')} />
            <span><b>To the organiser</b><span className="muted">Items are donations; the auction keeps what they raise.</span></span>
          </label>
          <label className="radio-card">
            <input type="radio" name="proceeds" checked={settings.proceedsTo === 'donor'} onChange={() => set('proceedsTo', 'donor')} />
            <span><b>To each seller</b><span className="muted">People sell their own items; the auction just runs the sale.</span></span>
          </label>
        </div>
        {proceedsLocked && <span className="hint">Fixed once items have been accepted.</span>}
      </fieldset>
    </>
  );
}
