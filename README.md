# Village auctions: working prototype

A [clickable prototype](https://aaronp.github.io/auction/) of the village auction running against a **typed API with an in-memory
implementation**. The API is built to be swapped for the mychain.dev Digital Settlement service.

```bash
make dev                  # bun install + http://localhost:5173
make test                 # domain, API, store, view and route tests (Vitest)
make typecheck            # tsc
make build                # static site in dist/
bun run build:single      # one self-contained dist/index.html
```

CI (`.github/workflows/ci.yml`) typechecks, tests and builds every push and PR, and deploys `dist/` to
GitHub Pages on pushes to `main`/`master`.

## Pages (hash URLs, shareable)

| URL | Who | What |
|---|---|---|
| `#home` | anyone | Landing page: **Run an auction** / **List an item**, plus all auctions |
| `#create` | organiser | New auction: schedule, default lot mode, clock, soft close, where the money goes |
| `#list` → `#auc-1-list` | donor | Pick an auction, list items, follow their review |
| `#auc-1-manage` | organiser | Links for the night, review items, running order (↑↓), per-lot mode, clock, opening bid, hidden reserve, details and rules, start |
| `#auc-1-auctioneer` | auctioneer | On the block (bids, reserve status, clock or Going once / Going twice / Sold or Pass), next up, running sheet, end; seeded demo rivals |
| `#auc-1-screen` | the room | Big screen with no controls: spotlights, countdown styles, calls, "next up", results. Shows paddles only and never the reserve amount |
| `#auc-1-bid` | bidder | Get a paddle, bid on the live lot, browse all lots, see what you won, approve check-in |
| `#auc-1-settlement` | organiser | Totals, every sale with who owes what and its receipt, every person, everything not sold |
| `#auc-1-settlement-<account>` | anyone | One person's statement: won (progress + check-in), listed (outcome + check-in panel), money |

**Tabs share one auction.** The in-memory ledger is kept in `localStorage`, and the `storage` event
tells other tabs when it changes. Writes are serialised with Web Locks, so you can put the big
screen on one window and bid from others in the same browser. Each tab keeps its own
"who am I" in `sessionStorage`, so two windows can be two different bidders.
Phones on other devices need a real back end.

Try it: **Load the Eyam demo** on the home page → Manage → Start → open Big screen, two Bid tabs and
the Auctioneer view. The afternoon tea is a manual lot with a 25-credit reserve.

## Architecture

```
src/
  api/                 THE CONTRACT: what any back end must implement
    schemas.ts         TypeBox schemas, every field documented (what + why), DSD ↔ UX vocabulary, personas
    AuctionApi.ts      async interface: queries, commands (each names who acts), subscribe()
    errors.ts          ApiError codes the UI maps to copy
  domain/ledger.ts     pure rules: (state, input, at) → state. No clock, no I/O. Plain-JSON state.
  inMemory/
    store.ts           LedgerStore: memory (tests) | browser (localStorage + storage events + Web Locks)
    createInMemoryAuctionApi.ts   AuctionApi over ledger + store; injected Clock; tick() from the edge
    *.test.ts          lifecycle, rules, roles, determinism, cross-tab sharing
  demo/eyam.ts         demo accounts and lots, seeded rivals, all through the public API
  ui/
    routes.ts          hash routes (tested round-trip)
    view.ts            read model + pure selectors (tested)
    screens/           one file per page above
    gl/                WebGL runner + shaders (lot flow, hall spotlights)
  main.tsx             the edge: picks real clock and storage, mounts the app
```

### How DSD steps map to the API

| Step | API | Records |
|---|---|---|
| Register & issue | `createAuction`, `submitLot`, `reviewLot({decision:'accept'})` | `Auction`, `Lot`, `Instrument` (issuer = donor, `issueCap`), holding issued to the organiser, or to the donor if proceeds go to sellers |
| Arrange | `updateLotSettings`, `reorderLots`, `updateAuction` | lot `settings` (mode, clock, opening bid, reserve), `lotOrder` |
| Execute | `startAuction`, `openNextSale`, `placeBid`, `callSale`, `hammerSale` (timed lots close at `endsAt`) | `Sale`, `Bid`; `Trade` + `evidence` if sold, `passReason` if not |
| Clear | automatic after close | trade `cleared`, two linked `Obligation`s, reserved unit + credits |
| Settle | automatic | both transfers at once, obligations `discharged`, `Receipt` → trade |
| Redeem | `requestCheckIn`, `respondCheckIn` | `CheckIn`, instrument `redeemed` +1 |
| Close | `endAuction` | units never offered are `withdrawn` |

### Lot pictures

Donors add up to 3 pictures per item by choosing files, dragging them onto the form, or pasting a screenshot.
The browser resizes each one to a 1600px long edge and re-encodes it as a JPEG under 2 MB, then calls
`uploadImage`. The returned ids go in `LotTerms.imageIds`, and the first one is the cover. Ids are content
hashes (`img-…`), so the same picture uploaded twice gets the same id and no coordination is needed.

- **Bidders** swipe through the pictures, or use the arrows, dots and arrow keys. Thumbnails appear in
  the catalogue, the running order, review, the auctioneer's view and "next up".
- **The big screen** crossfades through them (Screen settings → *Pictures change*: never / 4 / 6 / 10 s).
  The current picture is worked out from the lot's elapsed time, so two projectors always agree.
- **Storage:** image bytes are kept out of the ledger, in an `ImageStore`. The in-memory version uses
  IndexedDB, shared across tabs, and falls back to memory with a visible note where IndexedDB is
  blocked. A real back end implements `uploadImage` and `getImageUrl`, returning e.g. a CDN URL.

### Personas and permissions

The UI asks "who are you?" but does no sign-in, as agreed for now. Every command still names who
acts (`by`, `donorId`, `bidderId`). The ledger checks roles: only an auction's own organiser can
manage or run it, only donors list items, only villagers bid, only the issuer checks people in,
and only the holder approves. A real back end can take the actor from the session, and the rules
are already in place. The `reserve` field is marked organiser-only, and a permissioned
implementation should redact it for other personas.

### Swapping in mychain.dev

Implement `AuctionApi` and change `createWorld` in `main.tsx`. Contract notes are at the top of
`AuctionApi.ts`. In-memory `tick()` and `settlementStepMs` stand in for progress on the chain side.

### Not built yet

- Passing an item on before its transfer cutoff (the date is recorded, but there is no transfer command).
- Checking the use-by date at check-in.
- Starting automatically at the scheduled time (start is a deliberate tap).
- QR code / short link for bidders (shown as `[auction link]`).
- Editing or withdrawing a listing after it's submitted (a returned item is listed again).
