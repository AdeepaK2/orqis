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
7. Verify the publisher and timestamp on the signed app and installer, and check the Loom icons on the installer and app windows.
8. Configure private vulnerability reporting and repository contribution settings, then
   publish release notes and tested artifacts from the reviewed commit.

## Windows previews from main

The [Windows installer workflow](../.github/workflows/windows-release.yml) builds a
Windows x64 installer on every push to `main`, including PR merges. It builds and
smoke-tests the desktop app, bundles the Python engine, and silently installs the
result on a clean runner. With signing enabled, it signs the app before embedding
it in the installer, signs the installer, and verifies both signatures and their
timestamps. It then publishes an installer and SHA-256 checksum as a
[GitHub prerelease](https://github.com/AdeepaK2/orqis/releases) tagged
`windows-<commit-sha>`. Stable releases still follow the checks above.

Until signing is enabled, the installer is available as a workflow artifact for testing.
Once enabled, any signing or verification failure stops publication.

### Enable automatic signing

1. Create an [Azure Artifact Signing account and Public Trust certificate profile](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart).
   Public Trust availability depends on where the publisher is based.
2. Configure [GitHub OIDC federation](https://github.com/Azure/artifact-signing-action/blob/main/docs/OIDC.md)
   for the Entra application. Use the subject `repo:AdeepaK2/orqis:ref:refs/heads/main`
   and grant the **Artifact Signing Certificate Profile Signer** role for the release
   profile. The workflow uses short-lived credentials from GitHub.
3. Under **Settings → Secrets and variables → Actions → Variables**, set
   `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`,
   `AZURE_SIGNING_ENDPOINT`, `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_PROFILE` and
   `WINDOWS_PUBLISHER`. Use the certificate's publisher name for `WINDOWS_PUBLISHER`.
   Set `WINDOWS_SIGNING_ENABLED` to `true` after the profile is ready. Run
   **Windows installer** from `main` in the Actions tab to publish the first signed preview.

[SignPath Foundation](https://signpath.org/terms) offers publicly trusted signing
for qualifying open-source projects and requires a manual signing approval for
each release. If the publisher cannot use Azure Public Trust and needs unattended
releases, use a publicly trusted signing provider that supports automated CI signing.

Signing identifies the publisher and verifies file integrity. Windows
[SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)
can take time to build for a new app.
