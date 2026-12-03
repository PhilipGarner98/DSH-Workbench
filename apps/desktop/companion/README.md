# DSH Workbench for Windows

Extract the Windows x64 ZIP and run `DSH Workbench.exe`. **Use this computer** starts a private local Harness host. On first use it downloads the locked packages using the included Node and npm. **Connect to a server** uses an independently running Workbench host and keeps its files, sessions and tools on that computer. See the [NUC setup](../../../deploy/nuc/README.md) to start the Linux host and connect over SSH.

The host serves the bundled Nod interface at its authenticated root. To update a Windows installation, extract the new ZIP in a fresh directory, close the previous app and open the new executable. The app reinstalls the runtime when its bundled content changes and reuses the data in the existing user profile. Remote use requires the corresponding host kit on the server.

Build from the repository root with the pinned Node and pnpm versions. The packaging command uses the built fork plugins and verifies the Electron and Node downloads against locked checksums.

```sh
pnpm install --frozen-lockfile
pnpm run build:artifacts
node apps/desktop/companion/package-windows.mjs
```

The ZIP is written to `apps/desktop/.desktop-build/companion/DSH-Workbench-win-x64.zip`. `--out <path>` selects the ZIP destination. `--electron-zip <path>` and `--node-zip <path>` reuse matching local Windows x64 archives. `--kit <path>` packages an existing Workbench host kit built from the same fork revision.

To start the source version of the desktop app on Windows x64, double-click `Start-DSH-Workbench.cmd` in the root of a Git checkout or exported source ZIP. The launcher obtains the pinned build tools in your user directory if needed. Its first run builds from source and prepares the native runtime. Subsequent launches reuse the build from the same clean Git revision. A modified working tree rebuilds on launch.
