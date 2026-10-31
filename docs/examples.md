# Examples

Load the package locally and try any example with:

```bash
pi -e .
```

For a full walkthrough, see the [README](../README.md).

## ChatGPT share reader

`extensions/chatgpt-share.ts` registers the `chatgpt_share` tool and the
`/gpt-share` command. Both read a public ChatGPT share link and return only the
visible user/assistant transcript.

```txt
/gpt-share https://chatgpt.com/share/<uuid> --last 2
```

The tool accepts `url`, `last_turns`, `max_chars` and `include_reasoning`.
`last_turns` keeps one user message plus its assistant replies per turn, and
`max_chars` caps the transcript so a long share cannot fill the context window.
A `before_agent_start` handler adds one guideline when the prompt contains a
share link; it does no network work on the input path.

## Extension

`extensions/hello.ts` registers:

- `/template-hello`
- `/template-status` (TUI-only custom entry via `appendEntry` + `registerEntryRenderer`)
- session, turn, and tool lifecycle event handlers
- a small session status indicator

Try it with:

```bash
pi -e .
```

Then run:

```txt
/template-hello YourName
/template-status Package ready
?template
```

## Agent Skill (package manifest)

`skills/example-skill/SKILL.md` demonstrates a minimal Agent Skill. Its
frontmatter uses the required `name` and `description` fields plus the optional
`license` field, following the Agent Skills spec that Pi validates against
(see the Pi skills documentation).

Replace it with your real workflow instructions.

## Agent Skill (extension `resources_discover`)

`extensions/skill-bridge/` contributes `template-skill-bridge` at runtime:

- `index.ts` returns `skillPaths` from the `resources_discover` event
- `SKILL.md` lives beside the extension entrypoint

Commands:

```txt
/template-skill-info
/skill:template-skill-bridge
```

Use this pattern when a skill should ship with an extension instead of the top-level `skills/` directory.

## Typed custom tool

`extensions/index.ts` registers:

- `/template-info`
- `template_greet` custom tool

The tool demonstrates:

- `pi.registerTool()` with TypeBox object parameters
- a string enum schema via `StringEnum`
- `prepareArguments()` for legacy argument compatibility before schema validation
- custom `renderCall` / `renderResult` rendering
- shared logic imported from `lib/greeting.ts`
- TUI `renderCall` / `renderResult` via `Text`

## TUI component composition

`extensions/tui-dashboard.ts` demonstrates composing `@earendil-works/pi-tui` primitives:

- `Box` for padded, themed containers
- `Loader` for spinner-style progress feedback
- column-aligned tables built with shared `lib/format-table.ts` and rendered via `Text`

Command:

```txt
/template-dashboard
```

`pi-tui` does not ship a dedicated `Table` or `Spinner` component; this example uses `Loader` for spinners and a small table formatter for aligned columns.

## Multi-file extension layout

`extensions/package-layout/` demonstrates a subdirectory extension with local modules:

- `lib/config.ts` — typed configuration defaults
- `lib/stats.ts` — resource metadata helpers
- imports from package-wide `lib/format-table.ts`

Commands:

```txt
/template-layout
/template-layout-clear
```

## Prompt template

`prompts/example.md` demonstrates a tiny prompt template with one positional
argument (`/example <topic>`). Pi expands templates with `$1`, `$@`, and
`${1:-default}` — it does not support Mustache-style `{{var}}` placeholders.

## Theme

`themes/example-theme.json` ships a complete, loadable dark theme as a starting
point. Pi requires every theme to define all 51 color tokens, so edit the
palette in place rather than trimming tokens. Remove `themes/` (and the
`pi.themes` manifest entry) if your package does not ship themes.

## Shared library helpers

| File | Purpose |
|---|---|
| `lib/greeting.ts` | Greeting helpers used by `template_greet` |
| `lib/format-table.ts` | Monospace table formatter for widgets and TUI examples |
| `lib/config-contract.ts` | Schema-derived runtime config validation with valid/invalid contract tests |
| `lib/chatgpt-share.ts` | Share URL parsing, turbo-stream decoding, transcript filtering and formatting |
| `lib/chatgpt-share-fetch.ts` | Fetch the share data route and map HTTP failures to share errors |
