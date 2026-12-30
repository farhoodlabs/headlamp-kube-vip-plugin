# Security Policy

## Supported versions

Only the [latest release](https://github.com/farhoodlabs/headlamp-kube-vip-plugin/releases/latest) gets security fixes.

## Reporting a vulnerability

Please [report it privately](https://github.com/farhoodlabs/headlamp-kube-vip-plugin/security/advisories/new) instead of opening a public issue.

## Scope

The plugin is read-only: it does not modify any Kubernetes resource. It talks only to the Kubernetes API, through Headlamp and with the permissions of the signed-in user, and stores nothing in the browser.

kube-vip can be configured with BGP passwords in its environment. The plugin hides them, but anyone who may read the DaemonSet or its pods can still see them there. Keep them in a Secret instead.
