# DSH Workbench

English | [中文](README.zh.md)

DSH Workbench is a Windows desktop app combining the Nod frontend from n8n with the DeepSeek Harness 0.2.3-alpha.3 runtime. Open the Windows app to chat, follow tasks and schedules, manage Harness plugins or view token usage. The agent can run on Windows or on a separate Linux host.

**[Download the Windows app](https://github.com/PhilipGarner98/DSH-Workbench/releases/download/workbench-v0.2.3-alpha.3-nod.1/DSH-Workbench-win-x64.zip)** · [Linux host kit](https://github.com/PhilipGarner98/DSH-Workbench/releases/download/workbench-v0.2.3-alpha.3-nod.1/dsh-workbench-nuc-linux-x64.tar.gz) · [Full application source](https://github.com/PhilipGarner98/DSH-Workbench/releases/download/workbench-v0.2.3-alpha.3-nod.1/DSH-Workbench-source.zip) · [Release notes](https://github.com/PhilipGarner98/DSH-Workbench/releases/tag/workbench-v0.2.3-alpha.3-nod.1)

Extract the Windows ZIP into its own folder and launch `DSH Workbench.exe`. Select **Använd den här datorn** to run locally. For a remote Linux host, update its matching host kit and select **Anslut till server**.

The complete Workbench source is on the [desktop-agent branch](https://github.com/PhilipGarner98/DSH-Workbench/tree/desktop-agent). The [Swedish guide](https://github.com/PhilipGarner98/DSH-Workbench/blob/desktop-agent/WORKBENCH.sv.md) covers installation, plugins and running from source.

```sh
git clone --branch desktop-agent https://github.com/PhilipGarner98/DSH-Workbench.git
```

The release was built from commit `27193741fbafeae415dd86a63f2a6616670552a6`. The attached Git bundle preserves that commit and its history.

## DeepSeek Harness upstream

DeepSeek Harness (`dsh`) is an open-source agent harness developed by [DeepSeek AI](https://deepseek.com).

It is built on an **everything-is-a-plugin** architecture and powered by [Cordis](https://github.com/cordiverse/cordis), whose design is described in [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512).

Documentation: [https://deepseek-harness.github.io/deepseek-harness/](https://deepseek-harness.github.io/deepseek-harness/)

## Developer preview

DeepSeek Harness is in _developer preview_ and iterating rapidly. **THERE WILL BE COMPATIBILITY-BREAKING CHANGES.**

Review the [safety notice](SAFETY.md) before running the project.

## Run

### Run from `npm`

Install `Node.js`, then run:

```sh
npx @deepseek-ai/dsh web
```

The command starts the Web UI at `http://127.0.0.1:3080` by default and opens it in the default browser for a local launch. An SSH launch only prints the host URL because the SSH client or editor owns the local forwarded address. Pass `--no-open` to run the server without opening a browser. See [Web UI guide](docs/user/guide/index.md).

### Run from source

To run from a repository checkout:

```sh
git clone https://github.com/deepseek-ai/deepseek-harness.git
cd deepseek-harness
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` prepares the repository artifacts. `pnpm dsh web` uses those built artifacts without rebuilding.

## Community and support

- Submit feedback or bug reports through [GitHub Discussions](https://github.com/deepseek-ai/deepseek-harness/discussions).
- Add the [`dsh-plugin`](https://github.com/topics/dsh-plugin) topic to your plugin repository for discoverability.
- Join <a href="https://discord.gg/4MrtZUhpxg">DeepSeek Harness Discord community</a>.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Development

Start with the [development guide](docs/development.md) and [architecture documentation](docs/architecture.md).

`pnpm run dev:web` builds, serves, and rebuilds client bundles on source edits in one terminal, and `make help` lists the matching Make targets for Web and Desktop; the guide's application commands section owns the full table.

For agents, follow [AGENTS.md](AGENTS.md).

## Citation

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## License

[MIT](LICENSE)

Third-party dependencies and their licenses are disclosed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
