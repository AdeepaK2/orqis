# Product features

## Chat and projects

The Workspace supports chat with local models, text/code attachments, streamed replies
and cancellation. Auto routing chooses a model by role; you can also choose one yourself.
Supported reasoning models can show reasoning separately from the answer.

Conversations are stored in local SQLite history. A project adds a folder, instructions
and remembered context to related conversations and tasks. Deleting a project keeps its
conversations and its connected folder.

## Agent tasks

Autonomous mode asks a planner for a sequence of steps, validates dependencies, and runs
the steps through specialized agents. Each step receives relevant earlier output and
the project's instructions. Greedy routing uses measured model speeds and switching
costs to pick a capable model for each step; static routing keeps every step on its
agent's own model. Other routers and residency policies can be installed as plugins.

The Orchestration page controls routing, residency, preloading and checkpoints. Changes
to files can pause for approval. The Workspace shows step details, tool calls, errors and
generated artifacts. Stopped or failed runs can be reopened from History.

## Tools and folders

Tools include file reading/editing, CSV inspection, Python execution and allowlisted
terminal commands. Connect folders on the Tools page as read-only or read/write. Normal
file tools resolve paths against those roots; edits and deletes create restorable snapshots.

Permission groups can allow, ask or deny tool use. The app shows requested changes before
approval, and unanswered approvals expire. Review the defaults in `configs/tools.yaml`.

Python installs into `.orqis/sandbox-venv`. It has time and output limits but is **not a
security sandbox**: Python can access the network and files available to your Windows
account. Use the Ask permission when you want to review generated code first.

## Voice and desktop assistant

The Assistant page supports local English voice conversations, wake activation,
interruptions, approvals and a floating panel. It can use Windows desktop controls and
a paired Chrome/Edge extension. Optional speech and vision components require setup.
See [the assistant guide](assistant.md) for requirements, pairing and manual verification.

## Images

Use Image mode in the Workspace or the Images page, or ask a tool-enabled chat or agent
to generate an image. Setup installs ONNX Runtime with DirectML and downloads a model.
Model downloads can be several gigabytes. Available defaults are in `configs/images.yaml`.

Image jobs share GPU memory with language models. The engine unloads language models
before generation and restores them when a chat or agent needs to continue. Page-generated
images use the active project's `images/` folder, or the local scratch folder. Existing
files receive a new filename rather than being overwritten.

PNG metadata records generation settings for reuse. Model weights have their own licenses;
they are not covered by the source repository's Apache-2.0 license.

## Models, memory and settings

Download or import GGUF models on the Models page. Defaults assign small, coding,
reasoning and assistant roles in `configs/models.yaml`. Ollama is the default runtime;
the alternative llama.cpp provider needs a configured `llama-server` binary.

Orqis starts its own Ollama server on port 11500 with a local store under `.orqis/ollama`,
separate from a normal Ollama server on port 11434. It profiles models, accounts for
memory budgets and releases its runtime processes when the engine exits.

Settings persist locally on top of the YAML defaults. Budget changes affect subsequent
loads. Available VRAM depends on the GPU, display driver, context size and runtime.
