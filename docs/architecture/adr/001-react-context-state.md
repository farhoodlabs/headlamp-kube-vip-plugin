# ADR 001: React Context for Centralized State

**Status**: Accepted

**Date**: 2026-03-05

**Deciders**: Development Team

---

## Context

The plugin's pages show the same objects from different angles. For example, whether kube-vip handles a Service depends on the settings in its DaemonSet, and which node leads depends on those settings and the leases.

---

## Decision

A single `KubeVipDataProvider` wraps each page. It loads every list with Headlamp's `useList()` hooks and derives the installations, Services, leases and address pools from them. Pages read the result with `useKubeVipContext()`.

The section on Headlamp's Service page does not use the provider. It only needs to know the installations, so it calls `useKubeVipInstallations()`, which loads two lists instead of seven.

---

## Consequences

### Positive

- ✅ The rules for what belongs to kube-vip are in one place
- ✅ Headlamp caches the lists and shares them between pages, and keeps them current with a watch
- ✅ Each list reports its own error, so one failure does not hide the rest

### Negative

- ⚠️ A page renders again when any list changes, including ones it does not show
- ⚠️ Every page loads all lists, although it may show only some

Leases are polled every 10 seconds instead of watched, because kube-vip renews them every few seconds.

---

## Alternatives Considered

1. **Per-page fetching** — Rejected. Every page needs the installations and most need the Services, so the rules would be repeated.
2. **`ApiProxy.request()`** — Used at first for everything but Services and Nodes, and removed. It needed its own loading, error and refresh handling, and its errors were lost.
3. **External state library** — Rejected. Headlamp's hooks already cache and share the data.

---

## Changelog

| Date | Change |
| ---- | ------ |
| 2026-03-05 | Initial decision recorded |
| 2026-12-30 | All data is loaded with `useList()`; the Service section no longer uses the provider |
