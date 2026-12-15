# Contributing to Orqis

Orqis is an early alpha local AI desktop app. Useful contributions include reproducible
bug reports, clearer setup instructions, accessibility improvements and focused fixes.

## Set up

Follow the [README](README.md#run-from-source) in a Windows checkout. Use Python 3.11+
and Node.js 22.12 or newer, install `.[dev]` into `.venv`, and run `npm ci` in `apps/desktop`.
The desktop lockfile is the source of truth for npm dependencies.

You can work on the engine without running Electron. The automated Python suite uses
fake models and GPU readings. Download real models only for hardware verification.

## Find the right place

- Product UI: `apps/desktop/src/renderer/src/`; live state comes from the stores and engine events.
- API routes: `apps/api/routes/`; keep long-lived behavior in `packages/orqis_core/`.
- Defaults: `configs/`; local overrides belong in `.orqis/` and must stay untracked.
- Architecture and behavior: `docs/`.

Benchmarks, academic experiments and experimental routers or residency policies live
outside this repository and plug in through the entry points described in
`packages/orqis_core/plugins.py`. Changes to the built-in routers, the cost model and
memory management belong here.

## Make a change

1. Open an issue before a large feature or architectural change so its scope can be discussed.
2. Create a focused branch and make one reviewable change.
3. Follow nearby code: four spaces in Python, two in TypeScript, typed component props,
   and shared UI primitives where appropriate.
4. Add a regression test for changed behavior and update relevant documentation.
5. Run the checks below and report their results in your pull request.

```powershell
.venv\Scripts\python -m ruff check .
.venv\Scripts\python -m pytest -q
npm.cmd --prefix apps/desktop run typecheck
npm.cmd --prefix apps/desktop test
npm.cmd --prefix apps/desktop run build
npm.cmd --prefix apps/desktop run test:smoke
```

CI runs engine checks on Windows with Python 3.11 and 3.13, plus the desktop checks on Node 22.
These checks do not verify a real model, microphone, browser extension or GPU runtime.
For hardware changes, record the device, runtime, model and manual result. Use
[the assistant checks](docs/assistant.md) for assistant changes and
[packaging instructions](docs/packaging.md) for installer changes.

## Pull requests and reports

Explain the problem, resulting behavior, validation and material limitations. Include
screenshots for UI changes. Do not include model weights, runtime downloads, generated
builds, conversation databases, private documents, access tokens or machine-specific paths.

Discuss code and behavior respectfully. Give actionable feedback and credit others' work.
Report security problems through [SECURITY.md](SECURITY.md), without public exploit details.

Contributions are made under this repository's [Apache-2.0 license](LICENSE). Only submit
work you have the right to contribute, and preserve third-party license notices.
