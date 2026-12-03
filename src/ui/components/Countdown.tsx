import type { CountdownStyle } from '../theme';
import { formatClock, type SaleClock } from '../view';

/** The auctioneer's call for the closing seconds, or null while there is time. Pure. */
export function auctioneerCall(clock: SaleClock, softCloseMs: number): string | null {
  if (clock.closed) return 'Sold!';
  const third = softCloseMs / 3;
  if (clock.remainingMs <= third) return 'Final call';
  if (clock.remainingMs <= 2 * third) return 'Going twice';
  if (clock.remainingMs <= softCloseMs) return 'Going once';
  return null;
}

export type CountdownSize = 'phone' | 'hall' | 'hallCompact';

/** Every dimension per size in one place; `label: null` = no caption under the figures. */
const SIZES: Readonly<Record<CountdownSize, {
  readonly ring: { readonly box: number; readonly r: number; readonly stroke: number; readonly text: number };
  readonly numerals: number | string;
  readonly bar: number;
  readonly call: number | string;
  readonly label: number;
  readonly onDark: boolean;
}>> = {
  phone: { ring: { box: 84, r: 34, stroke: 6, text: 20 }, numerals: 44, bar: 32, call: 28, label: 13, onDark: false },
  hall: { ring: { box: 480, r: 210, stroke: 14, text: 150 }, numerals: 'clamp(140px, 16vw, 300px)', bar: 120, call: 150, label: 28, onDark: true },
  hallCompact: { ring: { box: 220, r: 96, stroke: 10, text: 60 }, numerals: 'clamp(72px, 7vw, 120px)', bar: 72, call: 'clamp(56px, 5vw, 84px)', label: 20, onDark: true },
};

interface Props {
  readonly clock: SaleClock;
  readonly softCloseMs: number;
  readonly style: CountdownStyle;
  readonly size: CountdownSize;
  /** Colour for urgent/closed state. */
  readonly accent: string;
  readonly baseColor: string;
}

/**
 * One countdown, four presentations, three sizes. Labels always say what time means for the
 * bidder, not just numbers ("A new bid adds time").
 */
export function Countdown({ clock, softCloseMs, style, size, accent, baseColor }: Props) {
  const z = SIZES[size];
  const big = z.onDark;
  const colour = clock.urgent || clock.closed ? accent : baseColor;
  const label = clock.closed ? 'Lot closed' : clock.urgent ? 'A new bid adds time' : 'Time left';
  const text = formatClock(clock.remainingMs);
  const timerProps = { role: 'timer' as const, 'aria-label': `${label}: ${text}` };
  const caption = <span className={big ? undefined : 'muted'} style={{ fontSize: z.label, opacity: big ? 0.8 : 1 }}>{label}</span>;
  const align = big && size === 'hall' ? 'center' : size === 'phone' ? 'flex-end' : 'flex-start';

  switch (style) {
    case 'ring': {
      const { box, r, stroke } = z.ring;
      const circ = 2 * Math.PI * r;
      return (
        <div {...timerProps} style={{ position: 'relative', width: box, height: box, flexShrink: 0 }}>
          <svg width={box} height={box} viewBox={`0 0 ${box} ${box}`} aria-hidden="true" style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)' }}>
            <circle cx={box / 2} cy={box / 2} r={r} fill="none" stroke={big ? 'rgba(255,255,255,.14)' : 'var(--line)'} strokeWidth={stroke} />
            <circle cx={box / 2} cy={box / 2} r={r} fill="none" stroke={colour} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={circ * (1 - clock.fraction)} style={{ transition: 'stroke-dashoffset .25s linear' }} />
          </svg>
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
            <span className="clock" style={{ fontSize: z.ring.text, color: colour }}>{text}</span>
            {big && <span style={{ fontSize: Math.round(z.label * 0.85), opacity: 0.8, textAlign: 'center', maxWidth: box * 0.7 }}>{label}</span>}
          </div>
        </div>
      );
    }
    case 'numerals':
      return (
        <div {...timerProps} style={{ display: 'flex', flexDirection: 'column', alignItems: align, gap: big ? 10 : 4 }}>
          {!big && caption}
          <span className="clock" style={{ fontSize: z.numerals, letterSpacing: '-.03em', color: colour }}>{text}</span>
          {big && caption}
        </div>
      );
    case 'bar':
      // The bar itself is drawn by the parent (full-width on the hall, under the figures on a phone).
      return (
        <div {...timerProps} style={{ display: 'flex', flexDirection: 'column', alignItems: size === 'hallCompact' ? 'flex-start' : 'flex-end', gap: big ? 10 : 4 }}>
          {caption}
          <span className="clock" style={{ fontSize: z.bar, color: colour }}>{text}</span>
        </div>
      );
    case 'auctioneer': {
      const call = auctioneerCall(clock, softCloseMs);
      return (
        <div {...timerProps} style={{ display: 'flex', flexDirection: 'column', alignItems: align, gap: big ? 12 : 4, textAlign: align === 'center' ? 'center' : align === 'flex-end' ? 'right' : 'left' }}>
          {!big && <span className="muted" style={{ fontSize: 13 }}>{call ? 'Auctioneer' : label}</span>}
          {call ? (
            <span key={call} className="clock callin" style={{ fontSize: z.call, color: colour }}>{call}</span>
          ) : (
            <span className="clock" style={{ fontSize: z.call }}>{text}</span>
          )}
          {big && caption}
        </div>
      );
    }
    default:
      throw new Error(`bug: unknown countdown style ${JSON.stringify(style satisfies never)}`);
  }
}
