# ADR 003: Finding kube-vip by its Container Image

**Status**: Accepted

**Date**: 2026-03-05, revised 2026-12-30

**Deciders**: Development Team

---

## Context

kube-vip can be installed in several ways, which agree on neither names nor labels:

| Method | Workload | Label |
| --- | --- | --- |
| `kube-vip manifest daemonset` | DaemonSet `kube-vip-ds` | `app.kubernetes.io/name=kube-vip-ds` |
| Helm chart | DaemonSet `kube-vip`, or any other name | `app.kubernetes.io/name=kube-vip`, or any other name |
| Static pods | Pods `kube-vip-<node>` | None |

A cluster can use more than one, such as static pods for the control plane and a DaemonSet for Services.

The plugin first looked for `kube-vip-ds` and its label. A Helm installation was therefore reported as missing. The fallback for static pods only ran when the request failed, not when it found nothing, so static pods were missed as well.

---

## Decision

Recognise kube-vip by the last part of its container image, `kube-vip` or `kube-vip-iptables`:

1. List the DaemonSets of all namespaces and keep those with such an image.
2. List the pods of `kube-system` and of those DaemonSets' namespaces, and keep those with such an image.
3. Group the pods by the DaemonSet that owns them. Require a Node owner or mirror annotation for static pods. Ignore unrelated controllers and completed helper pods.

Each group is an installation with its own settings. The cloud provider is found the same way among the Deployments.

---

## Consequences

### Positive

- ✅ Works for every installation method, name, namespace and registry mirror
- ✅ Several installations are shown side by side
- ✅ Pods are found even if the user may not list DaemonSets

### Negative

- ⚠️ An image that was renamed is not recognised
- ⚠️ Listing DaemonSets and Deployments in all namespaces needs a ClusterRole
- ⚠️ Static pods outside `kube-system` are not found

---

## Alternatives Considered

1. **Labels and names** — Rejected after it failed in practice, see above.
2. **Listing the pods of the whole cluster** — Rejected. It would find static pods anywhere, but is slow in large clusters.
3. **A setting for the name and namespace** — Rejected. The image can be recognised without one.

---

## Changelog

| Date | Change |
| ---- | ------ |
| 2026-03-05 | Initial decision recorded: label selector with a fallback to the name prefix |
| 2026-12-30 | Replaced by recognising the container image |
