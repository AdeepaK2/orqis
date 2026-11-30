# Building the Windows installer

The installer contains Orqis Studio and a self-contained Orqis Engine: Python plus the engine's source. Users don't need to install Python. They do need two things:

- **Ollama.** Orqis starts its own server on port 11500, but it needs the `ollama` program to be installed.
- **Models.** Download them from the Models page on first run.

## Steps

```powershell
# 1. Build the bundled engine into apps\desktop\build\engine (about 5 minutes the first time; downloads Python)
cd apps\desktop
npm.cmd run build:engine

# 2. Build the app and the installer into apps\desktop\dist
npm.cmd run dist
```

`build:engine` runs `scripts\build-engine.ps1`, which does four things:

1. **Downloads Python** from nuget.org: the official python.org build, signed by the Python Software Foundation and relocatable. It includes `venv`, which the Python tool sandbox needs. By default it uses the same version as `.venv`; pass `-PythonVersion 3.14.6` to choose another.
2. **Installs the engine's dependencies** from `pyproject.toml` into that Python. If `.venv` exists, they're pinned to the exact versions in it, which are the versions the tests ran against.
3. **Copies the engine source**, keeping the repository layout: `packages/orqis_core`, `apps/api`, `configs`, and `experiments/benchmarks` and `experiments/ablation`.
4. **Checks that the bundled engine imports.**

`dist` runs `electron-vite build` and then electron-builder (pinned to 25.1.8, run through `npx`). electron-builder copies `build/engine` into the app's `resources/engine`.

## How the installed app runs the engine

When packaged, `src/main/index.ts` starts `resources\engine\python\python.exe -m uvicorn apps.api.main:app`, with:

- `PYTHONPATH` set to the bundled source;
- `ORQIS_DATA_DIR`, `ORQIS_MODELS_DIR` and `ORQIS_RESULTS_DIR` set to folders under `%APPDATA%\Orqis Studio`, so updating or uninstalling the app never deletes conversations, models or results;
- `ORQIS_VERSION` set to the app version.

## Output

`dist\Orqis Studio Setup 0.1.0.exe` (about 105 MB; the bundled engine is 74 MB of it). `dist\win-unpacked` is the same app without the installer, which is handy for a quick test.

When this was first built (2026-11-30), these checks passed:
- the packaged app started its bundled engine in about 2 seconds;
- the engine found the GPU and Ollama;
- data and models went to `%APPDATA%\Orqis Studio`;
- closing the app stopped both the engine and Orqis's Ollama server.

## Notes

- **No icon or author yet.** The app uses the default Electron icon (put an `icon.ico` in `build/resources`), and `package.json` has no `author`, which the installer shows as the publisher.
- **The build is unsigned** (`signAndEditExecutable: false`). Windows SmartScreen will warn on first launch. Sign the installer before giving it to other people.
- **Smart App Control** may block unsigned executables. The bundled `python.exe` is signed. The compiled modules in the dependencies come from PyPI, the same as the development `.venv`.
- **`llama_cpp` provider.** The installer doesn't include `llama-server`. To use the `llama_cpp` provider in an installed app, set `runtime.llama_server` in `configs/models.yaml` to an absolute path.
