# pi-gpt-conv-decode

[![CI](https://github.com/srcres258/pi-gpt-conv-decode/actions/workflows/ci.yml/badge.svg)](https://github.com/srcres258/pi-gpt-conv-decode/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> Read a public ChatGPT share link into Pi's context, optionally limited to the last turns.

## What this is

`pi-gpt-conv-decode` adds a `chatgpt_share` tool and a `/gpt-share` command to Pi.
Both fetch a public `https://chatgpt.com/share/<uuid>` link, keep only the visible
user/assistant messages, and return a Markdown transcript the agent can reason
about.

Long conversations can be trimmed to the last N turns, which keeps the context
window free for the task at hand.

## Features

- Fetch public ChatGPT shares without an account or API key
- Filter SSR noise: hidden system prompts, merged message fragments, redacted tool output and reasoning traces
- Select the last N turns, or cap the transcript with a character budget
- `/gpt-share <url> [--last N]` loads a transcript into context without a model round-trip
- Five-minute in-memory cache, so asking about a different slice does not refetch

## Install

This package is not published to npm yet. Load it from a checkout:

```bash
git clone https://github.com/srcres258/pi-gpt-conv-decode
cd pi-gpt-conv-decode
npm install
pi -e .
```

Install the published package with Pi once it is on npm:

```bash
pi install npm:pi-gpt-conv-decode
```

## Quick start

Try this package locally:

```bash
pi -e .
```

Then either paste a share link and let the agent call the tool, or load the
transcript explicitly:

```txt
/gpt-share https://chatgpt.com/share/6ae56d3d-ed8c-83e9-9688-427423100381
/gpt-share https://chatgpt.com/share/<uuid> --last 2
```

Tool parameters mirror the command:

| Parameter | Meaning |
|---|---|
| `url` | Public ChatGPT share URL |
| `last_turns` | Keep only the last N turns (one user message plus its replies) |
| `max_chars` | Transcript budget, default 120000 |
| `include_reasoning` | Include thoughts and reasoning recaps, default false |

### Notes and limits

- Only public `chatgpt.com/share/<uuid>` links are supported. Private links and
  `share/e/...` URLs are not.
- The reader uses chatgpt.com's anonymous share JSON endpoint
  (`/backend-anon/share/<id>`), which is not a documented API. A format change
  is reported as `format-changed` instead of returning an empty conversation.
- A fetched share becomes part of the session transcript and is sent to the
  model. Only load shares you are comfortable exposing to your provider.

## Package contents

| Path | Purpose |
|---|---|
| `extensions/` | Pi TypeScript extension entrypoints (`*.ts` and `index.ts`) |
| `lib/` | Shared TypeScript helpers |
| `skills/` | Agent Skills |
| `prompts/` | Prompt templates |
| `themes/` | Pi themes |
| `docs/` | Optional supporting docs (usage, examples, release, ADRs) |

## Nix package

`packages.default` builds the extension as a read-only package directory that
Pi can load. It is pruned to the `chatgpt-share` extension: `package.json`,
`extensions/chatgpt-share.ts`, and the two `lib/` modules it imports. There are
no runtime npm dependencies, so no `node_modules` is shipped. Template demo
extensions are not shipped, and peer dependencies are supplied by the Pi host.
The package keeps `LICENSE` and omits the repository README and npm-only
metadata.

```bash
nix build .#default
pi -e $(nix build .#default --print-out-paths --no-link)
```

Store paths change on every rebuild, so declarative installs should regenerate
the Pi settings instead of pinning one path. With Home Manager:

```nix
home.file.".pi/agent/settings.json".text = builtins.toJSON {
  packages = [ "${inputs.pi-gpt-conv-decode.packages.${pkgs.system}.default}" ];
};
```

CI builds this package on Ubuntu when the flake, manifest or extension
sources change (`.github/workflows/nix.yml`) and verifies that it loads in Pi.

`nix build .#pi` still builds the pinned Pi host CLI from the flake input.

## Development

### Nix dev shell

`flake.nix` provides Node 24, npm, Bun, git, jq and the Pi host CLI pinned to
1.4.0 (`github:earendil-works/pi/v1.4.0`).

```bash
nix develop              # toolchain + pi 1.4.0
nix develop .#toolchain  # toolchain only, skips the pi build
npm ci
npm run ci
```

The `pi` in this shell is the development host only. Keep `devDependencies` in
sync with that baseline, and keep the package's peer ranges compatible with
newer hosts. To develop against a newer Pi host, change the tag in `flake.nix`,
then run `nix flake lock --update-input pi`.

Node dependencies stay in `node_modules` and are managed by npm with the
committed `package-lock.json`; they are intentionally not built by Nix.

Format the flake with:

```bash
nix fmt flake.nix
```

### Without Nix

```bash
npm install
npm run ci
```

## Development flow

This project uses the following flow:

1. Create the Vault project notes under `4_Project/<ProjectName>/`.
2. Add `CONTEXT.md`, `README.md`, `ROADMAP.md`, `Docs/`, `Issues/`, and `Progress/`.
3. Write the PRD in `4_Project/<ProjectName>/Docs/`.
4. Split approved tracer-bullet issues into `4_Project/<ProjectName>/Issues/`.
5. Implement in the repository.
6. Run `npm run ci`, `npm test`, and `npm pack --dry-run`.
7. Save release notes and follow-up decisions back to the Vault project.

Short version:

```txt
Vault notes -> PRD -> Issues -> implement -> ci/check -> save learnings
```

## Release

This package is intentionally private for now: `package.json` keeps
`"private": true`, and the repository has no publish or auto-release workflow.
Publishing requires a deliberate follow-up: remove `private`, add a Trusted
Publishing workflow, and register the package on npm.

## Docs

- [`docs/examples.md`](docs/examples.md) — extension, skill, prompt and theme examples
- [`docs/pi-sdk-compatibility.md`](docs/pi-sdk-compatibility.md) — pinned Pi SDK wave and migration notes
- [`docs/verification/pi-sdk-smoke.json`](docs/verification/pi-sdk-smoke.json) — last real-host smoke result

`docs/` is not a fixed set. Add a document only when it helps users or
maintainers, and keep `package.json` `files` in sync with what should ship.

## Security

Pi packages can execute code with your local permissions. Review extensions before installing third-party packages.

For vulnerability reporting, see [`SECURITY.md`](SECURITY.md).

## Links

- GitHub: https://github.com/srcres258/pi-gpt-conv-decode
- Issues: https://github.com/srcres258/pi-gpt-conv-decode/issues

## License

MIT
