import { useCallback, useEffect, useRef, useState } from 'react';
import { FLOW_FRAGMENT } from '../gl/shaders';
import { hexToRgb, ShaderCanvas, type UniformSource } from '../gl/shaderCanvas';
import type { Effect, Theme } from '../theme';

interface Props {
  readonly theme: Theme;
  readonly effect: Effect;
  readonly eyebrow: string;
  readonly title: string;
  readonly subtitle: string;
  /** Changes whenever a new bid lands; triggers the ripple. */
  readonly pulseKey: number;
}

export function LotHero({ theme, effect, eyebrow, title, subtitle, pulseKey }: Props) {
  const [glError, setGlError] = useState<string | null>(null);
  const pulseAt = useRef(-1e9);
  useEffect(() => {
    pulseAt.current = performance.now();
  }, [pulseKey]);

  const uniforms: UniformSource = () => ({
    uTime: performance.now() / 1000,
    uPulse: Math.min(1, Math.max(0, (performance.now() - pulseAt.current) / 1400)),
    uA: hexToRgb(theme.hero[0]),
    uB: hexToRgb(theme.hero[1]),
    uC: hexToRgb(theme.hero[2]),
  });
  const onUnavailable = useCallback((e: Error) => setGlError(`${e.message} Switch Effect to soft or none.`), []);

  const background =
    effect === 'none' ? theme.hero[0] : `radial-gradient(120% 90% at 20% 10%, ${theme.hero[1]} 0%, ${theme.hero[0]} 70%)`;

  return (
    <div className="hero" style={{ background }}>
      {effect === 'webgl' && <ShaderCanvas fragmentSource={FLOW_FRAGMENT} uniforms={uniforms} onUnavailable={onUnavailable} />}
      {effect === 'webgl' && glError && <span className="gl-notice" role="status">{glError}</span>}
      <div className="hero-text">
        <span className="chip">{eyebrow}</span>
        <h1>{title}</h1>
        <span style={{ fontSize: 14, opacity: 0.9 }}>{subtitle}</span>
      </div>
    </div>
  );
}
