# ADR 004: Testing with Headlamp's Real Components

**Status**: Accepted

**Date**: 2026-03-05, revised 2026-12-30

**Deciders**: Development Team

---

## Context

Component tests used to replace Headlamp's components with simple stand-ins and the data context with prepared values. They all passed while the plugin could not find a Helm installation, waited forever for a request that failed, and showed an unreadable panel in the dark theme. None of that code ran in the tests.

---

## Decision

Tests render the pages inside Headlamp's real providers, components, hooks and themes. Only the network is faked:

- `src/test/harness.tsx` has `fakeApi()`, which serves Kubernetes objects by path or fails with a status code, and `renderPage()`.
- `src/test/fixtures.ts` has the objects of whole clusters, one per way of installing kube-vip.

The rules in `src/api/` are tested as plain functions as well. CI enforces coverage thresholds.

---

## Consequences

### Positive

- ✅ Tests fail for wrong API paths, unhandled errors and wrong use of Headlamp's components
- ✅ An update of the Headlamp SDK that breaks the plugin breaks the tests

### Negative

- ⚠️ Tests depend on the markup of Headlamp's components, such as the `dl` of a `NameValueTable`
- ⚠️ Loading Headlamp's components makes the first test of each file slower

---

## Alternatives Considered

1. **Mocked components and context** — Rejected after it failed in practice, see above.
2. **Only end-to-end tests** — Rejected. They need a running Headlamp and a cluster for each way of installing kube-vip.

---

## Changelog

| Date | Change |
| ---- | ------ |
| 2026-03-05 | Initial decision recorded: mocked components and shared helpers |
| 2026-12-30 | Replaced by rendering the real components |
