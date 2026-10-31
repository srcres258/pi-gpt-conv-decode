## Pi SDK 1.4.0 compatibility

The project is verified against the Pi SDK 1.4.0 wave:

- `@earendil-works/pi-agent-core`: `1.4.0`
- `@earendil-works/pi-ai`: `1.4.0`
- `@earendil-works/pi-coding-agent`: `1.4.0`
- `@earendil-works/pi-tui`: `1.4.0`

These are exact dev/test pins only. Public peer dependency ranges are
`>=1.4.0 <2.0.0`, so newer hosts such as 1.5.x remain installable without a
package change. `StringEnum` and TypeBox schemas, explicit extension
entrypoints, `ctx.hasUI`, `prepareArguments`, `registerTool`, tool renderers,
`registerMessageRenderer`, `sendMessage`, `appendEntry`,
`resources_discover`, and the lifecycle events used here typecheck and load on
1.4.0. The 1.4.0 release notes do not deprecate or remove any of these APIs.

### 1.4.0 migration notes

The `before_agent_start` event has been a `messageType` union since 1.2.0
(`user` with `prompt` and `images`; `custom` with `message` and no `prompt`).
Handlers that read user-only fields must check
`event.messageType === "user"`. The ChatGPT share handler does this before it
inspects the prompt.

Prefer mutating `event.systemPromptOptions` over returning a full
`systemPrompt` replacement. The share extension appends one entry to
`promptGuidelines` for the current run and leaves prompt assembly to Pi, so a
share link does not invalidate the whole system prompt.

Pi 1.2.0 also published generated configuration schemas and validates startup
themes consistently with reloads. Extensions or themes that customize those
files should use the current
[theme and settings guidance](https://github.com/earendil-works/pi/blob/v1.4.0/packages/coding-agent/docs/themes.md)
and schema URLs; the examples here do not rely on deprecated schema fields.

### Runtime verification

Run `npm run smoke:pi` to load the extension in the actual locally pinned Pi
host. `npm run ci` runs this harness as part of the required CI pipeline. The
committed result is `docs/verification/pi-sdk-smoke.json` and uses
`verification_contract=pi-sdk-behavior-v2`.

The harness asserts actual extension registration, the handled feature
response, a handled malformed-input error, a second actual Pi process's
registration and feature response plus clean shutdown, and the native
host-shell boundary. The native shell check launches the pinned CLI via
PowerShell on Windows or `/bin/sh` on POSIX. The harness resolves the CLI from
the installed SDK manifest, checks all four installed versions against exact
pins, and uses an isolated temporary agent directory without changing global Pi
settings.

The feature path is deterministic and offline, so verification makes no paid
model requests. Pi's extension loader, host process, RPC handling, extension
lifecycle, and feature response are real rather than mocked; provider inference
is outside this compatibility contract. Contract regression tests also require
the reload case's second-process response fields and reject deliberately missing
or malformed responses.

The report normalizes volatile RPC ids to `<id>` before writing, so rerunning
the harness on the same platform reproduces the same file.

The Nix dev shell pins the same host version through the `pi` flake input (see
[README](../README.md#nix-dev-shell)). Keep that input and the `devDependencies`
pins in sync when upgrading the baseline.
