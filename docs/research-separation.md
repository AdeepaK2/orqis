# Product and research separation

Orqis contains the local AI product: Studio, its API and runtime, agents, routing, tools,
models, voice and image generation. Research experiments and experimental scheduling
algorithms are maintained separately and are not part of this repository.

## What stays in Orqis

- The routing cost model (`routing/cost_model.py`): model speeds, switch costs, VRAM fit,
  plan estimates and the static-routing baseline simulation.
- Built-in routers: `static` (each agent's own model) and `greedy` (the quickest model for
  each step on its own, counting load time).
- Built-in residency policies: `lru` and `static`.
- Learned speeds, profiling, preloading, the scheduler and their tests.

## Extension points

Routers and residency policies are discovered through Python entry points
(`orqis.routers` and `orqis.residency_policies`; see `packages/orqis_core/plugins.py`).
A package installed in the same environment can add them by name; the Orchestration page
and `/api/orchestration` list whatever is installed. If a saved setting names a router or
policy that isn't installed, Orqis logs a warning and uses `greedy` or `lru`.

## Research workspace

Benchmark suites, experiment runners, results and experimental routers live in a separate
research workspace that depends on this package. A fresh product clone does not need it.

Old engine and installer builds that bundled earlier research code are not part of this
repository. `npm run dist` rebuilds the engine before packaging, so it cannot silently
reuse an older bundle.
