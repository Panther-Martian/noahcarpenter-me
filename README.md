# noahcarpenter.me

Personal site and projects. Plain static HTML served by a Cloudflare **Worker**,
with two dynamic routes: the shared leaderboard and the shared countdown. No build step, no
dependencies — do not add a `package.json` unless you also configure the build,
or deploys break.

This is a Worker, not a Pages project. The Pages-only `functions/` directory
convention does **not** apply here; routes are wired explicitly in
`worker.js`. Configuration lives in `wrangler.jsonc`.

## Structure

- `wrangler.jsonc` — Worker config: entry point, assets directory, KV binding
- `worker.js` — entry point; routes `/api/scores` and `/api/countdown`, serves everything else from `public/`
- `src/scores.js` — leaderboard API handlers
- `src/countdown.js` — shared countdown API handlers
- `public/` — everything served as static files:
  - `index.html` — homepage: the current stuff, then buttons to the two menus
  - `projects.html` — Projects menu (the MTG tools)
  - `games.html` — Games menu (State Slam, State Race, Ranking Game)
  - `site.css` — shared styling for the homepage and the two menu pages
  - `404.html` — not-found page (self-contained, own styles)
  - `skull.webp` — header artwork
  - `favicon-32.png`, `favicon-192.png`, `apple-touch-icon.png` — site icons
  - `map-slam.html` — State Slam (tap each state, name it)
  - `list-race.html` — State Race (type all 50 from memory)
  - `collection-organizer.html` — MTG Card Organizer, "Analyze List" tab (the entry point)
  - `stack-organizer.html` — MTG Card Organizer, "Combine Multiple Lists" tab
  - `cardkingdom-tool.html` — MTG Card Organizer, "CardKingdom Tool" tab
  - `skull-cards.webp` — footer art on the three organizer tabs
  - `plant-maps.html` — Plant Maps (Back Yard / Front Yard)
  - `ranking-game.html` — Ranking Game (rank four drawn terms, lock, clear)
  - `countdown.html` — The Countdown (tap the jar, 35 down to 0, shared across devices)
  - `mayo.webp` — the jar, which is the Countdown's only button
  - `ck-binder-buylist.html` — Binder Buylist (search a binder against CK's buylist)
  - `game.css` — shared styling for both games
  - `game.js` — shared helpers, the name gate, the leaderboard client
  - `states.js` — state names + SVG paths (State Slam only, ~107KB)
  - `state-names.js` — just the 50 names (State Race only)
- `test/scores.test.mjs` — tests for the leaderboard API
- `test/countdown.test.mjs` — tests for the countdown API
- `test/worker.test.mjs` — tests for request routing

## The Countdown

One number, 35 down to 0, shared by every device rather than stored per
browser. It lives in the same KV namespace as the leaderboard under the key
`countdown:mayo`, so it needed no new binding.

Tapping the jar updates the screen straight away and sends the taps up in a
batch about 0.7s after the last one — KV allows roughly one write per second to
a single key, and tapping is faster than that. The page re-reads the shared
number whenever the tab regains focus, so a tap on the phone shows up on the
laptop. If the API can't be reached the page keeps counting in `localStorage`,
says so, and flushes the held taps once it's back.

### API

```
GET  /api/countdown                      -> { ok: true, left: 35, total: 35 }
POST /api/countdown  {"op":"tick"}       -> counts one off
POST /api/countdown  {"op":"tick","by":3}-> counts three off (floors at 0)
POST /api/countdown  {"op":"set","left":35} -> puts the number back
```

There is no reset button on the page on purpose. To correct the number:

```
curl -X POST https://noahcarpenter.me/api/countdown \
  -H 'Content-Type: application/json' -d '{"op":"set","left":35}'
```

Like the leaderboard, it's unauthenticated — anyone who finds the page can tap
the jar. That's the intent.

## The leaderboard

Scores are shared by everyone and live in a Workers KV namespace, one key per
game (`board:map-slam`, `board:list-race`), each holding the top 10.

### One-time setup

Both are already done. The namespace `noah-scores`
(id `6e18c86b2347477d8413da094cbd0eca`) exists, and the binding is declared in
`wrangler.jsonc`, so it is recreated on every deploy rather than depending on
dashboard state.

Until that binding exists the API returns `leaderboard-unconfigured` and the
games display "Leaderboard isn't switched on yet." They stay fully playable —
only the board is missing.

### API

```
GET  /api/scores?game=map-slam     -> { ok: true, rows: [...] }
POST /api/scores                   -> { ok: true, rows: [...] }
     body: { game, name, ms, score }   (score is State Slam only)
```

State Slam ranks by score descending, time breaking ties. State Race ranks by
time ascending, and only records a clean sweep of all 50.

Validation is deliberately light — this board is for friends. The server caps
name length, collapses whitespace, and range-checks the numbers so junk can't
corrupt the stored array, but it does not stop someone determined to POST a
fake score by hand.

Writes are read-modify-write against KV and are not atomic, so two people
finishing in the same instant could drop one entry. Fine at this scale.

### Tests

```bash
node test/scores.test.mjs
node test/countdown.test.mjs
node test/worker.test.mjs
```

There is deliberately no `package.json` and no lockfile. Cloudflare Pages
tries to install and build anything that looks like a Node project, and this
site has nothing to build — leave the build command empty and the output
directory `/`. The test loads the Function source directly so the repo can
stay zero-config.

Runs the API against an in-memory stand-in for KV — ordering, the top-10 cap,
name shaping, bad input, and the unconfigured case. No network, no deploy.

## Plant Maps

`plant-maps.html` is one self-contained page with in-page tabs for Back Yard
and Front Yard — not separate files, because both yards are the same UI over
different data.

Each yard declares a `layout`:

- `'rows'` (back yard) — a straight border, drawn as rows across a 25-column grid;
  plants are `{c, r, x, cell}` with `x` a percentage across the row.
- `'plan'` (front yard) — an overhead plan, because that bed is an L that turns
  and runs down at the right, which rows can't express. The yard carries a `bed`
  SVG path plus optional `structures` and `labels`, and plants are
  `{c, label, x, y, rad}` in the 880×470 viewBox.

Both render into the same legend, month filter, detail panel and care table;
markers are `.plant` (rows) or `.pmark` (plan), and `MARK` selects either.

Everything lives in two structures near the top of its script:

- `SPECIES` — one entry per plant kind: name, latin, group, water level, a
  12-slot `prune` array (`''` none, `'on'` main window, `'lite'` touch-up),
  and the when/how/watering text.
- `YARDS` — per yard: rows, and a `plants` array of `{c, r, x, cell, big}`
  where `x` is the percentage across the row.

The back yard came from a Back Border Plant Map artifact (40 plants, 16 kinds)
and the front yard from a Front Yard Bed Plan artifact (12 plants, 7 kinds);
both were checked against those artifacts' own legends. The front bed outline
was traced by eye from an aerial photo, so it is approximate — the shape is one
`bed` path string and is easy to adjust.

Lilac and Hosta appear in both yards and share a single `SPECIES` entry.

## Homepage layout

The project grid is split in two: the general projects first, then an
`<hr class="divider">` and the Magic tools below it. The divider is an unlabelled
thematic break, so every card title stays an `h2`.

## The card organizers

`collection-organizer.html`, `stack-organizer.html` and `ck-binder-buylist.html`
are self-contained single-file apps copied in from elsewhere. They have their own look and share
nothing with the rest of the site — no `game.css`, no `game.js`, no site
favicon. Leave them that way unless asked.

All three share the same page shell: a `.page` container (max-width 1200px,
padding 1.75rem 1.5rem), a flex `header` with a 1.15rem `h1`, the `.tabs` nav,
a centred 580px intro block (`#importScreen`, or `.intro` on Combine Multiple
Lists) and a `.footer-art` block at the bottom. Keep them in sync — they had
drifted apart twice already. Combine Multiple Lists keeps its content narrow
via an inner `.tool` wrapper rather than by shrinking the whole page.

`skull-cards.webp` has an opaque white background, so `.footer-art img` uses
`mix-blend-mode: multiply` to drop it against the off-white page. That works
because these three pages are light-only; if a dark mode is ever added, the
image needs a real alpha channel instead.

They are presented as one project, **MTG Card Organizer**, with "Analyze List"
as the entry point and a tab bar switching to "Combine Multiple Lists" and
"CardKingdom Tool". The filenames still say collection/stack; only the visible
labels changed. They stay two separate pages
because both define `#dropZone` and `#fileInput`; merging them into one
document would mean renaming ids and rewiring both scripts. The only edits to
either file are the tab CSS, the `<nav class="tabs">` block, and the title and
h1 — no app logic was touched.

Their runtime dependencies are Scryfall's public API
(`POST https://api.scryfall.com/cards/collection`) and, for the CardKingdom
tab, `https://api.cardkingdom.com/api/v2/pricelist`. CSVs are supplied by the
user at runtime; none are stored in this repo.

The games' `GAME` keys stay `map-slam` and `list-race`, and the page
filenames are unchanged — only the visible names became State Slam and State
Race. Renaming the keys would orphan every score already in KV.

`cardkingdom-tool.html` is a browser port of `ck_buylist_api.py`, not a copied
file. Card Kingdom's pricelist is CORS-enabled, so it runs client-side with no
proxy — but it is ~67 MB and 151k products, so the page caches it in the Cache
API for six hours (the same window the script used). A cold run takes ~20s; a
cached run ~1s. Cards are matched on Scryfall ID rather than name/edition, so
printings and foils line up exactly. EDHREC ranks come from Scryfall's batch
endpoint (only the user's cards) rather than the 140 MB oracle bulk file the
script downloaded.

## Adding a project

1. Drop the project's HTML file in `public/` (or a folder under it with its own `index.html`).
2. Add a card to a `<ul class="projects">` grid. The grid on `index.html` (above
   the divider) is the current stuff; everything else lives on `projects.html`
   or `games.html`, which the two buttons under the divider link to:

```html
<li>
  <a class="project" href="your-project.html">
    <h3>Project Name</h3>
  </a>
</li>
```

3. Commit and push. Cloudflare Pages deploys automatically.

The grid is `repeat(auto-fit, minmax(240px, 1fr))`, so cards reflow from one
column on a phone to two or three as you add them. A new menu page is a copy
of `games.html` with its own cards, plus a button in `<ul class="menus">` on
the homepage.

## Local preview

```bash
npx wrangler dev
```

That serves `public/` and the API together with a local KV. For static-only
checks without wrangler:

```bash
cd public && python3 -m http.server 4173
```

The leaderboard will report itself unavailable there, since `/api/scores` needs
the Worker.
