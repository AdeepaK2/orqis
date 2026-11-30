# Orqis Studio

Desktop UI for Orqis, built with Electron, React, TypeScript and Tailwind.

On launch, Electron starts the Python engine (`apps/api`, see the root README) from the repo's `.venv` and connects to it over a WebSocket (`src/renderer/src/api/client.ts`, `store/connection.ts`). Hardware monitoring is live. Agent runs, models and routing still come from the simulated engine in `src/renderer/src/store/` until later milestones. If the engine can't be reached, the whole UI runs on sample data and shows a **Demo data** badge.

## Run

```bash
npm install
npm run dev        # launches Electron (and the engine) with hot reload
npm run build      # production bundles in out/
npm run typecheck
```

## Layout

```
src/
├── main/            Electron main process (frameless window, window-control IPC)
├── preload/         Exposes window.orqis (minimise / maximise / close)
└── renderer/src/
    ├── pages/       Home, Workspace, Projects, Agents, Models, Orchestration,
    │                Resources, Tools, History, Research Lab, Settings
    ├── workspace/   Chat thread pieces: execution plan, live panel, composer, artifacts
    ├── components/  UI primitives, sidebar, title bar, SVG charts
    ├── store/       zustand stores — app settings, run simulation, resource monitor
    └── data/        Types and mock data
```

Engine events arrive on one WebSocket and are applied to the stores (`store/connection.ts`). Each milestone replaces one part of the simulation. The components only read from the stores, so they don't need to change.

Environment variables:
- `ORQIS_NO_BACKEND=1`: don't start the engine (use one you started yourself, or demo mode).
- `ORQIS_BACKEND_PORT`: engine port (default 8765). If you change it, also update `connect-src` in `src/renderer/index.html`.

## Notes

- `package.json` overrides `rollup` with `@rollup/wasm-node`. On this machine, Windows Application Control blocks Rollup's native `.node` binary, and the WASM build avoids it.
- Theme colours are CSS variables in `src/renderer/src/index.css`, with light and dark sets.
