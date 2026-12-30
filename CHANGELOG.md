# Changelog

Notable changes to the Headlamp kube-vip Plugin. The project follows [Semantic Versioning](https://semver.org/).

## Unreleased

## 1.2.0 — 2026-12-30

### Added

- Spanish translations for plugin pages, tables, Service details and errors, with English fallback

### Fixed

- Overview and Nodes match each installation to its own leaders and VIPs, including shared locks and on-demand elections
- Unused, overdue and expired locks no longer identify an active leader
- Static pods use the configured fallback lease namespace and completed helper pods are excluded
- Per-namespace errors and unavailable pool counts remain visible when permissions are limited
- Settings supplied indirectly remain unknown where appropriate, and more kube-vip CLI flags are recognized
- Equivalent IPv6 forms and encoded node labels resolve to one address

### Changed

- Services loads only workload discovery and Service data
- Headlamp 0.41 or later is required for lease polling and complete list errors

## 1.1.0 — 2026-12-30

### Added

- Services that kube-vip does not handle are listed separately, with the reason
- The Overview shows each kube-vip installation, for example static pods for the control plane next to a DaemonSet for Services
- Routing table and WireGuard modes are recognised, and settings given as arguments are read
- Tables can be sorted, searched and filtered, and link to the pages of nodes, pods, Services and other resources
- Pod status shows why a pod does not run, and how often it restarted

### Changed

- Data stays current by itself, so the Refresh button is gone
- The name of a Service opens Headlamp's own page for it, which has a kube-vip section, instead of a separate panel
- Browser tabs have readable titles
- The repository moved to `farhoodlabs/headlamp-kube-vip-plugin`

### Fixed

- kube-vip is found when it was installed with the Helm chart, under another name, in another namespace or from a registry mirror
- Services of another load balancer are no longer shown as handled by kube-vip
- The address in use is shown instead of the one that was requested, with a warning when they differ
- A node is no longer shown as leader because of a lease that expired or that kube-vip does not use
- The cloud provider is found, and its address pools are read from the ConfigMap it uses
- Address pools of a namespace are no longer shown as global
- A failed or forbidden request is reported instead of looking like a missing kube-vip or loading forever
- Service details are readable in the dark theme

### Security

- BGP passwords in kube-vip's settings are hidden

## 1.0.2 — 2026-04-15

### Fixed

- The checksum in the ArtifactHub metadata matches the released archive

## 1.0.1 — 2026-04-15

No changes to the plugin.

## 1.0.0 — 2026-03-24

First stable release, without changes to the plugin.

## 0.1.5 — 2026-03-21

No changes to the plugin.

## 0.1.4 — 2026-03-19

### Security

- Updated `tar` and `undici`, which are used to build the plugin

## 0.1.3 — 2026-03-04

### Fixed

- The Services page no longer registers its Escape key handler on every render
- The status of Services without kube-vip annotations uses a valid colour
- The Service panel is announced as a dialog by screen readers
- Failed kube-vip pods are shown as errors on the Nodes page

## 0.1.2 — 2026-03-04

No changes to the plugin.

## 0.1.1 — 2026-03-04

First release: Overview, Services, Nodes and Configuration pages, and a section on Headlamp's Service page.
