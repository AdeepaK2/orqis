# Orqis Studio

Desktop UI for Orqis, built with Electron, React, TypeScript and Tailwind. This is a **UI-only build**: no backend is connected. A simulated engine in `src/renderer/src/store/` generates the runs, model loading, routing decisions and resource usage.

## Run

```bash
npm install
npm run dev        # launches Electron with hot reload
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

When the FastAPI backend exists, replace the `tick()` simulation in `store/run.ts` and `store/resources.ts` with real data, such as a WebSocket or SSE stream from `apps/api`. The components only read from the stores, so they don't need to change.

## Notes

- `package.json` overrides `rollup` with `@rollup/wasm-node`. On this machine, Windows Application Control blocks Rollup's native `.node` binary, and the WASM build avoids it.
- Theme colours are CSS variables in `src/renderer/src/index.css`, with light and dark sets.
