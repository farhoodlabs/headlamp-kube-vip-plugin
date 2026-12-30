# Contributing

Contributions are welcome. Please open an issue before starting on a large change.

## Development setup

You need Node.js 22.13 or later. The [pnpm](https://pnpm.io/) version is set in `package.json`, and Corepack installs it. npm would ignore the lockfile and the security overrides.

```bash
git clone https://github.com/farhoodlabs/headlamp-kube-vip-plugin.git
cd headlamp-kube-vip-plugin
corepack enable pnpm
pnpm install
pnpm start          # rebuilds on change and loads the plugin into a local Headlamp
```

Node.js 25 and later no longer include Corepack. Install it with `npm install -g corepack` first.

## Before submitting

CI runs these, and all of them have to pass:

```bash
pnpm run tsc
pnpm run lint
pnpm run format:check
pnpm run i18n:check
pnpm run test:coverage
pnpm run build
pnpm run validate:artifacthub
pnpm run audit:ci
```

## Conventions

- Follow Headlamp's [plugin development guide](https://headlamp.dev/docs/latest/development/plugins/). Use what Headlamp provides before writing your own.
- Function components only, and no `any`.
- Import from `@kinvolk/headlamp-plugin/lib` and `@kinvolk/headlamp-plugin/lib/CommonComponents`. Do not import Material UI or another component library directly.
- Use `useKubeVipContext()` for Services, `useNodeData()` for Nodes and `useConfiguration()` for Overview and Configuration.
- Never show a setting of kube-vip without `redact()` in `src/api/settings.ts`.
- Use synthetic fixtures and documentation addresses (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`, `2001:db8::/32`) in tests and examples.
- For GitHub and Artifact Hub, capture only a demo populated from fixtures. Check the whole image, including the browser, menus, tooltips and metadata. Remove identifying details, tokens, real hostnames and cluster data from every attachment, sample and release note.
- Add a line under "Unreleased" in [CHANGELOG.md](CHANGELOG.md) for anything a user would notice.

## Translation

Use `useText()` inside components and pass English literals to `t()`. Mark static column titles, labels and reasons with `msg()`. Pass resource names as interpolation values. Keep table IDs independent of the selected language.

Headlamp loads the locales declared in `package.json`. Run `pnpm run i18n` after changing messages, translate new entries in `locales/<language>/translation.json` and run `pnpm run i18n:check`. The extractor uses the project's TypeScript parser. CI verifies coverage and interpolation placeholders.

## Tests

Tests render Headlamp's real components, list hooks and themes. Only the network is faked: `fakeApi()` in [src/test/harness.tsx](src/test/harness.tsx) serves the objects from [src/test/fixtures.ts](src/test/fixtures.ts).

```tsx
fakeApi(controlPlaneOnly, { [PATHS.leases()]: 403 });
renderPage(<OverviewPage />);
await screen.findByText(/You do not have permission/);
```

## Releasing

1. Make sure "Unreleased" in `CHANGELOG.md` lists what changed, under headings such as `### Added` and `### Fixed`. It becomes the changelog on ArtifactHub.
2. Run the **Release** workflow with the version number. It tests and packages the plugin, tags it, creates the GitHub release and pushes a `release/vX.Y.Z` branch with the new ArtifactHub metadata.
3. Open the pull request the workflow links to, and merge it. ArtifactHub lists the version within about half an hour.

## License

By contributing, you agree that your contributions are licensed under Apache-2.0.
