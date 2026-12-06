# Product and research separation

Orqis contains the local AI product: Studio, its API and runtime, agents, routing, tools,
models, voice and image generation. Research experiments are maintained separately.

During this cleanup, research material was moved into the sibling `Orqis Research/`
folder under `Agentic Research/`. That folder is outside this Git repository and must
be backed up or versioned separately. A fresh product clone does not need it.

| Previous product path | Research workspace path |
|---|---|
| `experiments/` including existing results | `experiments/` |
| `packages/orqis_core/bench/` | `packages/orqis_research/bench/` |
| `apps/api/routes/experiments.py` | `packages/orqis_research/api/routes.py` |
| `tests/test_bench.py`, `tests/test_experiments_api.py` | `tests/` |
| Research Lab pages and store | `archive/desktop/` |
| Original README with measurements and benchmark notes | `archive/product-readme-before-extraction.md` |

The extracted runner imports `orqis_core`; the product does not import research code.
Research owns experiment paths and results configuration. Its optional API composes
the product API with experiment routes and GPU guards. The old desktop Research Lab
components are preserved as reference source and are not a standalone runnable UI.
The research README explains CLI setup and verification.

Adaptive routing, residency policies, profiling and their tests stay in Orqis because
they power normal product behavior. Only experiment-specific code was extracted.

The stray root npm lockfile and driver-log folder were preserved under the research
workspace's `archive/local-files/`. The active npm lockfile remains in `apps/desktop/`.
Local models, `.orqis/`, virtual environments and build caches stay ignored in the product.

Old engine and installer builds still contained Research Lab code. They were moved to
`archive/legacy-builds/` along with the previous browser-extension export. `npm run dist`
now rebuilds the engine before packaging, so it cannot silently reuse a pre-extraction bundle.
