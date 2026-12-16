# Building the Windows installer

The installer contains Orqis Studio and a self-contained Orqis Engine: Python plus the engine's source. Users don't need to install Python. They do need two things:

- **Ollama.** Orqis starts its own server on port 11500, but it needs the `ollama` program to be installed.
- **Models.** Download them from the Models page on first run.

## Steps

```powershell
# Build the engine, desktop bundles and installer (first run downloads Python and Electron).
cd apps\desktop
npm.cmd run dist
```

`build:engine` runs `scripts\build-engine.ps1`, which does four things:

1. **Downloads Python** from nuget.org: the official python.org build, signed by the Python Software Foundation and relocatable. It includes `venv`, which the Python tool sandbox needs. By default it uses the same version as `.venv`; pass `-PythonVersion 3.14.6` to choose another.
2. **Installs the engine's dependencies** from `pyproject.toml` into that Python. If `.venv` exists, they're pinned to the exact versions in it, which are the versions the tests ran against.
3. **Copies the engine source**, keeping the repository layout: `packages/orqis_core`, `apps/api`, `configs`, `LICENSE` and `NOTICE`.
4. **Checks that the bundled engine imports.**

`dist` runs `build:engine`, `electron-vite build` and then electron-builder (pinned to 26.18.0,
run through `npx`). electron-builder copies `build/engine` into the app's `resources/engine`.

The installer is built with NSIS 3.12, which `scripts\prepare-nsis.ps1` downloads and checks
against electron-builder's pinned SHA-256. electron-builder's default NSIS 3.0.4 builds installers
that crash (0xC0000005 in the System plug-in) on Windows 11 24H2 and Windows Server 2025. Its own
NSIS 3.12 toolset runs `makensis` through a `.cmd` wrapper that breaks quoted arguments, so the
script assembles a folder for `ELECTRON_BUILDER_NSIS_DIR` and electron-builder runs `makensis.exe`
directly.
The engine is rebuilt on every packaging run so stale source cannot enter a new installer.
Use `npm.cmd run build:engine` separately when you only need to inspect the engine bundle.

## How the installed app runs the engine

When packaged, `src/main/index.ts` starts `resources\engine\python\python.exe -m uvicorn apps.api.main:app`, with:

- `PYTHONPATH` set to the bundled source;
- `ORQIS_DATA_DIR` and `ORQIS_MODELS_DIR` set to folders under `%APPDATA%\Orqis Studio`, so updating or uninstalling the app never deletes conversations or models;
- `ORQIS_VERSION` set to the app version.

## Output

`dist\Orqis Studio Setup <version>.exe` and `dist\win-unpacked` (the same app without
the installer). Output size depends on the Python, Electron and dependency versions.
The engine bundle includes `LICENSE` and `NOTICE`; research code and benchmark suites
are excluded. Follow [the release checks](releasing.md) before distributing a new build.

## Notes

- **Loom icons are included.** The installer and uninstaller use `apps/desktop/build/resources/icon.ico`; running windows use the matching PNG. Regenerate them with `npm.cmd run build:icons` after editing the master SVG. Publisher identity still needs to be supplied in `package.json`.
- **Executable branding and signing.** App windows and the taskbar use Loom through `BrowserWindow.icon`, and NSIS uses the provided installer icons. The Windows release workflow can sign both the app and its installer. See [how to enable automatic signing](releasing.md#enable-automatic-signing).
- **Smart App Control** may block unsigned executables. The bundled `python.exe` is signed. The compiled modules in the dependencies come from PyPI, the same as the development `.venv`.
- **`llama_cpp` provider.** The installer doesn't include `llama-server`. To use the `llama_cpp` provider in an installed app, set `runtime.llama_server` in `configs/models.yaml` to an absolute path.
