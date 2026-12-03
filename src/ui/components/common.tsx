import { useState, type ReactNode } from 'react';
import type { Role } from '../../api/schemas';
import { useAuctionApi, useCommand, useIdentity } from '../hooks';
import { absoluteUrl } from '../routes';
import type { AuctionView } from '../view';

export function Pill({ tone, children }: { readonly tone: 'plain' | 'live' | 'good' | 'warn' | 'bad' | 'accent'; readonly children: ReactNode }) {
  return (
    <span className={`pill ${tone === 'plain' ? '' : tone}`}>
      <span className="dot" />
      {children}
    </span>
  );
}

export function ErrorNote({ message }: { readonly message: string | null }) {
  return message ? <div className="notice bad" role="alert">{message}</div> : null;
}

const ROLE_WORDS: Readonly<Record<Role, { readonly noun: string; readonly newLabel: string }>> = {
  organiser: { noun: 'organiser', newLabel: 'Organisation or committee name' },
  donor: { noun: 'donor', newLabel: 'Your name or business' },
  villager: { noun: 'bidder', newLabel: 'Your name' },
};

/**
 * "Who are you?" for one persona. No sign-in in the prototype: picking a name just sets who
 * this tab acts as. New villagers get a paddle number and demo credits.
 */
export function ChooseIdentity({ view, role, title, lead }: { readonly view: AuctionView; readonly role: Role; readonly title: string; readonly lead: string }) {
  const api = useAuctionApi();
  const cmd = useCommand();
  const { setAccountId } = useIdentity();
  const [name, setName] = useState('');
  const existing = view.accounts.filter((a) => a.role === role);
  const words = ROLE_WORDS[role];

  return (
    <div className="card stack" style={{ gap: 16, maxWidth: 520, width: '100%' }}>
      <h1 className="h2">{title}</h1>
      <p className="muted" style={{ margin: 0 }}>{lead}</p>
      {existing.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <span className="eyebrow">Continue as</span>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {existing.map((a) => (
              <button key={a.id} type="button" className="btn small" onClick={() => setAccountId(a.id)}>
                {a.displayName}{a.paddle !== null ? ` · ${a.paddle}` : ''}
              </button>
            ))}
          </div>
        </div>
      )}
      <form
        className="stack"
        style={{ gap: 10 }}
        onSubmit={async (e) => {
          e.preventDefault();
          const acc = await cmd.run(() => api.createAccount({ displayName: name, role }));
          if (acc) setAccountId(acc.id);
        }}
      >
        <div className="field">
          <label htmlFor={`new-${role}`}>{existing.length > 0 ? `Or join as a new ${words.noun}` : words.newLabel}</label>
          <input id={`new-${role}`} value={name} onChange={(e) => setName(e.target.value)} placeholder={words.newLabel} required />
        </div>
        <ErrorNote message={cmd.error} />
        <button type="submit" className="btn primary" disabled={cmd.busy}>
          {role === 'villager' ? 'Get my paddle' : 'Continue'}
        </button>
        {role === 'villager' && <span className="muted" style={{ fontSize: 13 }}>You’ll get a paddle number and demo credits to bid with.</span>}
      </form>
    </div>
  );
}

/** A shareable link: label, the URL, Copy and Open. */
export function ShareLink({ label, hint, hash }: { readonly label: string; readonly hint: string; readonly hash: string }) {
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const url = absoluteUrl(window.location.href, hash);
  return (
    <div className="share">
      <div className="stack" style={{ gap: 2, minWidth: 0 }}>
        <b>{label}</b>
        <span className="muted" style={{ fontSize: 13 }}>{hint}</span>
        <code className="url">{url}</code>
      </div>
      <div className="row" style={{ gap: 6, flexShrink: 0 }}>
        <button
          type="button"
          className="btn small"
          onClick={() =>
            navigator.clipboard.writeText(url).then(
              () => setCopied('copied'),
              () => setCopied('failed'),
            )
          }
        >
          {copied === 'copied' ? 'Copied' : copied === 'failed' ? 'Copy blocked — select the link' : 'Copy'}
        </button>
        <a className="btn small primary" href={hash} target="_blank" rel="noreferrer">Open</a>
      </div>
    </div>
  );
}

export function Field({ id, label, hint, children }: { readonly id: string; readonly label: string; readonly hint?: string; readonly children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

/** datetime-local <-> epoch ms, in the viewer's local time zone. */
export const toLocalInput = (t: number): string => {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
export const fromLocalInput = (s: string): number | null => {
  if (s === '') return null;
  const t = new Date(s).getTime();
  if (Number.isNaN(t)) throw new Error(`bug: browser gave an unparseable datetime-local value "${s}"`);
  return t;
};

export const DURATIONS = [
  { ms: 30_000, label: '30 seconds' },
  { ms: 45_000, label: '45 seconds' },
  { ms: 60_000, label: '1 minute' },
  { ms: 120_000, label: '2 minutes' },
  { ms: 300_000, label: '5 minutes' },
] as const;

export const SOFT_CLOSES = [
  { ms: 0, label: 'Off' },
  { ms: 10_000, label: '10 seconds' },
  { ms: 15_000, label: '15 seconds' },
  { ms: 30_000, label: '30 seconds' },
] as const;

export const durationLabel = (ms: number): string => DURATIONS.find((d) => d.ms === ms)?.label ?? `${Math.round(ms / 1000)} seconds`;
