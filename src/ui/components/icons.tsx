const base = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

export const Check = ({ size = 18 }: { readonly size?: number }) => (
  <svg {...base} width={size} height={size} strokeWidth={3}><path d="M20 6 9 17l-5-5" /></svg>
);
export const Alert = () => (
  <svg {...base}><path d="M12 8v5M12 16.5v.5M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>
);
export const Clock = () => (
  <svg {...base}><path d="M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" /></svg>
);
export const Cross = () => (
  <svg {...base} strokeWidth={3}><path d="M18 6 6 18M6 6l12 12" /></svg>
);
