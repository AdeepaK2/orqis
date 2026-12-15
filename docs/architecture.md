# Orqis architecture

Orqis has two processes: **Orqis Studio**, the Electron + React desktop app, and the **Orqis Engine**, a FastAPI server on `127.0.0.1:8765` that owns the models, the agents and all saved state. The app starts the engine, talks to it over REST and one WebSocket, and stops it on exit. If the app crashes, the engine notices that its parent has gone (`ORQIS_PARENT_PID`) and exits too, freeing the GPU.

```
Orqis Studio (apps/desktop)                 Orqis Engine (apps/api + packages/orqis_core)
┌──────────────────────────┐   REST        ┌──────────────────────────────────────────────┐
│ pages/  workspace/       │ ───────────▶  │ routes/*  ──▶  Engine                        │
│ store/ (zustand)         │               │                ├─ ChatService     (chat.py)  │
│   connection.ts ◀────────┼─ WebSocket ── │                ├─ Orchestrator    (agents)   │
│   chat, liveRuns, models │   /ws events  │                ├─ ModelManager ──▶ Ollama /  │
│   tools, projects, …     │               │                │                   llama.cpp │
└──────────────────────────┘               │                ├─ ToolRunner      (files,    │
                                           │                │                   Python)   │
                                           │                ├─ ConversationStore (SQLite) │
                                           │                ├─ SettingsStore, AgentStore  │
                                           │                └─ ResourceMonitor (NVML)     │
                                           └──────────────────────────────────────────────┘
```

## Engine components (`packages/orqis_core`)

| Module | Role |
|---|---|
| `engine.py` | Builds every component and controls the order they start and stop. Only one GPU job runs at a time: a chat reply, an agent run, an assistant turn or an image job. |
| `settings.py` | Changes made on the Settings page (VRAM/RAM budgets, threads, batch size, GPU layers, flash attention). Saved in `.orqis/settings.json` and applied on top of `configs/*.yaml`. |
| `resources/` | Hardware monitor (psutil + NVML), model manager (load/unload within the VRAM budget), profiler and residency policies (LRU, static; more can be installed as plugins). |
| `inference/` | Providers: Ollama (Orqis runs its own server on port 11500) or one `llama-server` per model. |
| `models/` | Model registry (`configs/models.yaml` plus your overrides), GGUF metadata reader, downloads. |
| `chat.py` | Single-model chat: picks a model by role, streams the reply, runs the tool loop and saves everything to history. |
| `orchestration/` | Multi-agent runs. The planner writes a plan, `workflow.py` turns it into a valid DAG, and the orchestrator routes each step, keeps the right models resident, runs the agents and handles checkpoints. |
| `routing/` | Workflow routing. `cost_model.py` estimates a plan's time from model speeds and switch costs learned from earlier runs (`routing_stats.json`); `static` runs each step on its agent's model and `greedy` picks the quickest model per step. `registry.py` lists the built-ins plus installed plugins (`plugins.py`). |
| `context/` | What each agent sees: its role, the task, the outputs of the steps it depends on and the project's instructions and memory, trimmed to fit the context window. |
| `tools/` | Tools for files, Python and the shell, with the folder guard, approvals and snapshots. |
| `history/` | SQLite store: conversations, messages, runs and projects. |
| `assistant/` | Voice sessions, browser pairing, the desktop worker process, approvals and local assistant preferences. |
| `computer/` | Desktop control shared by every mode: tool schemas, the approval policy, and `ComputerController`, which lets one task at a time act on the desktop and only on that task's latest observation. |
| `images/` | Image generation. `service.py` runs the worker process, setup, downloads, GPU handover and the gallery. `worker.py` runs inside `.orqis/image-venv`: ONNX Runtime + DirectML, a CLIP tokenizer and an Euler sampler, with no torch. |

## Projects

A project is a row in the `projects` table: name, optional folder, description, instructions and a list of remembered facts. Conversations carry a `project` column.

- **Creating a project with a folder** also connects that folder on the Tools page, if it isn't connected already. You choose read & write or read-only access.
- **While a chat or task in a project runs**, `ToolRunner.focus` makes the project folder the default working folder. Relative paths resolve there, and Python runs there.
- **Every system prompt** in the project includes the project's instructions and memory: chat, the planner, and each agent step (`context_manager.project_note`).
- **Deleting a project** keeps its conversations in History and keeps its folder connected.
- **The Generated tab** lists the files agents wrote in the project's runs, from each step's `files_abs`.

## Image generation and the GPU

Image jobs share the GPU with the language models. Only one runs at a time, under the same rule as chat, agent runs and assistant turns.

- **Starting a job:** `ImageService.generate` unloads every resident language model first.
- **When chat or an agent asked for the image** (the `generate_image` tool), the job releases the image model at the end and reloads the language models it unloaded, so the agent's turn continues.
- **Jobs from the Images page** keep the image model warm for `idle_release_s`.
- **Before any language model loads,** `ModelManager.before_load` frees the image model.
- **VRAM accounting:** the image model's VRAM counts in `ModelManager.vram_committed` while it is loaded.

The worker is a child process attached to the same kill-on-close job object as the inference runtime. Cancelling a job kills the worker; the next job starts a new one.

## State on disk

| What | Where (development) | Where (installed app) | Variable |
|---|---|---|---|
| Database, settings, snapshots, sandbox venv, Ollama store | `.orqis/` | `%APPDATA%\Orqis Studio\data` | `ORQIS_DATA_DIR` |
| GGUF model files | `models/` | `%APPDATA%\Orqis Studio\models` | `ORQIS_MODELS_DIR` |
| Image models (ONNX) | `models/images/<id>` | `%APPDATA%\Orqis Studio\models\images` | `ORQIS_MODELS_DIR` |
| Image runtime, gallery index | `.orqis/image-venv`, `.orqis/images/gallery.jsonl` | under `data` | `ORQIS_DATA_DIR` |
| Default configs | `configs/` | `resources/engine/configs` | `ORQIS_CONFIG_DIR` |

## API

All routes are under `/api`. State-changing requests must send the `X-Orqis-Client` header, which blocks cross-site requests from web pages. The live API docs are at http://127.0.0.1:8765/docs.

| Area | Routes |
|---|---|
| System | `GET /health`, `/system`, `/resources`, `/runtime` |
| Settings | `GET/PUT /settings` (engine settings), `GET/PUT /orchestration` (router, residency, preload, approvals) |
| Models | `GET /models`, `/catalog`, `/storage`; `POST /models/{id}/load`, `/unload`, `/profile`, `/download`; `PUT /models/{id}/config`; `POST /models/import` |
| Chat | `POST /chat`, `/chat/cancel`; `GET /chat/route` |
| History | `GET /conversations` (filters: `kind`, `q`, `project`), `GET/PATCH/DELETE /conversations/{id}`, `DELETE /conversations` (all) |
| Projects | `GET/POST /projects`, `GET/PUT/DELETE /projects/{id}`, `GET /projects/{id}/files`, `/projects/{id}/artifacts` |
| Agent runs | `POST /runs`, `GET /runs/active`, `GET /runs/{id}`, `POST /runs/{id}/stop`, `/retry`, `/steps/{step}/checkpoint` |
| Agents | `GET/POST /agents`, `PUT/DELETE /agents/{id}` |
| Routing | `GET/DELETE /routing/stats` |
| Tools | `GET /tools`, `/tools/activity`, `/tools/file`; `PUT /tools/groups/{id}`, `/tools/settings`; `POST/DELETE /tools/roots`; `POST /tools/run`, `/tools/sandbox/setup`, `/tools/snapshots/restore`; `GET /approvals`, `POST /approvals/{id}` |
| Images | `GET /images`; `POST /images/setup`; `POST/DELETE /images/models/{id}/download`; `DELETE /images/models/{id}`; `POST /images/generate` (202), `/images/cancel`; `GET /images/gallery?project=` |

`POST /chat` and `POST /runs` take an optional `project_id`. It is used only when the request starts a new conversation; an existing conversation keeps its project.

## Events (`/ws`)

The first message is `hello` (version, system info, recent resource samples). Then come live events, each `{type, ts, data}`:

| Prefix | Events |
|---|---|
| `resources.` | `sample` (once per second) |
| `model.` / `models.` | `state`, `download`, `profile`, `profiling`, `import`; `models.changed` |
| `chat.` | `started`, `status`, `delta`, `tool`, `done` |
| `run.` / `step.` / `route.` | `run.created`, `planned`, `status`, `log`, `done`; `step.status`, `delta`, `tool`; `route.decided` |
| `tool.` / `tools.` / `approval.` | `tool.activity`; `tools.changed`, `sandbox`; `approval.requested`, `resolved` |
| `image.` / `images.` | `image.started`, `progress`, `created`, `done`; `images.setup`, `download`, `changed` |
| other | `agents.changed`, `projects.changed`, `settings.changed` |

## Demo mode

If the engine can't be reached within 4 seconds, the app shows sample data and a **Demo data** badge. Pages with a live counterpart (`Live*.tsx`) switch over as soon as the engine connects. The sample data in `data/mock.ts` is used only while disconnected.
