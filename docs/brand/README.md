# Orqis identity: Loom

Loom is the selected Orqis mark. Two interlocking paths form an open O: separate agents
and tools working in one local workspace. The mark replaces the earlier leaf icon.

![Loom mark, wordmark and icon sizes](../../assets/brand/preview.png)

## Assets

| Asset | File |
|---|---|
| Master vector geometry | [orqis-mark.svg](../../assets/brand/orqis-mark.svg) |
| White mark | [orqis-mark-white.svg](../../assets/brand/orqis-mark-white.svg) |
| Wordmark for light backgrounds | [orqis-wordmark.svg](../../assets/brand/orqis-wordmark.svg) |
| Wordmark for dark backgrounds | [orqis-wordmark-dark.svg](../../assets/brand/orqis-wordmark-dark.svg) |
| App tile vector | [orqis-app.svg](../../assets/brand/orqis-app.svg) |
| 512-pixel app icon | [orqis-icon.png](../../assets/brand/orqis-icon.png) |
| Windows ICO and window PNG | `apps/desktop/build/resources/` |
| Chrome/Edge icons, 16/32/48/128 pixels | `apps/browser-extension/icons/` |

The master SVG is the source of truth. The UI uses it as an SVG mask so the logo follows
the theme's green. Exports use green `#1E7D4F`, white, or mint `#76D6A0` on a dark surface.
The wordmark requests Inter with system UI fallbacks; it does not embed a font file.

## Use

- Keep the two paths together and preserve their proportions and diagonal gaps.
- Use a clear background and at least one path-width of space around the visible mark.
- Use the app tile for Windows and extension icons, and the standalone mark beside text.
- Keep display marks at least 16 pixels high; avoid extra detail, gradients and shadows.

Source art and generated assets follow the repository's [Apache-2.0 license](../../LICENSE).

## Regenerate exports

After installing the desktop dependencies, run from the repository root:

```powershell
npm.cmd --prefix apps/desktop run build:icons
```

`scripts/build-icons.cjs` uses the existing Electron runtime with an isolated, hidden
renderer. It exports the wordmarks, app tile, PNGs and Windows ICO from the master SVG.
The ICO contains 16, 24, 32, 48, 64, 128 and 256-pixel images. Commit the generated assets
with any master-geometry change. No design service or API key is needed.

The [original concepts](concepts/README.md) remain as design history.
