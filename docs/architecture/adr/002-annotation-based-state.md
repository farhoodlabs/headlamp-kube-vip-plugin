# ADR 002: Annotation-Based State Without CRDs

**Status**: Accepted

**Date**: 2026-03-05

**Deciders**: Development Team

---

## Context

kube-vip does not define any Custom Resource Definitions. All kube-vip state is inferred from standard Kubernetes resources:

- **The containers of its DaemonSets and pods** have its settings in their environment and arguments
- **`kube-vip.io/*` annotations on Services** have what was asked for, such as an address, and the node that announces it (`vipHost`)
- **The status of Services** has the addresses in use
- **Leases** have the leaders
- **The cloud provider's ConfigMap** has the address pools

---

## Decision

Derive kube-vip's state from these resources with plain functions in `src/api/`, following the rules in kube-vip's own source. No CRDs are queried.

A Service counts as handled by kube-vip if kube-vip's settings say so: `svc_enable`, `svc_namespace`, the load balancer class settings and the `kube-vip.io/ignore` annotation. Being of type LoadBalancer is not enough, since a cluster can have another load balancer. Requested addresses are only shown as such, and a lease only makes a node the leader if kube-vip uses it and it has not expired.

---

## Consequences

### Positive

- ✅ No CRD dependency — works with any kube-vip installation regardless of version or configuration
- ✅ Uses only standard Kubernetes resources accessible via the standard API
- ✅ Annotation parsing is implemented as pure functions, making it straightforward to test
- ✅ Works across all kube-vip versions that follow the annotation conventions

### Negative

- ⚠️ Annotation schema is implicit — there is no API validation or schema enforcement for annotation values
- ⚠️ Annotations may change across kube-vip versions without notice, since they are not part of a formal API contract
- ⚠️ Parsing logic must handle missing or malformed annotations gracefully

These negatives are mitigated by defensive parsing with fallbacks for missing annotations and sensible defaults when annotation values are absent or unparseable.

---

## Alternatives Considered

1. **kube-vip CRDs** (if they existed) — Not available. kube-vip does not define any Custom Resource Definitions, so there are no custom resources to query.

2. **kube-vip API server** (if it existed) — Not available. kube-vip does not expose a dedicated API server or endpoint for querying its state.

3. **Parse kube-vip pod logs** — Rejected. Log parsing is inherently fragile, depends on log format stability, and requires log access RBAC permissions that may not be available in all environments.

---

## Changelog

| Date | Change |
| ---- | ------ |
| 2026-03-05 | Initial decision recorded |
| 2026-12-30 | Settings decide which Services and leases belong to kube-vip |
