/**
 * Themes are plain data: CSS custom properties for the UI plus colours for the WebGL effects.
 * Every pair used for text passes WCAG AA (4.5:1) against its background.
 */
export const THEME_IDS = ['bakehouse', 'evening', 'meadow'] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export interface Theme {
  readonly id: ThemeId;
  readonly name: string;
  readonly vars: Readonly<Record<`--${string}`, string>>;
  /** Lot artwork flow: [deep, mid, highlight]. White text sits on it. */
  readonly hero: readonly [string, string, string];
  /** Hall-screen stage lighting. */
  readonly stage: { readonly base: string; readonly haze: string; readonly beam: string; readonly accent: string; readonly lead: string };
}

const fonts = {
  serif: "Fraunces, Georgia, 'Times New Roman', serif",
  grotesk: "'Space Grotesk', Inter, system-ui, sans-serif",
  sans: 'Inter, system-ui, -apple-system, sans-serif',
};

export const THEMES: Readonly<Record<ThemeId, Theme>> = {
  bakehouse: {
    id: 'bakehouse',
    name: 'Bakehouse',
    vars: {
      '--bg': '#F6F1E9', '--surface': '#FFFFFF', '--ink': '#1F1B16', '--muted': '#6B6157', '--line': '#E4DACB',
      '--accent': '#A8471F', '--accent-ink': '#FFFFFF', '--accent-soft': '#F3E2D6',
      '--good': '#2F6B3F', '--good-soft': '#E3EFE5', '--warn': '#8A5A00', '--warn-soft': '#FBEFD5', '--bad': '#A12622', '--bad-soft': '#F9E1DF',
      '--pass': '#7A3418', '--font-display': fonts.serif, '--font-body': fonts.sans,
    },
    hero: ['#2E180F', '#8A3B1E', '#F2B36B'],
    stage: { base: '#1C0E08', haze: '#4A2414', beam: '#FFE2B8', accent: '#F2B36B', lead: '#FFD7A8' },
  },
  evening: {
    id: 'evening',
    name: 'Evening',
    vars: {
      '--bg': '#101214', '--surface': '#1A1D21', '--ink': '#F2F2F0', '--muted': '#A3A8AE', '--line': '#2B3036',
      '--accent': '#F2B84B', '--accent-ink': '#1A1408', '--accent-soft': '#33291A',
      '--good': '#7FD19B', '--good-soft': '#1C2C22', '--warn': '#F2C46B', '--warn-soft': '#33291A', '--bad': '#FF8A80', '--bad-soft': '#3A1D1B',
      '--pass': '#3A2A10', '--font-display': fonts.grotesk, '--font-body': fonts.sans,
    },
    hero: ['#07080C', '#3A2A10', '#F2B84B'],
    stage: { base: '#06070A', haze: '#1C1A22', beam: '#FFF0D0', accent: '#F2B84B', lead: '#FFD98A' },
  },
  meadow: {
    id: 'meadow',
    name: 'Meadow',
    vars: {
      '--bg': '#F3F6F4', '--surface': '#FFFFFF', '--ink': '#14211B', '--muted': '#53625A', '--line': '#DCE5E0',
      '--accent': '#1F6B4F', '--accent-ink': '#FFFFFF', '--accent-soft': '#DDEDE5',
      '--good': '#1F6B4F', '--good-soft': '#DDEDE5', '--warn': '#7A4E00', '--warn-soft': '#F8ECD2', '--bad': '#A12622', '--bad-soft': '#F9E1DF',
      '--pass': '#164D39', '--font-display': fonts.sans, '--font-body': fonts.sans,
    },
    hero: ['#0B241B', '#1F6B4F', '#BFE3C9'],
    stage: { base: '#061611', haze: '#123628', beam: '#E4FFF0', accent: '#9FE0BC', lead: '#C9F2DA' },
  },
};

export function themeById(id: string): Theme {
  const t = (THEMES as Record<string, Theme | undefined>)[id];
  if (!t) throw new Error(`bug: unknown theme "${id}"`);
  return t;
}

export const COUNTDOWN_STYLES = ['ring', 'numerals', 'bar', 'auctioneer'] as const;
export type CountdownStyle = (typeof COUNTDOWN_STYLES)[number];

export const EFFECTS = ['webgl', 'soft', 'none'] as const;
export type Effect = (typeof EFFECTS)[number];
