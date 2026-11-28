# PartnerScope

PartnerScope is a **read-only** research workspace for finding and comparing DeFi protocols as partnership candidates. It keeps a sourced, timestamped record of every metric, explains its deterministic Partner Score, and never signs a transaction or sends a message.

Phases 1–5 are implemented: catalog discovery, explainable profiles and scoring, read-only onchain reports, compare/pipeline/export/manual CSV, and local alerts with an optional narrative-only AI summary.

## Quick start

Requirements: Node.js 20+ and npm. No wallet and no API key are required to start.

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. The app starts on all interfaces (`0.0.0.0`) so it can also be reached from another device on your network.

On a fresh database, open **Discover** and choose **Sync now** (or run `npm run sync` in another terminal). The first catalog sync takes about a minute. Until then, the app shows an explicit “No catalog data yet” state rather than invented numbers.

## Common commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Creates/migrates SQLite and starts the app with hot reload. |
| `npm run sync` | Refreshes DefiLlama protocol, fee, DEX and stablecoin catalogs. |
| `npm test` | Runs the deterministic Vitest suite. |
| `npm run typecheck` | Checks TypeScript without emitting files. |
| `npm run build` | Creates a production build; `npm start` serves it. |

## What you can do

- **Discover** — search and sort protocols by TVL, 7-day change, fees and DEX volume. Unknown values always sort last and display as `unknown`.
- **Protocol** — open a sourced report with TVL history, score evidence, provenance and a compare shortcut.
- **Onchain** — create a read-only report for a contract address using Etherscan V2 and RPC/viem. Missing configuration becomes a visible warning, never a guessed value.
- **Compare** — score up to four protocols side by side with the same engine used by Discover.
- **Pipeline / My Protocol** — keep local workflow labels, notes and an editable Plether-style scoring profile. Profiles stay in this browser and can be exported/imported as JSON.
- **Alerts / Export** — review deterministic local alerts and generate CSV, Markdown or JSON snapshots in your browser.

## Data correctness rules

- Source records come from documented adapters (DefiLlama, Etherscan V2, RPC/viem, GitHub, manual CSV). No endpoint is guessed.
- Every metric keeps `source`, `sourceUrl`, `observedAt`, `chain`, and a nullable `blockNumber`.
- Missing values stay `NULL` and render as `unknown`. A real zero is only stored when the source actually returns zero.
- Stablecoin USD value is calculated only when a numeric circulating amount **and** a numeric price are available.
- Fees and DEX volume attach by exact DefiLlama id, so similarly named child or aggregate rows cannot borrow another protocol's metrics. Failed or stale sources surface as warnings; cached stale data is labeled.
- Protocol marks come from DefiLlama’s `/icons/protocols/{slug}` CDN; stablecoin marks come from its `/icons/pegged/{slug}` CDN using the official stablecoin slug map. If an image is missing or blocked, the app shows the protocol’s initial instead of a broken image or a made-up mark.
- The AI summary is off by default. When enabled, it is narrative-only, receives no scores or numeric values, and cannot change ranking or evidence.

## Optional configuration

Copy `.env.example` to `.env.local` and fill in only what you need. Keys are server-side only; never use a `NEXT_PUBLIC_` prefix for them.

| Variable | Purpose |
| --- | --- |
| `DEFILLAMA_API_KEY` | Routes every DefiLlama request through the documented Pro host. Optional. |
| `ETHERSCAN_API_KEY` | Enables Etherscan V2 explorer calls and from-block lookup. Optional. |
| `GITHUB_TOKEN` | Raises GitHub REST rate limits. Optional. |
| `RPC_ETHEREUM`, `RPC_ARBITRUM`, `RPC_BASE`, `RPC_ARBITRUM_SEPOLIA` | JSON-RPC endpoints for read-only onchain reports. Arbitrum Sepolia has a documented public fallback. |
| `ENABLE_AI_SUMMARY`, `OPENAI_API_KEY`, `OPENAI_MODEL` | Opt-in narrative summary. Disabled unless both the flag and key are set. |

Adapter rate limits, timeouts, retries, response caching and warning text are described in `DECISIONS.md`.

## Accessibility and privacy

The UI includes a skip link, labeled primary navigation, visible keyboard focus, table headers/sort state, reduced-motion support, and alert/status roles for important feedback. Manual profile data, pipeline labels, alert read state and exports stay in the workspace/browser. There is no login, wallet connection, telemetry, outbound message endpoint or automatic notification.

## Troubleshooting

- **No protocols or numbers** — run `npm run sync` or use **Sync now**. Check **Source status** on Discover for failed endpoints.
- **Logos show initials** — run `npm run sync` to refresh icon URLs, then check whether your network blocks `icons.llamao.fi`. The fallback is intentional; no unverified image is substituted.
- **Onchain fields show `unknown`** — add the relevant RPC URL or `ETHERSCAN_API_KEY` in `.env.local` and restart. Base Mainnet requires a paid-tier Etherscan key.
- **Slow first sync** — set `AUTO_SYNC_ON_START=1` to run it automatically during `npm run dev`, or keep the default and trigger it manually.
