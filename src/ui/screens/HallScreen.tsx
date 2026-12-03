import { useCallback, useEffect, useRef, useState } from 'react';
import type { Auction, Timestamp } from '../../api/schemas';
import { Countdown } from '../components/Countdown';
import { HallSlideshow, LotThumb } from '../components/LotImages';
import { credits, formatDay, formatWhen } from '../format';
import { SPOTLIGHT_FRAGMENT } from '../gl/shaders';
import { hexToRgb, ShaderCanvas, type UniformSource } from '../gl/shaderCanvas';
import { auctionHref } from '../routes';
import { COUNTDOWN_STYLES, THEME_IDS, THEMES, type CountdownStyle, type Theme, type ThemeId } from '../theme';
import {
  accountOf,
  acceptedLotsInOrder,
  auctioneerWords,
  auctionTotals,
  currentSale,
  effectiveSettings,
  isReserveMet,
  lastClosedSale,
  leadingBid,
  lotOf,
  nextSale,
  outcomeText,
  publicName,
  saleClock,
  type AuctionView,
} from '../view';

export interface HallSettings {
  /** Seconds each lot picture shows before crossfading to the next; 0 holds the cover. */
  readonly slideSeconds: number;
  readonly lights: boolean;
  readonly speed: number;
  readonly strength: number;
}

interface Props {
  readonly view: AuctionView;
  readonly now: Timestamp;
  readonly auction: Auction;
  readonly theme: Theme;
  readonly onTheme: (t: ThemeId) => void;
  readonly countdown: CountdownStyle;
  readonly onCountdown: (c: CountdownStyle) => void;
  readonly settings: HallSettings;
  readonly onSettings: (s: HallSettings) => void;
}

/** Projector view. Read-only; never shows bidder names (paddles only) or reserve amounts. */
export function HallScreen({ view, now, auction: a, theme, onTheme, countdown, onCountdown, settings, onSettings }: Props) {
  const [glError, setGlError] = useState<string | null>(null);
  const onUnavailable = useCallback((e: Error) => setGlError(`${e.message} Turn the lights off for this screen.`), []);
  const open = currentSale(view, a);
  const next = nextSale(view, a);
  const last = lastClosedSale(view, a);
  const clock = open ? saleClock(open, now) : null;

  // Animation state read by the shader each frame (refs: no re-render per frame).
  const live = useRef({ focus: 0, sold: false });
  const pulseAt = useRef(-1e9);
  const lightT = useRef({ t: 0, prev: performance.now() });
  const manualFocus = open && !clock ? open.calls / 2 : 0;
  const timedFocus = clock && open ? Math.max(0, Math.min(1, (open.softCloseMs - clock.remainingMs) / Math.max(1, open.softCloseMs))) : 0;
  const justSold = !open && last?.status === 'sold' && last.closedAt !== null && now - last.closedAt < 8000;
  live.current = { focus: open ? Math.max(manualFocus, timedFocus) : 0, sold: justSold };
  const bidKey = `${open?.id ?? 'none'}:${open?.bids.length ?? 0}`;
  useEffect(() => {
    pulseAt.current = performance.now();
  }, [bidKey]);

  const uniforms: UniformSource = () => {
    const nowMs = performance.now();
    const lt = lightT.current;
    lt.t += (Math.min(100, nowMs - lt.prev) / 1000) * settings.speed;
    lt.prev = nowMs;
    const { focus, sold } = live.current;
    return {
      uTime: lt.t,
      uPulse: Math.min(1, Math.max(0, (nowMs - pulseAt.current) / 1600)),
      uFocus: focus * focus,
      uSold: sold ? 1 : 0,
      uStrength: settings.strength,
      uFocusX: 0.74,
      uStage: hexToRgb(theme.stage.base),
      uHaze: hexToRgb(theme.stage.haze),
      uBeam: hexToRgb(theme.stage.beam),
      uAccent: hexToRgb(theme.stage.accent),
    };
  };

  return (
    <div className="hall" style={{ background: theme.stage.base, fontFamily: theme.vars['--font-body'] }}>
      {settings.lights && <ShaderCanvas fragmentSource={SPOTLIGHT_FRAGMENT} uniforms={uniforms} onUnavailable={onUnavailable} maxDpr={1.5} />}
      <a className="hall-exit" href={auctionHref(a.id, 'manage')}>← Back to {a.title}</a>
      <HallControls theme={theme.id} onTheme={onTheme} countdown={countdown} onCountdown={onCountdown} settings={settings} onSettings={onSettings} />
      <div className="hall-inner" style={{ ['--font-display' as string]: theme.vars['--font-display'] }}>
        {glError && settings.lights && <span role="alert" className="gl-notice" style={{ position: 'static', fontSize: 18 }}>{glError}</span>}
        <span className="hall-kicker">{a.title}</span>

        {a.status === 'planning' && (
          <div className="hall-center stack" style={{ gap: 24 }}>
            <h1>{a.scheduledStart !== null ? `Starts ${formatWhen(a.scheduledStart)}` : 'Starting soon'}</h1>
            <div className="stack" style={{ gap: 10 }}>
              <span className="hall-label">Tonight’s lots</span>
              <ol className="hall-lots">
                {acceptedLotsInOrder(view, a).slice(0, 8).map((l) => <li key={l.id}>{l.terms.title}</li>)}
              </ol>
            </div>
          </div>
        )}

        {a.status === 'live' && open && (() => {
          const lot = lotOf(view, open.lotId);
          const s = effectiveSettings(view, open);
          const lead = leadingBid(open);
          const words = auctioneerWords(open);
          const pics = lot.terms.imageIds;
          const label = <span className="hall-label">Lot {a.lotOrder.indexOf(lot.id) + 1}{open.unitsInLot > 1 ? ` · ${open.unitNumber} of ${open.unitsInLot}` : ''}</span>;
          const bid = (
            <div className="stack" style={{ gap: 8 }}>
              <span className="hall-label">{lead ? 'Current bid' : 'Opening bid'}</span>
              <div className="row" style={{ alignItems: 'baseline', gap: 18 }}>
                <span key={open.bids.length} className="amount pop">{lead?.amount ?? s.openingBid}</span>
                <span className="hall-sub">credits</span>
              </div>
              <div className="row" style={{ flexWrap: 'wrap', gap: 14 }}>
                <span className="hall-lead" style={{ color: theme.stage.lead }}>{lead ? `${publicName(accountOf(view, lead.bidderId))} leads` : 'Waiting for the first bid'}</span>
                {s.reserve !== null && lead && <span className="hall-chip">{isReserveMet(open) ? 'Reserve met' : 'Reserve not yet met'}</span>}
              </div>
            </div>
          );
          if (pics.length > 0) {
            return (
              <div className="hall-grid with-pics">
                <div className="stack" style={{ gap: 20 }}>
                  {label}
                  <h1>{lot.terms.title}</h1>
                  {lot.terms.useOn && <span className="hall-sub">{formatDay(lot.terms.useOn)}</span>}
                  {bid}
                  <div style={{ marginTop: 8 }}>
                    {clock ? (
                      <Countdown clock={clock} softCloseMs={open.softCloseMs} style={countdown} size="hallCompact" accent={theme.stage.accent} baseColor="#FFFFFF" />
                    ) : (
                      <span key={words ?? 'bids'} className="clock callin" style={{ fontSize: 'clamp(48px, 5vw, 84px)', color: words ? theme.stage.accent : '#FFFFFF' }}>{words ?? 'Taking bids'}</span>
                    )}
                  </div>
                </div>
                <HallSlideshow imageIds={pics} alt={lot.terms.title} elapsedMs={now - (open.openedAt ?? now)} intervalMs={settings.slideSeconds * 1000} />
              </div>
            );
          }
          return (
            <div className="hall-grid">
              <div className="stack" style={{ gap: 22 }}>
                {label}
                <h1>{lot.terms.title}</h1>
                {lot.terms.useOn && <span className="hall-sub">{formatDay(lot.terms.useOn)}</span>}
                <div style={{ marginTop: 12 }}>{bid}</div>
              </div>
              <div className="hall-right">
                {clock ? (
                  <Countdown clock={clock} softCloseMs={open.softCloseMs} style={countdown} size="hall" accent={theme.stage.accent} baseColor="#FFFFFF" />
                ) : (
                  <div className="stack" style={{ alignItems: 'center', gap: 16, textAlign: 'center' }}>
                    <span key={words ?? 'bids'} className="clock callin" style={{ fontSize: 'clamp(72px, 9vw, 150px)', color: words ? theme.stage.accent : '#FFFFFF' }}>{words ?? 'Taking bids'}</span>
                    <span className="hall-sub">{words ? 'A new bid resets the call' : 'Raise your paddle or bid on your phone'}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {a.status === 'live' && !open && (
          <div className="hall-center stack" style={{ gap: 28 }}>
            {last && (
              <div className="stack" style={{ gap: 10 }}>
                <span className="hall-label">{lotOf(view, last.lotId).terms.title}</span>
                <h1 className="callin" key={last.id}>{outcomeText(view, last, null)}</h1>
              </div>
            )}
            {next ? (
              <div className="stack" style={{ gap: 6 }}>
                <span className="hall-label">Next up</span>
                <span className="row" style={{ gap: 28 }}>
                  <LotThumb imageIds={lotOf(view, next.lotId).terms.imageIds} alt="" size={180} />
                  <span className="hall-next">{lotOf(view, next.lotId).terms.title}</span>
                </span>
              </div>
            ) : (
              <span className="hall-sub">That was the last lot.</span>
            )}
          </div>
        )}

        {a.status === 'ended' && (() => {
          const t = auctionTotals(view, a);
          return (
            <div className="hall-center stack" style={{ gap: 20 }}>
              <h1>Thank you</h1>
              <span className="amount">{t.raised + t.onTheWay}<span className="hall-sub"> credits raised</span></span>
              <span className="hall-sub">{t.sold} {t.sold === 1 ? 'lot' : 'lots'} sold</span>
            </div>
          );
        })()}

        <div className="spread" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="ticker" aria-label="Latest bids">
            {open && [...open.bids].reverse().slice(0, 4).map((b) => (
              <span key={b.id}><b>{publicName(accountOf(view, b.bidderId))}</b><span style={{ opacity: 0.8 }}>{credits(b.amount)}</span></span>
            ))}
          </div>
          {a.status !== 'ended' && (
            <div className="stack" style={{ alignItems: 'flex-end', gap: 4 }}>
              <span className="hall-sub" style={{ fontSize: 22 }}>Bid from your phone</span>
              <span style={{ fontSize: 30, fontWeight: 700 }}>[auction link]</span>
            </div>
          )}
        </div>
      </div>
      {open && clock && countdown === 'bar' && (
        <div className="hall-bar" aria-hidden="true">
          <div style={{ width: `${clock.fraction * 100}%`, background: clock.urgent ? theme.stage.accent : '#FFFFFF', boxShadow: `0 0 32px ${theme.stage.accent}` }} />
        </div>
      )}
    </div>
  );
}

function HallControls({ theme, onTheme, countdown, onCountdown, settings, onSettings }: Pick<Props, 'onTheme' | 'countdown' | 'onCountdown' | 'settings' | 'onSettings'> & { readonly theme: ThemeId }) {
  const set = <K extends keyof HallSettings>(k: K, v: HallSettings[K]) => onSettings({ ...settings, [k]: v });
  return (
    <details className="hall-settings">
      <summary aria-label="Screen settings">Screen settings</summary>
      <div className="hall-settings-body">
        <label>Theme
          <select value={theme} onChange={(e) => onTheme(e.target.value as ThemeId)}>
            {THEME_IDS.map((id) => <option key={id} value={id}>{THEMES[id].name}</option>)}
          </select>
        </label>
        <label>Countdown
          <select value={countdown} onChange={(e) => onCountdown(e.target.value as CountdownStyle)}>
            {COUNTDOWN_STYLES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label>Pictures change
          <select value={settings.slideSeconds} onChange={(e) => set('slideSeconds', Number(e.target.value))}>
            {[0, 4, 6, 10].map((n) => <option key={n} value={n}>{n === 0 ? 'Never' : `Every ${n} s`}</option>)}
          </select>
        </label>
        <label><input type="checkbox" checked={settings.lights} onChange={(e) => set('lights', e.target.checked)} /> Spotlights</label>
        <label>Speed <input type="range" min={0.1} max={2} step={0.1} value={settings.speed} onChange={(e) => set('speed', Number(e.target.value))} /></label>
        <label>Strength <input type="range" min={0.2} max={1.5} step={0.1} value={settings.strength} onChange={(e) => set('strength', Number(e.target.value))} /></label>
      </div>
    </details>
  );
}
