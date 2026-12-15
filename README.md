# Orqis

Local agent harness and agentic research framework.

- `apps/desktop` — **Orqis Studio** (Electron + React desktop app)
- `apps/api` — **Orqis Engine** API (FastAPI, `127.0.0.1:8765`)
- `packages/orqis_core` — research framework: orchestration, agents, routing, resources, context, inference, tools
- `experiments` — **Orqis Bench**: benchmarks, ablation configs, results
- `configs` — model, hardware and orchestration configs
- `models` — local GGUF weights (git-ignored)
- `runtime` — llama.cpp binaries (git-ignored)
- `tests`, `docs`

## Getting started (Windows)

```powershell
# 1. Python engine (once)
python -m venv .venv
.venv\Scripts\python -m pip install -e ".[dev]"

# 2. Desktop app (once)
cd apps\desktop
npm.cmd install

# 3. Run. Orqis Studio starts the engine for you and stops it when you quit.
npm.cmd run dev
```

If the engine isn't running, the app falls back to sample data and shows a **Demo data** badge.

To run the engine on its own (e.g. while working on the backend):

```powershell
.venv\Scripts\python -m uvicorn apps.api.main:app --host 127.0.0.1 --port 8765 --reload
```

Open http://127.0.0.1:8765/docs to see the API. Run the tests with `.venv\Scripts\python -m pytest`.

How the pieces fit together is in [docs/architecture.md](docs/architecture.md). To build a Windows installer that ships its own Python, see [docs/packaging.md](docs/packaging.md).

## Status

| Roadmap item | State |
|---|---|
| Real hardware resource monitoring | ✅ Done (milestone 1) |
| Inference provider, model registry & lifecycle | ✅ Done (milestone 2) |
| Single-model chat | ✅ Done (milestone 3) |
| Tool execution | ✅ Done (milestone 4) |
| Multi-agent workflow execution | ✅ Done (milestone 5) |
| Adaptive routing & workflow-aware residency | ✅ Done (milestone 6) |
| Benchmark runner | ✅ Done (milestone 7) |
| Research Lab on real experiments | ✅ Done (milestone 8) |
| Projects, live Settings | ✅ Done |
| Local image generation | ✅ Done (SD-Turbo on ONNX Runtime + DirectML) |
| Windows installer | ✅ Done: unsigned NSIS installer with its own Python ([docs/packaging.md](docs/packaging.md)) |

## Chat

In the Workspace, **Chat** mode talks to your local models:
- **Model choice.** **Auto** sends each message to the model whose role fits: code goes to `coding`, why/explain/compare questions and long messages go to `reasoning`, and short chat goes to `small`. If a model that's at least as capable is already loaded, Orqis uses it instead of spending ~2.5 s on a switch. Each reply shows which model answered and why. You can also pick a model yourself.
- **Think.** Turns on Qwen3's step-by-step reasoning. The reasoning is stored separately and shown as a collapsible block above the answer.
- **Attachments.** Text, Markdown, CSV, JSON and code files can be attached (up to 200 KB). Their contents are sent with the message.
- **Stop** keeps whatever was generated so far.
- **History.** Conversations are saved in `.orqis/orqis.db` and listed on the History page, where you can search, reopen, export or delete them. Long conversations are trimmed to the model's context window, oldest messages first.

## Agent tasks (Autonomous mode)

In **Autonomous** mode, a task is split into steps and handed to specialised agents:

1. **Plan.** The Planner (Qwen3 8B) writes a plan of at most 6 steps, as JSON constrained by a schema. Orqis then checks it: unknown agents are replaced, dependencies that point forward or to the step itself are removed, and steps are numbered. Steps are chained when the plan gives no order.
2. **Route and run.** Steps run one at a time, because only one model fits in 8 GB of VRAM. Before every step the **adaptive router** (default) plans all remaining steps together: it estimates each step's time on every model that is at least as capable as the agent's own (generation + prompt reading + model switches, from speeds measured in earlier runs) and picks the cheapest sequence with dynamic programming. So a short step may run on the 8B that is already loaded instead of paying ~2.7 s to switch to the 4B. Agents never get a weaker model unless `allow_downgrade` is set. Every decision shows its reason and the alternatives' estimates. Set routing to *Agent's own model* for the static baseline.
   **Residency.** *Workflow-aware* (default) unloads models the plan no longer needs, then the one needed furthest ahead; LRU and Static are the baselines. With *Preload* on, the next step's model loads during the current step when both fit. Each step sees its agent's instructions, the full output of the steps it depends on, and short summaries of the other earlier steps.
3. **Checkpoints.** Only agents that can change files (write, delete or shell) may have a checkpoint. The run pauses before such a step. Approving it also approves that step's file writes; rejecting it stops the run.
4. **Deliverables.** If a step was asked to save a file (for example "save as chart.png") and didn't, the agent gets one more turn to create it. For a text file, Orqis then saves the agent's answer through `write_file` itself, so permissions and snapshots still apply. Anything still missing is shown as a warning on the step. The last step also owes the files named in your original request.
5. **Answer.** The final step's output becomes the reply, followed by any warnings, such as a reviewer that couldn't verify the results.

Stop, Retry (resumes from the first unfinished step), step details (tool calls, output, errors), artifacts with image preview, the live workflow graph, routing decisions and model switches all show in the Workspace and on the Orchestration page. Runs are saved with their conversation and reopen from History.

| Agent | Model | Tools |
|---|---|---|
| Planner | Qwen3 8B | — |
| Data | Qwen3 4B | read files, spreadsheets |
| Analysis | Qwen3 8B | read files, spreadsheets, Python |
| Coding | Qwen3 4B | read/write files, Python |
| Reviewer | Qwen3 8B | read files, Python |
| Writing | Qwen3 4B | read/write files |

Agents can be edited, turned off or added on the Agents page; changes are saved in `.orqis/agents.json`. Defaults are in `configs/agents.yaml` and `configs/orchestration.yaml`.

**Adaptive vs static**, same task, alternating runs on the RTX 5070 Laptop: adaptive 33-36 s with 0-1 model switches; static routing + LRU 36-39 s with 3 switches (7-8 s of loading). The expected times shown on the Orchestration page were within ~10% of measured step times. The saving is small on this task because model loads are only ~2.7 s; it grows with larger models or longer plans. Learned speeds are in `.orqis/routing_stats.json` (reset on the Orchestration page).

**Example**, measured on an RTX 5070 Laptop: "Analyse sales.csv, compute the average month-over-month growth per region, chart it as monthly_trend.png and write sales_report.md". The run took 45 s in total, with 4 steps and 4 model switches (12 s of model loading). It created the chart, the report and a CSV of growth per region, and the numbers were correct.

## Projects

A project keeps a folder, instructions and remembered facts together for related chats and tasks. Create one on the Projects page, then choose it in the project selector under the Workspace composer, or press **New chat** or **New task** on the project.
- **Folder.** The project's folder is connected for agents (read & write or read-only), and it becomes the default working folder while that project's chats and tasks run.
- **Instructions and memory.** Both are added to the system prompt of every chat, the Planner and every agent step in the project.
- **Tabs.** The Files tab shows the folder. Generated lists the files agents wrote in the project's tasks. Conversations reopens the project's chats and tasks.
- **Deleting.** Deleting a project keeps its conversations in History and leaves its folder connected.

## Settings

Changes on the Settings page are saved in `.orqis/settings.json`, on top of `configs/*.yaml`:
- **Budgets.** VRAM and RAM budgets apply to the next model load. The VRAM budget can't exceed what the card can really give to models.
- **Runtime options.** CPU threads, batch size and default GPU layers apply to the next model load. Flash attention applies after a restart when Ollama is the runtime.
- **Elsewhere.** Routing, residency, preloading and approvals are on the Orchestration page; per-model context and GPU layers are on the Models page.
- **Clear history.** Clear all conversation history deletes chats and tasks, but keeps projects.

## Image generation

Orqis can create pictures locally in four places:
- **Image** mode in the Workspace composer (next to Chat and Autonomous). Your prompt goes straight to the image model, and the picture appears in the conversation and is saved in History.
- The **Images** page.
- Chat with Tools on, where the model decides to make a picture.
- Agent tasks, through the **Image Agent**.

**Setup.** On the Images page, press **Set up image generation**. That one click:
- installs the image runtime (ONNX Runtime with DirectML, about 100 MB) in `.orqis/image-venv`;
- downloads SD-Turbo (4.8 GB) into `models/images/sd-turbo`.

There's nothing to install by hand.

**Why ONNX Runtime and not PyTorch.** Windows Smart App Control blocks PyTorch's unsigned DLLs (`torch.dll`). ONNX Runtime and DirectML are signed by Microsoft. DirectML works on any DirectX 12 GPU, so CUDA isn't needed.

**Speed and memory**, measured on an RTX 5070 Laptop:
- SD-Turbo makes a 512×512 image in **about 0.4 s** at 1 step, or about 0.9 s at 4 steps, after a one-time model load of about 7 s.
- It uses up to about 7 GB of GPU memory while generating. Language models are unloaded first. When chat or an agent made the image, its model is loaded again afterwards.
- After an image from the Images page, the image model stays loaded for 90 s so the next one is instant. Any language-model load frees it first.

**Where images go:**
- From the Images page: the active project's `images/` folder, or else `.orqis/scratch/images`.
- From agents: the working folder (the project's folder in a project).

An existing file is never replaced: `banner.png` becomes `banner-2.png`. Each PNG stores its prompt, seed and settings, so **Use again** on the Images page reproduces it.

**Models.** Download any of these on the Images page:

| Model | Best for | Native size | Steps | Time on RTX 5070 Laptop | Download |
|---|---|---|---|---|---|
| SD-Turbo | quick drafts | 512×512 | 1 | 0.4 s | 4.8 GB (2.4 GB after optimizing) |
| Realistic Vision 6 Hyper | photos, portraits | 512×512 | 4 | 0.4–1.4 s | 3.9 GB (2.0 GB) |
| DreamShaper 8 Hyper | illustration, fantasy, concept art | 512×512 | 4 | 1.0–1.4 s | 3.9 GB (2.0 GB) |
| DreamShaper XL | highest quality, detailed scenes | 1024×1024 | 25 | 15–22 s | 9.1 GB |

How the models are run:
- **16-bit conversion.** 32-bit downloads are converted to 16-bit once, automatically (about 30 s, shown as "Optimizing for your GPU"). A 32-bit SD 1.5 model doesn't fit an 8 GB card above 512×512, and the conversion halves both GPU memory and disk use.
- **SDXL on 8 GB.** SDXL runs its two text encoders on the CPU, does guidance as two passes, and decodes large images in tiles, so peak GPU memory stays under 7 GB.
- **Adding models.** Any Stable Diffusion 1.x/2.x or SDXL ONNX export can be added to `configs/images.yaml`.

Licences:
- SD-Turbo: Stability AI Community License.
- Realistic Vision: CreativeML OpenRAIL-M.
- DreamShaper XL: OpenRAIL++.
- The Hyper models include ByteDance's Hyper-SD.
- Realistic Vision is less filtered and can produce adult content.

**Prompts.** The image model can't write legible text, so keep words out of prompts and add them afterwards.

## Benchmarks

Benchmarks run real multi-agent tasks under different orchestration settings and score them automatically.

**From the app (Research Lab).** Pick an experiment, the strategies and suites, the tasks per suite, the repeats and the seed, then press Run.
- **While it runs:** you see live progress, the current trial and an estimate of the time left. Stop keeps the finished trials.
- **Afterwards, for each run you get:**
  - success with a 95% interval, p50/p95 latency, model switches, loading time, peak VRAM and out-of-memory events;
  - a success-vs-latency chart and paired comparisons with the baseline;
  - success per suite;
  - every trial with its checks, final answer and routing & memory trace;
  - CSV and JSON exports.
- **Isolation:** experiments run inside the app's engine but on their own orchestrator, with their own tools, history, agents and learned speeds. Your settings and History are untouched. Chat, agent tasks and manual model loads wait until the experiment ends.

**From the command line.**

```powershell
# Close Orqis Studio first (the experiment needs the GPU to itself) and plug the laptop in.
.venv\Scripts\python experiments\run_experiment.py --config experiments\ablation\smoke.yaml     # 6 trials, ~5 min
.venv\Scripts\python experiments\run_experiment.py --config experiments\ablation\routing.yaml   # 120 trials, ~1.5 h
.venv\Scripts\python experiments\run_experiment.py --config experiments\ablation\routing.yaml --dry-run
.venv\Scripts\python experiments\run_experiment.py --config experiments\ablation\lookahead.yaml --limit 1 --repeats 1
```

`lookahead.yaml` compares greedy routing, lookahead routing, fixed agent models, and a single 8B model. Greedy and lookahead estimate the same inference and model-load costs. Greedy minimizes the current step's cost, while lookahead minimizes the estimated cost of the remaining steps. All four conditions use plan order, LRU, preloading off, and fresh routing estimates at the start of each trial. The report counts matching workflow plans for paired trials, since the planner runs separately in each trial. The command above runs a 12-trial pilot. Drop the limit and repeat overrides for all 96 trials.

- **Tasks.** 12 tasks in three suites in `experiments/benchmarks/*.jsonl`:
  - `data_analysis`: growth rates, totals, missing values, correlation, medians;
  - `doc_qa`: questions about a staff handbook;
  - `code_fix`: fix a bug so a test script passes.

  `generate.py` builds them from a seed and computes every expected answer from the generated data. The tests check those answers independently.
- **Checks.** Each task is scored automatically:
  - numbers within a tolerance (optionally right after a keyword, so the right value for the wrong item doesn't count);
  - required text;
  - valid output files (for example a real PNG);
  - Python scripts, such as the task's own tests;
  - files that must stay unchanged.
- **Conditions.** An experiment YAML lists conditions: router, residency policy, preloading, or one model for every agent. `routing.yaml` compares static + LRU, static + workflow-aware, adaptive + workflow-aware, all-8B and all-4B.
- **Fair comparisons.** Every task runs under every condition in each repeat. The order of conditions is shuffled by the seed. Each trial starts with no model loaded, in a fresh copy of the task's files, with approvals off. Models get a sampling seed.
- **Isolation.** Experiments use their own tool settings, history and learned speeds, and leave the app's untouched.
- **Output.** Each run writes to `experiments/results/<name>-<time>/`:
  - `results.json`: every trial, plus the config hash, tasks hash, hardware, power state, runtime, models with their profiles, and the git commit;
  - `trace.jsonl`: every engine event;
  - `summary.md`: per condition, the success rate with a 95% Wilson interval, p50/p95 latency, model switches, loading time, peak VRAM and out-of-memory events, plus paired comparisons with the first condition.
- **Battery.** The runner refuses to run on battery unless you pass `--allow-battery`. On battery the GPU is power-limited and model loads took 6–13 s instead of 2.2–2.9 s.

## Tools

With **Tools** on (composer toggle), the model can work on your computer. It chains tool calls on its own, reads errors and retries, and stops after 8 rounds.

| Group | Tools | Default |
|---|---|---|
| Read files | `list_directory`, `read_file`, `search_files` | Allow |
| Create & edit files | `write_file`, `edit_file` | Ask |
| Delete files | `delete_file` | Always asks |
| Python | `run_python` (numpy, pandas, matplotlib, openpyxl) | Allow |
| Terminal commands | `run_command` (allowlisted; no pipes or chaining) | Ask |
| Spreadsheets | `inspect_table` (CSV/TSV summary) | Allow |

- **Folders.** Agents only reach folders you connect on the Tools page, either read-only or read & write, plus Orqis's own scratch folder. Every path is resolved first, so `..` and links can't escape.
- **Approvals.** When a tool is set to *Ask*, the app shows what it wants to do (the file content, the edit or the code). You can deny it, allow it once, or always allow that group. Requests that aren't answered within 5 minutes are declined.
- **Snapshots.** Files are copied to `.orqis/snapshots` before they're edited or deleted, and Tools → Activity has a Restore button.
- **Python sandbox.** Python runs in its own environment, `.orqis/sandbox-venv`, created with "Set up Python sandbox" on the Tools page. It's a separate process in isolated mode, with a time limit and capped output. **It is not a security sandbox:** code can still use the network and any file your Windows account can open. Set Python to *Ask* if you want to review code first.
- **pandas version.** pandas is pinned to 2.3.3, because Smart App Control blocks two compiled modules in the pandas 3.x wheels on this machine.
- Settings are saved in `.orqis/tools.json`, and defaults and limits live in `configs/tools.yaml`.

## Models and runtime

Models are GGUF files in `models/`, assigned to roles in `configs/models.yaml`:

| Role | Model | Measured VRAM | Load (incl. warm-up) | Generation | First token |
|---|---|---|---|---|---|
| `small` | Qwen3 1.7B Q8_0 | 2.29 GB | 2.5 s | 150 tok/s | 65 ms |
| `coding` | Qwen3 4B Q4_K_M | 3.70 GB | 2.6 s | 91 tok/s | 104 ms |
| `reasoning` | Qwen3 8B Q4_K_M | 5.67 GB | 2.8 s | 61 tok/s | 121 ms |

*Measured with Profile on an RTX 5070 Laptop GPU (8 GB) via Ollama 0.40.19. The VRAM figures include the KV cache at the configured context length (q8_0), but not the ~0.35 GB of compute buffers the runtime also reserves.*

**Runtime.** Orqis supports two backends:
- **llama.cpp:** one `llama-server` per model, which gives the finest control.
- **Ollama:** used on this machine, because Windows Smart App Control blocks the unsigned DLLs in the official llama.cpp builds.

Orqis runs its **own** Ollama server (port 11500, model store in `.orqis/ollama`), separate from any Ollama you use day to day. Model files are hard-linked into that store, so they aren't stored twice. Every loaded model is a child of the engine, so quitting or crashing Orqis frees the GPU.

**VRAM budget.** On Windows, Orqis caps the budget at the card's size minus about 1.6 GB. The display driver reserves about 1.2 GB and the runtime keeps about 0.45 GB free, which leaves 6.4 GB on an 8 GB card. At the configured context sizes only one of these models fits at a time. Orqis refuses a load that won't fit and explains why. If the runtime unloads a model on its own, Orqis notices and reports it.
