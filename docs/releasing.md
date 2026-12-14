# Preparing a release

1. Run `npm ci` in `apps/desktop` and `npm audit --audit-level=moderate`. Run all checks in [CONTRIBUTING.md](../CONTRIBUTING.md) from a clean source checkout.
2. Confirm the Python and desktop versions match, and describe changes since the previous release.
3. Exercise chat, an agent task, assistant setup and browser pairing, and image generation
   on supported Windows hardware. Record model/runtime versions and relevant hardware.
4. Build the engine and installer with [the packaging guide](packaging.md). Verify that
   the bundled engine contains no research modules, experiment datasets or personal state.
5. Install on a clean Windows account. Check model setup, local data paths, update behavior,
   and that quitting Studio stops engine and inference processes.
6. Include `LICENSE` and `NOTICE`; review dependency and bundled-runtime notices and model
   redistribution terms. Model weights are separate downloads.
7. Supply the publisher identity, confirm the Loom application and installer icons, decide how installers will be signed,
   enable executable resource editing with the release signing certificate so Explorer shows Loom,
   and state clearly if an alpha installer remains unsigned.
8. Configure private vulnerability reporting and repository contribution settings, then
   publish release notes and tested artifacts from the reviewed commit.

CI checks source behavior and builds the desktop bundles. It does not build or certify a
Windows installer, perform hardware verification or publish a release.
