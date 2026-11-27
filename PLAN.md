# drawi — Plan of Action

A structured-thinking canvas for iPad and web, with an ink feel close to Apple Notes, and (in Phase 2) an AI assistant that tidies up, connects, and colours the board for you.

This plan covers the MVP and Phase 2 together, so that MVP decisions don't block AI features later.

---

## 1. Key decisions (TL;DR)

| Area | Decision | Why |
| --- | --- | --- |
| Platform | One web codebase (React + TypeScript), installed on iPad as a Home Screen web app (PWA). Capacitor App Store wrapper later. | Safari on iPadOS 18.2+ gives the web every Apple Pencil sample (`getCoalescedEvents`), predicted points (`getPredictedEvents`), pressure, tilt and hover, so a native app isn't needed for good ink. |
| Canvas engine | **tldraw SDK v5** for the editor (selection, transforms, text, arrows with bindings, images, undo, zoom), with **our own ink tool and ink shape** replacing tldraw's pen. | Saves months of editor work. tldraw also ships an **Agent Starter Kit** that maps directly onto Phase 2. The weak spot (pen feel) is the part we replace. |
| Engine independence | Ink pipeline, semantic graph model, layout and AI operations live in plain-TypeScript packages that don't import tldraw. A thin adapter connects them to tldraw. | Keeps the option open to swap engines if the hobby license ever becomes a problem (for example, if the app goes commercial). |
| Ink | Coalesced samples → One Euro filter (applied in *screen* pixels) → `perfect-freehand` outline. The live stroke draws on a separate overlay canvas with a predicted tail; on pen-up the stroke is refit and committed as a shape. | This is the proven recipe for Apple Notes-like smoothing on the web. Filtering in screen space keeps small handwriting crisp at any zoom, fixing the tldraw issue where a quick "m" collapses into a line. |
| Accounts | **Supabase Auth**: Google sign-in (PKCE, full-page redirect, never a popup), plus email one-time code as a fallback. | Popups break inside an installed iPad web app (separate storage from Safari). A one-time code works everywhere. |
| Cloud sync | **Supabase Postgres + Realtime**: per-record sync of tldraw records, with IndexedDB as the offline cache. Images go to Supabase Storage. | One person on several devices doesn't need a dedicated multiplayer server. Upgrade path: tldraw sync on Cloudflare Durable Objects when live collaboration is wanted. |
| AI (Phase 2) | "AI decides the meaning, algorithms do the geometry." The LLM returns structured intents (groups, relations, categories); **ELK.js** handles layout and **libavoid** routes arrows. Everything is previewed and undoable in one step. | LLMs are bad at pixel coordinates and good at meaning. Deterministic layout gives stable, repeatable cleanups. |
| AI backend | Supabase Edge Function proxying to Anthropic (Claude), authenticated with the user's Supabase token. | API keys stay server-side, it reuses the same auth, and it supports streaming. |

### License note

tldraw is free in development. In production it needs a license key. The **hobby license** is free, non-commercial, reviewed per request, and requires the "made with tldraw" watermark on the canvas. Apply for it during Milestone 0. If drawi ever becomes commercial, the options are a paid tldraw license or replacing the engine adapter (see §3.3).

---

## 2. Architecture overview

```mermaid
flowchart LR
  subgraph Client["Web app (iPad PWA / desktop browser)"]
    UI["App shell<br/>boards list, settings, toolbar"]
    TL["tldraw Editor<br/>select, move, text, arrows, images"]
    INK["Ink engine<br/>(packages/ink)"]
    MODEL["Canvas semantic model<br/>(packages/canvas-model)"]
    LAYOUT["Layout + routing worker<br/>ELK.js + libavoid (WASM)"]
    SYNC["Sync engine<br/>(packages/sync)"]
    IDB[("IndexedDB<br/>local cache + outbox")]
  end

  subgraph Supabase
    AUTH["Auth<br/>Google + email code"]
    PG[("Postgres<br/>boards, board_records")]
    RT["Realtime<br/>row changes"]
    ST[("Storage<br/>images")]
    EF["Edge Function<br/>AI proxy"]
  end

  LLM["Anthropic Claude"]

  UI --> TL
  INK --> TL
  TL <--> MODEL
  MODEL <--> LAYOUT
  TL <--> SYNC
  SYNC <--> IDB
  SYNC <--> PG
  RT --> SYNC
  TL -- images --> ST
  UI --> AUTH
  MODEL -- "Phase 2" --> EF --> LLM
```

### 2.1 Tech stack

- **App:** Vite, React, TypeScript (strict), tldraw v5.x
- **App shell UI:** tldraw UI trimmed to the MVP tools through component overrides; Radix/shadcn for the boards list, settings and sign-in
- **State:** Zustand for app state; TanStack Query for board lists and metadata
- **Routing:** React Router (`/`, `/b/:boardId`, `/auth/callback`)
- **PWA:** `vite-plugin-pwa` (Workbox) to precache the app shell and self-hosted fonts so the app opens offline
- **Backend:** Supabase (Auth, Postgres with Row Level Security, Realtime, Storage, Edge Functions)
- **Hosting:** Cloudflare Pages or Vercel (static SPA)
- **Testing:** Vitest for ink filters, the sync merge logic and layout; Playwright with the **WebKit** project for Safari behaviour; a manual checklist on a real iPad for ink feel
- **Later:** Capacitor (iPadOS App Store build), Sentry

### 2.2 Repository layout (npm workspaces)

```
drawi/
├─ apps/
│  └─ web/                     # Vite React app: shell, tldraw wiring, PWA
│     └─ src/
│        ├─ editor/            # tldraw config: tools, shapes, theme, UI overrides
│        │  ├─ ink/            # InkTool, InkShapeUtil, overlay canvas
│        │  ├─ arrows/         # quick-connect overlay + commands
│        │  └─ adapter/        # tldraw <-> canvas-model conversion
│        ├─ boards/            # board list, create/rename/delete
│        ├─ auth/
│        └─ ai/                # Phase 2: assistant UI, preview layer
├─ packages/
│  ├─ ink/                     # pure TS: filters, smoothing, refit, encoding
│  ├─ canvas-model/            # pure TS: semantic graph, CanvasOp schema (zod)
│  ├─ layout/                  # ELK + libavoid, run in a Web Worker
│  └─ sync/                    # Supabase record sync, outbox, conflict rules
└─ supabase/
   ├─ migrations/              # SQL schema + RLS
   └─ functions/ai/            # Phase 2 Edge Function
```

Packages under `packages/` must **never import tldraw**. That rule is what keeps the engine swappable.

---

## 3. MVP

### 3.1 Feature scope

From `PURPOSE.md`, plus one recommended addition:

| Tool | MVP behaviour |
| --- | --- |
| **Select / move** | tldraw select tool: tap, lasso/marquee, move, resize, rotate, duplicate, align/distribute, grouping. Finger pans and zooms; the Pencil selects when the select tool is active. |
| **Pen** | Custom ink tool (see §3.2): pressure-aware, smoothed, low-latency, with a few colours and three widths. |
| **Eraser** | Whole-stroke eraser through tldraw's eraser tool working on our ink shape's geometry. Partial (pixel-like) erasing is a later improvement. |
| **Text** | tldraw text shape with exactly **3 fonts**: *Fancy* (Caveat), *Corporate* (Inter), *Technical* (JetBrains Mono). They re-skin tldraw's built-in `draw`, `sans` and `mono` slots, and `serif` is removed. Custom font keys aren't possible yet because tldraw's font style validator only accepts the four built-in values. Known gap: tldraw issue [#11552](https://github.com/tldraw/tldraw/issues/11552), where SVG/PNG exports embed tldraw's original fonts. Font files are self-hosted so they work offline. |
| **Arrow generator** | tldraw arrow tool with **bindings** (arrows stay attached when shapes move), defaulting to elbow arrows. Plus "quick connect": (a) select A, then B, then tap **Connect** (or press `C`) to create a bound arrow from A to B; (b) drag from a small handle on a selected shape's edge to another shape. |
| **Image upload** | Drop, paste, toolbar button, or the iPad Files/Photos picker. Images are downscaled client-side (max ~2048 px) and uploaded to Supabase Storage through a custom `TLAssetStore`. |
| **Card** *(recommended addition)* | A box with a text label (tldraw's rectangle geo shape with a label). Your Phase 2 sketch is all about cards and connections, so cards should exist from day one as structured nodes. |

Also in the MVP: undo/redo (two-finger tap and three-finger tap on iPad), zoom to fit, PNG/SVG export, board list with titles and thumbnails, dark mode, and an ink-smoothing slider in settings.

### 3.2 Ink engine (the differentiator)

Goal: writing small text quickly with the Pencil should look like Apple Notes, not jagged or "streamlined away".

**Input capture.** During a stroke, `InkTool` (a tldraw `StateNode`) attaches its own `pointermove` listener on `window` in the capture phase. For each event it reads `getCoalescedEvents()` (all 240 Hz Pencil samples) and `getPredictedEvents()`, keeping x, y, pressure and timestamp. Points are converted with `editor.screenToPage`. This is required, not just preferred: tldraw 5.6 deliberately skips coalesced events on iOS (`!tlenv.isIos && …` in `useCanvasEvents.ts`), so its own draw tool only sees roughly one sample per frame from the Pencil. That is the likely root cause of the rough iPad ink.

**Pipeline:**

1. **Deduplicate** samples closer than ~0.5 screen px.
2. **Stabilise** with a One Euro filter in **screen space** (`minCutoff` and `beta` driven by the smoothing slider). It smooths slow, careful movement and stays responsive on fast flicks.
3. **Live render** on an overlay `<canvas>` above the tldraw canvas, sized to device pixel ratio: run `perfect-freehand` `getStroke(points, { simulatePressure: false, last: false, streamline: low })`, then draw the predicted points as a temporary tail that is replaced on the next frame. Use the `desynchronized` context hint where supported (Chromium); Safari ignores it harmlessly.
4. **Commit** on pen-up: a light refit (Ramer–Douglas–Peucker plus centripetal Catmull-Rom resample), then create one `ink` shape and clear the overlay in the same frame so nothing flickers.
5. **Store** points relative to the shape origin as delta-encoded Float32 `[x, y, pressure]`, base64-encoded in `props.points`, alongside `color`, `size`, `isPen`, and a stroke start time (useful later for handwriting grouping and recognition).
6. **Render committed strokes** in `InkShapeUtil` as an SVG path from `perfect-freehand` (`last: true`, pressure thinning, end taper), memoised per shape revision. `getGeometry` returns a polyline so the eraser, selection and hit-testing work.

**iPad input rules:**

- **Pencil draws, fingers navigate.** Once a pen pointer is seen, touch input only pans and zooms (tldraw's pen mode, forced on).
- Use `touch-action: none` on the canvas and `-webkit-touch-callout: none` / `user-select: none` on the app to block the iOS magnifier, text-selection callouts and double-tap zoom.
- Pencil hover (on supported iPads) shows a brush preview dot.
- Pencil double-tap and squeeze are **not exposed to the web**. They come with the Capacitor build (Phase 3).

**Validation (Milestone 0 spike):** on a real iPad, write the same paragraph in Apple Notes, tldraw.com and the drawi spike. Compare readability of small text, perceived latency, and line quality at 50%, 100% and 300% zoom. Don't build the rest of the app until the ink is clearly better than tldraw.com.

### 3.3 Engine independence layer

`packages/canvas-model` defines our own vocabulary:

```ts
type NodeKind = 'card' | 'text' | 'image' | 'ink-cluster' | 'frame'
interface CanvasNode { id: string; kind: NodeKind; bounds: Box; text?: string; color?: string; groupId?: string }
interface CanvasEdge { id: string; from: string; to: string; label?: string }
interface CanvasGraph { nodes: CanvasNode[]; edges: CanvasEdge[] }

type CanvasOp =
  | { op: 'create'; node: Omit<CanvasNode, 'id'> & { tempId: string } }
  | { op: 'move'; id: string; to: Point }
  | { op: 'resize'; id: string; size: Size }
  | { op: 'style'; id: string; color?: string; font?: FontKey }
  | { op: 'connect'; from: string; to: string; label?: string; route?: Point[] }
  | { op: 'delete'; id: string }
```

`apps/web/src/editor/adapter` contains only `tldrawToGraph(editor, shapeIds)` and `applyOps(editor, ops)`, which applies ops inside `editor.run` behind a single history mark so a whole AI action undoes in one step. The ink pipeline, layout and every AI feature talk only to this model.

### 3.4 Data model and cloud sync (Supabase)

**Auth**

- Supabase Auth with the Google provider, using the PKCE flow and **full-page redirect** (`signInWithOAuth({ provider: 'google', options: { redirectTo: origin + '/auth/callback' } })`). Never use a popup. In an installed iPad web app a popup opens real Safari, which has separate storage, so the session never comes back.
- Email **one-time code** (6 digits, `signInWithOtp`) as a fallback that works in any container.
- **Device check in Milestone 0:** Google sign-in inside the installed PWA on your iPad. Google blocks sign-in from embedded web views, and reports disagree on whether Home Screen apps are affected on current iPadOS.
- Capacitor phase: native Google sign-in with `signInWithIdToken`, plus Sign in with Apple (App Store review expects a privacy-focused login option alongside Google).

**Schema** (sketch):

```sql
create table boards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users on delete cascade,
  title text not null default 'Untitled',
  tl_schema jsonb not null,            -- editor.store.schema.serialize()
  thumbnail_path text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  deleted_at timestamptz
);

create table board_records (
  board_id uuid not null references boards on delete cascade,
  id text not null,                    -- tldraw record id, e.g. 'shape:abc'
  type_name text not null,             -- 'shape' | 'binding' | 'asset' | 'page' | ...
  data jsonb,                          -- null when deleted
  deleted boolean not null default false,
  client_id text not null,             -- device/tab that wrote it, used to skip echoes
  updated_at timestamptz not null default now(),
  primary key (board_id, id)
);
create index on board_records (board_id, updated_at);
-- RLS: allow only when boards.owner_id = auth.uid() (boards directly, board_records via a join)
```

**Sync algorithm** (`packages/sync`):

- **Local first.** Each board's tldraw store persists to IndexedDB (`persistenceKey = board id`), so the app opens and works offline.
- **Push.** `editor.store.listen(fn, { source: 'user', scope: 'document' })` collects changed record ids into a persisted **outbox**. Every ~500 ms it flushes them through one RPC, `push_records(board_id, upserts, deletes, client_id)`, which sets `updated_at = now()` on the server. Shapes still being drawn (`isComplete = false`) are skipped until finished.
- **Pull.** On open and on reconnect, select rows with `updated_at > last_pulled_at` (a cursor stored per board in IndexedDB).
- **Live.** Subscribe to Supabase Realtime row changes on `board_records` for the open board. Ignore rows with your own `client_id`, and apply the rest with `editor.store.mergeRemoteChanges` (they don't enter undo history or echo back).
- **Conflicts.** Last writer wins per record, by server timestamp. That's fine for one person on two devices, and ink shapes never change after they're committed.
- **Schema upgrades.** When records come from an older tldraw schema, load them through a snapshot with `boards.tl_schema` so tldraw's migrations run.
- **Session state** (camera, selection, current tool) never syncs; it stays per device.

**Images:** a private Storage bucket at `boards/{user_id}/{board_id}/{asset_id}` with RLS on the path. `TLAssetStore.upload` puts the file there and returns a `storage://` style key. `resolve` turns that into a cached signed URL, and can return a smaller rendition when zoomed out.

**Upgrade path to live collaboration:** run tldraw sync (`TLSocketRoom`) in Cloudflare Durable Objects, verify the Supabase access token in the Worker against the project's JWKS (`jose`), seed each room from `board_records`, and keep Supabase for auth and the boards list.

### 3.5 Milestones

Rough estimates for one person working evenings and weekends.

**Status (Nov 27, 2026):** M1 is done, and M2 is done in code with on-device tuning still pending. From M3, the 3 fonts, cards and quick connect are built; image upload works locally through tldraw's built-in IndexedDB storage. M4 is built and deployed: migrations and access rules are live (verified with a rolled-back two-user test), and the app has sign-in, a boards list, offline-first record sync and Storage-backed images. Still open for M4: the Google OAuth client, two-device sync checks, and custom SMTP so sign-in emails can carry a code. Remaining from M0: the real-iPad ink comparison, the Google sign-in device check, and the hobby license request.

| # | Milestone | Done when |
| --- | --- | --- |
| **M0** | **Spikes** (~1 wk) | Ink spike on a real iPad beats tldraw.com for small handwriting; Google sign-in works in the installed PWA (or the fallback is chosen); tldraw hobby license applied for. |
| **M1** | **Foundation** (~1 wk) | Monorepo; Vite + React + tldraw with a trimmed toolbar; 3-font theme; PWA manifest and offline shell; deployed to Cloudflare Pages; installable on iPad. |
| **M2** | **Ink engine** (~2 wk) | `InkTool` + `InkShapeUtil`, overlay live rendering, eraser, pen mode, smoothing slider; unit tests for filters and encoding; 2,000 strokes on a board stay smooth. |
| **M3** | **Structure tools** (~1–2 wk) | Text (3 fonts), cards, bound arrows with quick connect, image upload (local first), PNG/SVG export. |
| **M4** | **Accounts + sync** (~2 wk) | Supabase project, migrations and RLS; Google + email-code sign-in; boards list; record sync with offline outbox; Storage-backed images; edits on iPad show up on the web within ~1 s. |
| **M5** | **Polish + dogfood** (~1–2 wk) | iPad gestures (undo/redo taps), thumbnails, dark mode, Playwright WebKit tests, on-device checklist; you use it daily for 2 weeks. |

### 3.6 Groundwork for Phase 2 already in the MVP

- [ ] Arrows are always **bound** to shapes when they touch one, so the graph is explicit rather than guessed.
- [ ] Cards exist as structured nodes, not drawn rectangles.
- [ ] Every shape has `meta: { createdBy: 'user' | 'ai', aiTag?: string, groupId?: string }`.
- [ ] Ink points keep pressure and stroke timing, ready for handwriting grouping and recognition.
- [ ] `canvas-model` + adapter + `applyOps` with single-undo exist and are tested, even before AI uses them.
- [ ] The layout Web Worker is set up (ELK first) so "Tidy" can ship as a non-AI feature early.
- [ ] Supabase Auth tokens are ready to authenticate the AI Edge Function.

---

## 4. Phase 2: AI assistant

### 4.1 Principle

**The LLM decides meaning; deterministic code decides geometry.** The model gets compact structured context (the semantic graph for the selection or viewport, plus a screenshot when visual understanding matters) and returns **structured intents** validated with zod: groups, relationships, categories, labels, diagram structure. Layout (ELK.js), routing (libavoid-js) and styling are computed locally. The result shows as a **preview** (ghost shapes) that the user accepts or discards; accepting applies everything as one undoable step with an animated transition.

Several cleanup features need **no LLM at all**, so they ship first: they're fast, free, offline and predictable.

### 4.2 Features (from `ai-integration.png`)

| Feature | How it works | LLM? |
| --- | --- | --- |
| **AI assistant that pops up** | A floating bar near the current selection (long-press, a toolbar sparkle, or Pencil double-tap in the Capacitor build) offering context-specific actions plus a free-text prompt. A side panel shows the chat history. | For free-text requests |
| **Arrange tables or text of flows into diagrams** | Selected text, a markdown table, or handwriting (read from a screenshot by a vision model) goes to the LLM, which returns `{ direction, nodes: [{tempId, label, kind}], edges: [{from, to, label}] }`. ELK layered layout places it, and the app creates cards and elbow arrows next to the source. | Yes |
| **Tidy or rearrange the cards** | Pull the graph from the selection. If it has arrows: ELK layered layout in the dominant existing direction, keeping current order so the result feels familiar. If not: grid or rect-packing that preserves reading order, with equal spacing and alignment. Optional "group by topic" asks the LLM for clusters, then lays out each cluster. | Optional |
| **Clean up plotted connections** | Rebind dangling arrow ends to the nearest shape, drop duplicates, pick better attachment sides, and route around shapes with libavoid (orthogonal) in a Web Worker. Use tldraw elbow arrows first; switch to a custom routed-arrow shape with stored bend points if needed. | No |
| **Context-aware colour up** | The LLM sorts nodes into at most 6 meaningful categories (e.g. problem / idea / action / risk, or by topic) and returns `{ category, nodeIds }`, which maps onto the theme palette. A deterministic option colours by branch or depth of the connection graph. | Optional |
| **One-click cleanup of the viewport** | Runs on everything in the viewport: tidy layout, then connection cleanup, then size and font consistency, then optional colour-up. One animated transition, one undo. | Optional |
| **Auto-plot arrows** (from `PURPOSE.md`) | The LLM suggests relationships among selected cards; they appear as ghost arrows to accept individually or all at once. | Yes |

### 4.3 AI architecture

- **Client** (`apps/web/src/ai`): assistant UI, context builder (`tldrawToGraph` + optional screenshot via tldraw image export), preview layer, and `applyOps`. For open-ended requests ("turn this brainstorm into a roadmap"), adopt patterns from the **tldraw Agent Starter Kit**: prompt parts, action utilities, a capped loop that looks at the canvas, acts and checks the result.
- **Server:** Supabase Edge Function `ai` that checks the Supabase token, enforces a per-user rate limit, calls Claude with tool and structured-output schemas, and streams the response. The API key never reaches the client.
- **Costs and latency:** send the semantic graph instead of raw tldraw JSON; screenshots only for handwriting or visual tasks; cache results by (graph hash, action).

### 4.4 Phase 2 milestones

| # | Milestone | Done when |
| --- | --- | --- |
| **P2.0** | AI infrastructure | Edge Function proxy, context builder, zod-validated op schema, preview and single-undo, assistant pop-up UI. |
| **P2.1** | Deterministic cleanup (no LLM) | Tidy cards, clean up connections, one-click viewport cleanup (without colour). |
| **P2.2** | LLM features | Text/table to diagram, context-aware colour, auto-plot arrows, handwriting to text card. |
| **P2.3** | Agent mode | Free-form requests through an agent loop based on the starter kit patterns. |

---

## 5. Phase 3 (optional, later)

- **Capacitor iPadOS app:** App Store distribution, Pencil double-tap and squeeze (`UIPencilInteraction`) through a small native plugin, native Google and Apple sign-in, and SQLite or file-backed local storage (web view storage can be cleared under disk pressure).
- **Native ink bridge,** only if web latency still falls short: the web layer decides "this touch draws", and a native PencilKit/Metal layer renders the live stroke and returns the points.
- **Live collaboration:** tldraw sync on Cloudflare Durable Objects (see §3.4).
- Partial eraser, shape recognition (rough rectangle drawn in ink becomes a card), handwriting search.

---

## 6. Risks and open questions

| Risk | Mitigation |
| --- | --- |
| Hobby license is discretionary, shows a watermark, and forbids commercial use | Apply in M0. Keep engine-independent packages. Revisit if you plan to charge for drawi. |
| Google sign-in blocked inside the installed iPad PWA | Full-page redirect only; email one-time code fallback; native sign-in in the Capacitor build. |
| Web ink latency is still noticeably worse than Apple Notes | Overlay canvas plus predicted points; M0 go/no-go; native ink bridge in Phase 3. |
| Storage eviction on iPad | Installed web apps are exempt from Safari's 7-day eviction; call `navigator.storage.persist()`; cloud sync is the real backup. |
| tldraw major-version changes (v5 already broke theme and font APIs) | Pin the version; keep tldraw-specific code inside `apps/web/src/editor`; upgrade on purpose. |
| Realtime row-change volume during heavy drawing | Push only completed strokes, batch every ~500 ms; move to tldraw sync if it ever becomes a bottleneck. |

**Open questions for you:**

1. Is drawi ever meant to be commercial? This decides between keeping tldraw (hobby, then paid license) and planning an engine swap.
2. Should "arrow generator" mean more than quick-connect in the MVP (for example, suggesting arrows from proximity), or is that Phase 2's auto-plot?
3. Should multiple pages per board or frames (sections) be in the MVP?

---

## 7. Sources

- tldraw licensing: [license keys](https://tldraw.dev/sdk-features/license-key), [hobby license](https://tldraw.dev/get-a-license/hobby)
- tldraw pen smoothing complaints: [#1376](https://github.com/tldraw/tldraw/issues/1376), [obsidian-plugin#89](https://github.com/tldraw/obsidian-plugin/issues/89); [coalesced events PR #5898](https://github.com/tldraw/tldraw/pull/5898)
- tldraw v5 customisation: [v5.0.0 release](https://tldraw.dev/releases/v5.0.0), [custom theme and fonts](https://tldraw.dev/examples/custom-theme), [font override issue #11552](https://github.com/tldraw/tldraw/issues/11552), [custom tools](https://tldraw.dev/examples/tool-with-child-states), [assets](https://tldraw.dev/sdk-features/assets)
- tldraw persistence and sync: [persistence](https://tldraw.dev/sdk-features/persistence), [collaboration / custom sync](https://tldraw.dev/sdk-features/collaboration), [tldraw sync](https://tldraw.dev/docs/sync)
- tldraw AI: [Agent Starter Kit](https://tldraw.dev/starter-kits/agent), [Harnessing the agents](https://tldraw.dev/blog/harnessing-the-agents)
- Safari Pencil input: [WebKit features in Safari 18.2](https://webkit.org/blog/16301/webkit-features-in-safari-18-2/), [caniuse getPredictedEvents](https://caniuse.com/mdn-api_pointerevent_getpredictedevents)
- Ink techniques: [perfect-freehand](https://github.com/steveruizok/perfect-freehand), [stroke-stabilizer (One Euro filter)](https://github.com/usapopopooon/stroke-stabilizer), [desynchronized canvas](https://developer.chrome.com/blog/desynchronized)
- iPad PWA storage: [Home Screen storage isolation](https://openpwa.net/reference/storage/home-screen-storage-isolation/), [Capacitor storage caveats](https://capacitorjs.com/docs/guides/storage)
- Auth: [Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), [PKCE flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow), [Supabase JWT verification](https://supabase.com/docs/guides/auth/jwts), [Google OAuth in iOS Home Screen apps](https://www.iloveblogs.blog/post/google-as-an-auth-provider-doesnt-work-on-ios-saved-to-homescreen)
- Layout and routing: [elkjs](https://github.com/kieler/elkjs), [elkjs-libavoid](https://github.com/MrMint/elkjs-libavoid)
