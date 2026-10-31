# pi-gpt-conv-decode

[![Join dotfield.xyz on Discord](https://img.shields.io/badge/Join%20dotfield.xyz%20on%20Discord-5865F2?logo=discord&logoColor=white)](https://discord.gg/4945dXZVW5)

[![CI](https://github.com/srcres258/pi-gpt-conv-decode/actions/workflows/ci.yml/badge.svg)](https://github.com/srcres258/pi-gpt-conv-decode/actions/workflows/ci.yml)
[![Publish](https://github.com/srcres258/pi-gpt-conv-decode/actions/workflows/publish.yml/badge.svg)](https://github.com/srcres258/pi-gpt-conv-decode/actions/workflows/publish.yml)
[![npm version](https://img.shields.io/npm/v/pi-gpt-conv-decode.svg)](https://www.npmjs.com/package/pi-gpt-conv-decode)
[![npm downloads](https://img.shields.io/npm/dm/pi-gpt-conv-decode.svg)](https://www.npmjs.com/package/pi-gpt-conv-decode)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Pi package](https://img.shields.io/badge/pi-package-purple.svg)](https://pi.dev/packages)
[![Trusted Publishing](https://img.shields.io/badge/npm-Trusted%20Publishing-blue.svg)](docs/release.md)
<a href="https://buymeacoffee.com/ekawano114m"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" width="217" height="60"></a>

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

Install the published npm package with Pi:

```bash
pi install npm:pi-gpt-conv-decode
```

Replace `pi-gpt-conv-decode` with the exact `name` from `package.json`.
For a scoped npm package, keep the `npm:` prefix:

```bash
pi install npm:@your-scope/your-pi-package
```

Pin a specific version when you want reproducible installs:

```bash
pi install npm:pi-gpt-conv-decode@0.3.1
```

Install into the current project instead of your user Pi settings:

```bash
pi install npm:pi-gpt-conv-decode -l
```

Or install from GitHub:

```bash
pi install git:github.com/srcres258/pi-gpt-conv-decode
```

Try it without permanently installing:

```bash
pi -e npm:pi-gpt-conv-decode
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
- The reader uses the share page's React Router data route (`<share-id>.data`),
  which is not a documented API. A format change is reported as
  `format-changed` instead of returning an empty conversation.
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

Use this default flow when building a new Pi extension OSS project from this template:

1. Create the Vault project notes under `4_Project/<ProjectName>/`.
2. Add `CONTEXT.md`, `README.md`, `ROADMAP.md`, `Docs/`, `Issues/`, and `Progress/`.
3. Write the PRD in `4_Project/<ProjectName>/Docs/`.
4. Split approved tracer-bullet issues into `4_Project/<ProjectName>/Issues/`.
5. Implement in the OSS repo.
6. Run `npm run ci`, `npm test`, and `npm pack --dry-run`.
7. Release with Trusted Publishing.
8. Save release notes and follow-up decisions back to the Vault project.

Short version:

```txt
Vault notes -> PRD -> Issues -> implement -> ci/check -> release -> save learnings
```

## Release

This package is set up for npm Trusted Publishing, so no `NPM_TOKEN` is required.

```bash
npm version patch
git push
```

Code pushes/merges run CI only. After separate release authorization, manually
dispatch `auto-release.yml` on `main`, or use an explicitly authorized version tag
or published release. Ordinary maintenance verification must not publish.

See [`docs/release.md`](docs/release.md) for setup details.

## Docs

`docs/` is optional supporting documentation, not a fixed six-file set. README stays the GitHub/npm entrypoint; add `docs/*.md` only when they help users or maintainers.

After creating a repository from this template:

1. Follow [`docs/template-checklist.md`](docs/template-checklist.md) for setup.
2. Run the **post-generation docs cleanup** in that checklist: delete or merge template bootstrap docs that no longer add project value.

Useful docs to keep when they add value:

- [`docs/examples.md`](docs/examples.md) — examples for extensions, skills, prompts, and themes
- [`docs/release.md`](docs/release.md) — Trusted Publishing details (README Release summarizes the flow)
- `docs/usage.md` — create when usage does not fit in README

Optional maintainer guidance (not a public-user navigation target in mature repos):

- [`docs/template-checklist.md`](docs/template-checklist.md)

Template bootstrap docs to delete or merge after setup unless they still teach something project-specific:

- `docs/github-template.md`
- `docs/repository-settings.md`
- `docs/template-sync.md` — monorepo maintainer notes for refreshing the bundled CLI template
- `docs/typescript.md`

## Security

Pi packages can execute code with your local permissions. Review extensions before installing third-party packages.

For vulnerability reporting, see [`SECURITY.md`](SECURITY.md).

## Links

- npm: https://www.npmjs.com/package/pi-gpt-conv-decode
- GitHub: https://github.com/srcres258/pi-gpt-conv-decode
- Issues: https://github.com/srcres258/pi-gpt-conv-decode/issues

## License

MIT
