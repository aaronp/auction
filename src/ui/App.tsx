import { Component, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { InMemoryAuction } from '../inMemory/createInMemoryAuctionApi';
import { IdentityProvider, WorldProvider, useApiNow, useAuctionView, useIdentity, useRoute, type WorldContext } from './hooks';
import { auctionHref, type AuctionPage, type Route } from './routes';
import { AuctioneerScreen } from './screens/AuctioneerScreen';
import { BidderScreen } from './screens/BidderScreen';
import { CreateAuctionScreen } from './screens/CreateAuctionScreen';
import { HallScreen, type HallSettings } from './screens/HallScreen';
import { HomeScreen } from './screens/HomeScreen';
import { ListItemScreen, PickAuctionScreen } from './screens/ListItemScreen';
import { ManageScreen } from './screens/ManageScreen';
import { AuctionSettlementScreen, PersonSettlementScreen } from './screens/SettlementScreens';
import { COUNTDOWN_STYLES, EFFECTS, THEME_IDS, THEMES, themeById, type CountdownStyle, type Effect, type ThemeId } from './theme';
import { findAuction, type AuctionView } from './view';

export interface UiSettings {
  readonly theme: ThemeId;
  readonly effect: Effect;
  readonly countdown: CountdownStyle;
  readonly hall: HallSettings;
}

export const DEFAULT_SETTINGS: UiSettings = {
  theme: 'bakehouse',
  effect: 'webgl',
  countdown: 'ring',
  hall: { slideSeconds: 6, lights: true, speed: 0.5, strength: 0.9 },
};

export interface AppProps {
  /** Build (or rebuild) the world from whatever is saved. */
  readonly createWorld: () => InMemoryAuction;
  /** Delete saved data (ledger and images) so the next createWorld starts empty. */
  readonly clearSaved: () => Promise<void>;
  /** Whether uploaded pictures are visible in other tabs of this browser. */
  readonly imagesShared: boolean;
  readonly tickMs: number;
  readonly identityStorage: Storage | null;
  readonly initialSettings: UiSettings;
}

export function App({ createWorld, clearSaved, imagesShared, tickMs, identityStorage, initialSettings }: AppProps) {
  const [world, setWorld] = useState(createWorld);
  const [settings, setSettings] = useState(initialSettings);
  const [crash, setCrash] = useState<{ readonly error: unknown } | null>(null);

  // Edge: drive time-based progress (closing timed lots, clearing, settling).
  useEffect(() => {
    const id = setInterval(() => void world.tick(), tickMs);
    return () => clearInterval(id);
  }, [world, tickMs]);

  const ctx: WorldContext = useMemo(
    () => ({
      api: world.api,
      coordination: world.store.coordination,
      imagesShared,
      resetAll: () => {
        world.store.dispose();
        clearSaved().then(
          () => setWorld(createWorld()),
          (error: unknown) => setCrash({ error }),
        );
      },
    }),
    [world, clearSaved, createWorld, imagesShared],
  );

  const theme = themeById(settings.theme);
  return (
    <ErrorBoundary onReset={ctx.resetAll}>
      {crash && <Rethrow error={crash.error} />}
      <WorldProvider value={ctx}>
        <IdentityProvider storage={identityStorage}>
          <div className="app" style={theme.vars as React.CSSProperties}>
            <Routed settings={settings} onSettings={setSettings} />
          </div>
        </IdentityProvider>
      </WorldProvider>
    </ErrorBoundary>
  );
}

function Routed({ settings, onSettings }: { readonly settings: UiSettings; readonly onSettings: (s: UiSettings) => void }) {
  const [route] = useRoute();
  const view = useAuctionView();
  const now = useApiNow(200);
  if (!view || now === null) return <p className="page muted">Loading…</p>;

  const auction = route.name === 'auction' || route.name === 'person' ? findAuction(view, route.auctionId) : null;
  if ((route.name === 'auction' || route.name === 'person') && !auction) {
    return (
      <Shell view={view} route={route} settings={settings} onSettings={onSettings}>
        <div className="page"><div className="card">That auction doesn’t exist in this browser. <a href="#home">Go home</a></div></div>
      </Shell>
    );
  }

  // The big screen is chrome-free.
  if (route.name === 'auction' && route.page === 'screen' && auction) {
    return (
      <HallScreen
        view={view}
        now={now}
        auction={auction}
        theme={themeById(settings.theme)}
        onTheme={(t) => onSettings({ ...settings, theme: t })}
        countdown={settings.countdown}
        onCountdown={(c) => onSettings({ ...settings, countdown: c })}
        settings={settings.hall}
        onSettings={(h) => onSettings({ ...settings, hall: h })}
      />
    );
  }

  const body = (() => {
    switch (route.name) {
      case 'home':
        return <HomeScreen view={view} />;
      case 'create':
        return <CreateAuctionScreen view={view} />;
      case 'pick-auction':
        return <PickAuctionScreen view={view} />;
      case 'not-found':
        return <div className="page"><div className="card">Nothing at “{route.hash}”. <a href="#home">Go home</a></div></div>;
      case 'person':
        return <PersonSettlementScreen view={view} auction={auction ?? fail('auction missing')} accountId={route.accountId} />;
      case 'auction': {
        const a = auction ?? fail('auction missing');
        switch (route.page) {
          case 'manage':
            return <ManageScreen view={view} auction={a} />;
          case 'list':
            return <ListItemScreen view={view} auction={a} />;
          case 'bid':
            return <BidderScreen view={view} now={now} auction={a} theme={themeById(settings.theme)} effect={settings.effect} countdown={settings.countdown} />;
          case 'auctioneer':
            return <AuctioneerScreen view={view} now={now} auction={a} />;
          case 'settlement':
            return <AuctionSettlementScreen view={view} auction={a} />;
          case 'screen':
            return fail('screen route handled above');
          default:
            return fail(`unknown page ${JSON.stringify(route.page satisfies never)}`);
        }
      }
      default:
        return fail(`unknown route ${JSON.stringify(route satisfies never)}`);
    }
  })();

  return <Shell view={view} route={route} settings={settings} onSettings={onSettings}>{body}</Shell>;
}

const TABS: readonly { readonly page: AuctionPage; readonly label: string }[] = [
  { page: 'manage', label: 'Manage' },
  { page: 'auctioneer', label: 'Auctioneer' },
  { page: 'bid', label: 'Bid' },
  { page: 'list', label: 'List an item' },
  { page: 'settlement', label: 'Settlement' },
];

function Shell({ view, route, settings, onSettings, children }: { readonly view: AuctionView; readonly route: Route; readonly settings: UiSettings; readonly onSettings: (s: UiSettings) => void; readonly children: ReactNode }) {
  const { accountId, setAccountId } = useIdentity();
  const me = accountId ? view.accounts.find((a) => a.id === accountId) ?? null : null;
  const auction = route.name === 'auction' || route.name === 'person' ? findAuction(view, route.auctionId) : null;
  const activePage = route.name === 'auction' ? route.page : route.name === 'person' ? 'settlement' : null;

  return (
    <>
      <header className="topbar">
        <a className="brand" href="#home">Village auctions</a>
        {auction && (
          <nav className="crumbs" aria-label={`${auction.title} pages`}>
            <span className="crumb-title">{auction.title}</span>
            {TABS.filter((t) => t.page !== 'list' || (auction.listingsOpen && auction.status !== 'ended')).map((t) => (
              <a key={t.page} href={auctionHref(auction.id, t.page)} aria-current={activePage === t.page ? 'page' : undefined}>{t.label}</a>
            ))}
            <a href={auctionHref(auction.id, 'screen')} target="_blank" rel="noreferrer">Big screen ↗</a>
          </nav>
        )}
        <div className="topbar-right">
          {me && (
            <span className="whoami">
              You: <b>{me.displayName}</b>{me.paddle !== null ? ` · Paddle ${me.paddle}` : ''} <button type="button" className="linklike" onClick={() => setAccountId(null)}>switch</button>
            </span>
          )}
          <details className="look">
            <summary>Look</summary>
            <div className="look-body">
              <label className="field-inline">Theme
                <select value={settings.theme} onChange={(e) => onSettings({ ...settings, theme: e.target.value as ThemeId })}>
                  {THEME_IDS.map((id) => <option key={id} value={id}>{THEMES[id].name}</option>)}
                </select>
              </label>
              <label className="field-inline">Lot effect
                <select value={settings.effect} onChange={(e) => onSettings({ ...settings, effect: e.target.value as Effect })}>
                  {EFFECTS.map((id) => <option key={id} value={id}>{id}</option>)}
                </select>
              </label>
              <label className="field-inline">Countdown
                <select value={settings.countdown} onChange={(e) => onSettings({ ...settings, countdown: e.target.value as CountdownStyle })}>
                  {COUNTDOWN_STYLES.map((id) => <option key={id} value={id}>{id}</option>)}
                </select>
              </label>
            </div>
          </details>
        </div>
      </header>
      <main className="main">{children}</main>
    </>
  );
}

/** Re-raises an async failure inside render so the error boundary shows it. */
function Rethrow({ error }: { readonly error: unknown }): never {
  throw error;
}

function fail(message: string): never {
  throw new Error(`bug: ${message}`);
}

class ErrorBoundary extends Component<{ readonly children: ReactNode; readonly onReset: () => void }, { readonly error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    if (this.state.error) {
      return (
        <div className="crash" role="alert">
          {`Something went wrong that the app did not expect.\n\n${this.state.error.message}\n\n`}
          <button type="button" onClick={() => window.location.reload()}>Reload</button>{' '}
          <button type="button" onClick={() => { this.props.onReset(); this.setState({ error: null }); }}>Clear saved demo data and reload</button>
        </div>
      );
    }
    return this.props.children;
  }
}
