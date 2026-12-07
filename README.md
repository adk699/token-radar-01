# Token Radar — Build the best token launch radar

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/adk699/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/adk699/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01)

A token launch radar for the [make.fun bounty "Build the best token launch radar"](https://make.fun/bounty/token-radar-01). It reads a sealed snapshot of every protocol DefiLlama tracks, ranks the pre-token protocols by what their launch would be worth, and serves a dashboard with the board, a detail view for each protocol, and the steps to farm it.

## Run it

Requires Node.js 22.18 or later. The snapshot comes from the bounty kit (`input/snapshot.json`).

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json
```

The program writes `out/board.json`, `out/data.js`, copies `dashboard/` and `screenshots/` to `out/`, and writes `out/dossier.json`.

## How it works

- `lib/model.ts` scores each pre-token protocol from the snapshot's own figures (TVL, 7-day change, age since listing, chain count) and builds a 200-row board: the 40 watchlist protocols plus the 160 highest-TVL eligible pre-token protocols below the $50M floor.
- `dashboard/` is a static page (no network) with a sortable, filterable board and a detail view for every protocol.
- `screenshots/` holds three captures of the dashboard: the board, a protocol detail view, and a filtered view.
