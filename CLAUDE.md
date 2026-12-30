# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Headlamp plugin that shows what kube-vip does in a cluster: health, leaders, virtual IP addresses, LoadBalancer Services, settings and address pools. Read-only: no cluster write operations.

- **Plugin name**: `kube-vip` (ArtifactHub package `headlamp-kube-vip`)
- **Target**: Headlamp >= v0.41
- **Data sources**: DaemonSets, Deployments, Services and Nodes of the cluster; Pods, Leases and the address pool ConfigMap in the namespaces of kube-vip
- **Reference plugin**: `../headlamp-rook-plugin`

## Commands

Use pnpm (version in `package.json`). npm ignores the lockfile and the security overrides.

```bash
pnpm start                  # dev server with hot reload
pnpm run build              # production build
pnpm run package            # package for Headlamp
pnpm run tsc                # TypeScript type check (no emit)
pnpm run lint               # ESLint, no warnings allowed
pnpm run lint:fix           # ESLint with auto-fix
pnpm run format             # Prettier write
pnpm run format:check       # Prettier check
pnpm test                   # vitest run
pnpm run test:coverage      # vitest with the coverage thresholds CI enforces
pnpm run validate:artifacthub
pnpm run audit:ci
```

All tests and `tsc` must pass before committing.

## Architecture

```
src/
├── index.tsx                     # Plugin entry: the PAGES table, sidebar, routes, Service section
├── api/
│   ├── k8s.ts                    # Types and helpers for Kubernetes objects and images
│   ├── installations.ts          # Finds kube-vip workloads and the cloud provider
│   ├── settings.ts               # kube-vip's settings from env and args; hides secrets
│   ├── services.ts               # Which Services kube-vip handles, and their addresses
│   ├── leases.ts                 # Which leases kube-vip uses and who holds them
│   ├── pools.ts                  # Address pools in the cloud provider's ConfigMap
│   └── KubeVipDataContext.tsx    # Loads the lists, shared provider, useKubeVipInstallations
├── components/
│   ├── OverviewPage.tsx, ServicesPage.tsx, NodesPage.tsx, ConfigPage.tsx
│   ├── ServiceDetailSection.tsx  # Added to Headlamp's Service page
│   └── common/                   # Tables, links, error and "not found" sections
└── test/                         # fixtures.ts and harness.tsx
```

## Data flow

Everything is loaded with Headlamp's `K8s.ResourceClasses.*.useList()` hooks, which cache, share and watch the lists. Do not use `ApiProxy.request()` for data they can load. Leases are polled, because kube-vip renews them every few seconds.

The provider passes on `errors` per resource. Pages show them with `DataErrors` and keep showing what did load. `installed` is `null`, not `false`, when kube-vip could not be looked for.

## kube-vip facts the code relies on

kube-vip has **no CRDs**. Names and labels differ per installation method, so do not match on them:

- The manifest creates the DaemonSet `kube-vip-ds`, the Helm chart `kube-vip` or any other name, and static pods have no labels. All run an image called `kube-vip`
- Settings come from env vars or arguments: `cp_enable`, `svc_enable`, `svc_election`, `lb_class_only`, `vip_leasename`, …
- Leases are in the namespace of the pods: `plndr-cp-lock` and `plndr-svcs-lock` unless renamed, or `kubevip-<service>` in the Service's namespace with `svc_election`
- The address in use is in the Service's `status`. The annotation `kube-vip.io/loadbalancerIPs` is only the request
- The cloud provider reads its pools from the ConfigMap in `KUBEVIP_NAMESPACE`/`KUBEVIP_CONFIG_MAP`, by default `kube-system/kubevip`. Its keys are `cidr-` or `range-`, followed by `global` or a namespace

## Code conventions

- Functional React components only — no class components
- All imports from `@kinvolk/headlamp-plugin/lib` and `@kinvolk/headlamp-plugin/lib/CommonComponents`
- No additional UI libraries (no MUI direct imports, no Ant Design, etc.). The test harness is the exception
- TypeScript strict mode — no `any`, use `unknown` + type guards at API boundaries
- Context provider (`KubeVipDataProvider`) wraps each route component in `index.tsx`
- Never show a kube-vip setting without `redact()`
- The repository is public: no real host names, node names or addresses. Use `192.0.2.0/24` and `198.51.100.0/24`

## Testing

vitest + @testing-library/react. Tests render Headlamp's real components and hooks; only the network is faked. Do not mock `CommonComponents` or the data context, which is how the plugin once shipped without ever finding a Helm installation.

```tsx
fakeApi(controlPlaneOnly, { [PATHS.leases()]: 403 });
renderPage(<OverviewPage />);
await screen.findByText(/You do not have permission/);
```

`vitest.setup.ts` provides a `localStorage` shim, because Node 22+ has a global of its own that shadows jsdom's.
