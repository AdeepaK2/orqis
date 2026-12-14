<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/orqis-wordmark-dark.svg">
    <img src="assets/brand/orqis-wordmark.svg" alt="Orqis" width="256" height="64">
  </picture>
</h1>

A local AI workspace for chat, agent tasks, voice assistance and image generation.
Orqis Studio runs on Windows and connects to a Python engine on your computer.

**Status: early alpha.** Source builds are the supported way to try and contribute to Orqis.
See the [Windows preview release guide](docs/releasing.md#windows-previews-from-main) for installer
availability. Hardware support and model performance vary by device.

## What you can do

- Chat with local models, attach text and code, and return to saved conversations.
- Give a task to a team of agents that plans steps, uses tools and produces files.
- Organize work into projects with folders, instructions and remembered context.
- Talk to a local voice assistant with wake activation, browser pairing and desktop controls.
- Generate images locally with ONNX Runtime and DirectML.
- Manage models, GPU memory, routing, tool permissions and file snapshots.

Automations and integrations are placeholders in the current UI.
The [Loom identity and logo assets](docs/brand/README.md) are included in this repository.
See the [feature guide](docs/features.md) and [assistant guide](docs/assistant.md) for details.

## Run from source

You need Windows, Python 3.11 or newer, Node.js 22.12 or newer with npm, and
[Ollama](https://ollama.com/download). Keep this checkout on disk: the engine uses its
`configs/` directory. Model weights are downloaded separately through the app.
The default model setup targets an NVIDIA GPU; local image generation uses DirectML
and needs a compatible DirectX 12 GPU. Optional assistant and image runtimes are installed on demand.

From the repository root in PowerShell:

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -e ".[dev]"
npm.cmd --prefix apps/desktop ci
npm.cmd --prefix apps/desktop run dev
```

Studio starts and stops the engine automatically. Open **Models** to download a model
before starting a conversation. Check **Settings** for memory budgets and runtime options.
If the engine cannot connect, the UI shows a **Demo data** badge and sample content.

For backend development, start the engine separately:

```powershell
.venv\Scripts\python -m uvicorn apps.api.main:app --host 127.0.0.1 --port 8765 --reload
```

The [local API documentation](http://127.0.0.1:8765/docs) is available while the engine runs.
To use that engine with Studio, set `$env:ORQIS_NO_BACKEND = "1"` before starting the desktop app.

## Repository layout

| Path | Purpose |
|---|---|
| `apps/desktop/` | Electron, React and TypeScript desktop app |
| `apps/api/` | FastAPI routes and engine lifecycle |
| `apps/browser-extension/` | Chrome/Edge extension for assistant browser control |
| `packages/orqis_core/` | Chat, agents, routing, inference, tools, voice and images |
| `configs/` | Default model, hardware, agent and tool configuration |
| `tests/` | Engine tests and frontend audio tests |
| `scripts/` | Build and diagnostic commands |
| `docs/` | Feature, architecture, development and packaging guides |
| `models/`, `runtime/`, `.orqis/` | Ignored local weights, binaries and user state |

Benchmark experiments and Research Lab have been extracted into a separate research workspace.
They are excluded from the product, its API and its installer.
See the [separation notes](docs/research-separation.md).

## Contribute

Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, conventions and pull requests.
The [architecture guide](docs/architecture.md) maps the components; the
[packaging guide](docs/packaging.md) covers Windows builds.

```powershell
.venv\Scripts\python -m ruff check .
.venv\Scripts\python -m pytest -q
npm.cmd --prefix apps/desktop run typecheck
npm.cmd --prefix apps/desktop test
npm.cmd --prefix apps/desktop run build
npm.cmd --prefix apps/desktop run test:smoke
```

The automated tests use fake providers and do not require downloaded models or a GPU.
Real voice, desktop, browser and image behavior still needs manual checks on supported hardware.

## Privacy and tool access

The engine listens on loopback. Keep it local; it is not a public server with user authentication.
Conversations and settings stay in local storage. Model downloads, runtime setup and tools that
access the network still make external requests.

Connect only folders the agents should access and review tool permissions before use.
Python tools run in a separate process with time and output limits, but **are not a security
sandbox**: code can access files and the network with your Windows account's permissions.
See [SECURITY.md](SECURITY.md) for reporting security problems.

## License

Orqis source is licensed under [Apache-2.0](LICENSE). See [NOTICE](NOTICE).
Dependencies, model weights and inference runtimes have separate licenses; review them
before redistributing an installer or models.
