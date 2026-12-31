# Headlamp kube-vip Plugin

[![Artifact Hub](https://img.shields.io/endpoint?url=https://artifacthub.io/badge/repository/headlamp-kube-vip)](https://artifacthub.io/packages/headlamp/headlamp-kube-vip/headlamp-kube-vip)
[![CI](https://github.com/farhoodlabs/headlamp-kube-vip-plugin/actions/workflows/ci.yaml/badge.svg)](https://github.com/farhoodlabs/headlamp-kube-vip-plugin/actions/workflows/ci.yaml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

A [Headlamp](https://headlamp.dev/) plugin that shows what [kube-vip](https://kube-vip.io/) does in a cluster: whether it is healthy, which node leads, and which virtual IP addresses it announces. It only reads; it never changes anything in the cluster.

## What it adds

A **kube-vip** section in the sidebar:

| Page | Shows |
| --- | --- |
| Overview | Each kube-vip installation with its health, version, mode (ARP, BGP, routing table, WireGuard), control plane address, leaders and pods, plus the cloud provider |
| Services | The LoadBalancer Services kube-vip handles, with the address in use and the node that announces it, and why it leaves the others alone |
| Nodes | Where kube-vip runs, what each node leads and which addresses it announces |
| Configuration | kube-vip's settings, the cloud provider's address pools and the leader election leases. Passwords are hidden |

Headlamp's own page of a LoadBalancer Service gets a **kube-vip** section, if kube-vip handles the Service or it has `kube-vip.io/` annotations.

Services displays the `kube-vip.io/vipHost` annotation as recorded. For a managed Service VIP, Nodes requires a current Kubernetes Lease that agrees with the annotation. During a transfer, overdue renewal or missing Lease read, the address can temporarily be absent from Nodes.

Page content and the Service detail panel use Headlamp’s language setting. Spanish is available, with English as the fallback.

## Requirements

- Headlamp 0.41 or later. The list hooks must support polling and per-namespace errors.
- kube-vip as a DaemonSet in any namespace, from the Helm chart or a generated manifest, or as static pods in `kube-system`
- Optional: the [kube-vip cloud provider](https://github.com/kube-vip/kube-vip-cloud-provider), for address pools

kube-vip is recognised by the name of its container image, so an image from a registry mirror works as long as it is still called `kube-vip`.

## Installing

### Headlamp desktop app

Open the Plugin Catalog and install **kube-vip**. The catalog lists only official plugins by default, so turn off "Only official plugins" in its settings first.

### Headlamp in a cluster

Add the plugin to the plugin manager in the values of Headlamp's Helm chart:

```yaml
pluginsManager:
  enabled: true
  configContent: |
    plugins:
      - name: headlamp-kube-vip
        source: https://artifacthub.io/packages/headlamp/headlamp-kube-vip/headlamp-kube-vip
```

### Permissions

The plugin acts with the permissions of the user who is signed in to Headlamp. It needs to read these resources:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: headlamp-kube-vip-reader
rules:
  - apiGroups: ["apps"]
    resources: ["daemonsets", "deployments"]
    verbs: ["list", "watch"]
  - apiGroups: [""]
    resources: ["services", "nodes"]
    verbs: ["list", "watch"]
```

Use a Role in `kube-system` and in each installation namespace. Grant `list` and `watch` only on the resources used in each namespace. The following example covers the default installation.

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: headlamp-kube-vip-reader
  namespace: kube-system
rules:
  - apiGroups: [""]
    resources: ["pods", "configmaps"]
    verbs: ["list", "watch"]
  - apiGroups: ["coordination.k8s.io"]
    resources: ["leases"]
    verbs: ["list", "watch"]
```

For a custom installation, grant the following additional access only where needed.

- Allow listing and watching the pool ConfigMap in the cloud provider’s configured namespace. The plugin filters by its name.
- Allow listing Leases in each namespace used by a qualified lock name such as `locks/api`. For static pods, an unqualified lock may use `cp_namespace`. The usual DaemonSet case uses the workload namespace.
- With per-Service elections or on-demand elections, allow listing Leases in matching Service namespaces or in the namespace specified by `kube-vip.io/leaseName`. On-demand elections require both the controller switch and `kube-vip.io/forcePerServiceElection: "true"` on the Service.

External settings appear as unknown when the plugin cannot resolve them from the pod specification. The plugin never requests Secrets.

Anything the user may not read is reported on the page, and the rest still works.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| No **kube-vip** entry in the sidebar | The plugin is not installed, or the page needs a hard refresh |
| "kube-vip was not found" | No DaemonSet and no pod in `kube-system` runs an image called `kube-vip` |
| "Some data could not be loaded" | The named resource could not be read. Check the permissions above |
| A Service is under "Other LoadBalancer Services" | The table says why, for example because `svc_enable` is off or the Service uses another load balancer class |
| An address is "Pending" | No address was assigned. Set `kube-vip.io/loadbalancerIPs` on the Service, or install the cloud provider and give it a pool |
| A leader is shown as "—" | No current holder could be confirmed. Check the lock name, namespace and permissions. BGP without an election shows "No election". |
| A renewal is overdue | The declared duration has passed. The plugin stops attributing leadership and shows the last holder for up to 60 seconds to allow for clock skew. It then shows Expired unless a new renewal arrives. |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the development setup and how releases are made, and [docs/architecture/adr](docs/architecture/adr/README.md) for the design decisions.

## Support the project

[Farhood Labs sponsorship and ways to help](https://github.com/farhoodlabs/.github/blob/main/SPONSORSHIP.md)

## License

[Apache-2.0](LICENSE)
