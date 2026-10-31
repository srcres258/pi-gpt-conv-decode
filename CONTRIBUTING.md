# Contributing

Thanks for helping improve this Pi package.

## Development

```bash
npm install
npm run ci
```

## Local Pi testing

```bash
pi -e .
```

## Pull requests

Before opening a PR:

- Run `npm run ci`
- Update docs when behavior changes
- Update `CHANGELOG.md` for user-facing changes
- Keep package contents small and intentional
- Run `npm pack --dry-run` when you add, remove, or rename `docs/` files so `package.json` `files` matches what you ship

## Release

This package is intentionally private: `package.json` keeps `"private": true`,
and the repository ships no publish workflow. Publishing needs a deliberate
follow-up (remove `private`, add a Trusted Publishing workflow, register the
name on npm), so ordinary maintenance never publishes.
