/** Leader election: which leases kube-vip uses and which nodes hold them. */

import { DEFAULT_NAMESPACE, Installation } from './installations';
import { Lease, objectKey } from './k8s';
import { ANNOTATIONS, LoadBalancerService } from './services';

const CONTROL_PLANE_LEASE = 'plndr-cp-lock';
const SERVICES_LEASE = 'plndr-svcs-lock';

/** Allows for a browser clock that differs from the cluster's. */
const CLOCK_TOLERANCE_MS = 60_000;

export interface LeaseInfo {
  lease: Lease;
  /** What the holder leads, or null when no installation uses the lease. */
  role: string | null;
  /** The node that leads. Undefined when the lease expired or is unused. */
  leader?: string;
}

export const CONTROL_PLANE_ROLE = 'Control plane';
export const SERVICES_ROLE = 'Services';

/** Key of a lease given as `name` or `namespace/name`. */
function leaseKey(name: string, defaultNamespace: string): string {
  return name.includes('/') ? name : `${defaultNamespace}/${name}`;
}

function usesServiceLeases(installations: Installation[]): boolean {
  return installations.some(
    ({ settings }) => settings.isOn('svc_enable') && settings.isOn('svc_election')
  );
}

function serviceLeaseKey({ service: { metadata } }: LoadBalancerService): string {
  const name = metadata.annotations?.[ANNOTATIONS.lease] || `kubevip-${metadata.name}`;
  return leaseKey(name, metadata.namespace ?? '');
}

/** What each lease in use is for, by its key. */
function leaseRoles(
  installations: Installation[],
  services: LoadBalancerService[]
): Map<string, string> {
  const roles = new Map<string, string>();
  for (const { settings, namespace } of installations) {
    if (settings.isOn('cp_enable')) {
      const name = settings.get('vip_leasename') ?? CONTROL_PLANE_LEASE;
      roles.set(leaseKey(name, namespace), CONTROL_PLANE_ROLE);
    }
    if (settings.isOn('svc_enable') && !settings.isOn('svc_election')) {
      const name = settings.get('svc_leasename') ?? SERVICES_LEASE;
      roles.set(leaseKey(name, namespace), SERVICES_ROLE);
    }
  }
  if (usesServiceLeases(installations)) {
    for (const info of services.filter(({ notHandled }) => notHandled === null)) {
      roles.set(serviceLeaseKey(info), `Service ${objectKey(info.service)}`);
    }
  }
  return roles;
}

/** The namespaces that can hold a lease of kube-vip. */
export function leaseNamespaces(
  installations: Installation[],
  services: LoadBalancerService[]
): string[] {
  const keys = leaseRoles(installations, services).keys();
  const namespaces = [
    ...installations.map(({ namespace }) => namespace),
    ...[...keys].map(key => key.split('/')[0]),
  ];
  return namespaces.length > 0 ? [...new Set(namespaces)].sort() : [DEFAULT_NAMESPACE];
}

function isHeld({ spec }: Lease, now: number): boolean {
  if (!spec?.holderIdentity || !spec.renewTime) return false;
  const expires = new Date(spec.renewTime).getTime() + (spec.leaseDurationSeconds ?? 0) * 1000;
  return now < expires + CLOCK_TOLERANCE_MS;
}

/** Picks kube-vip's leases, including the default ones it left behind, from all leases. */
export function describeLeases(
  leases: Lease[],
  installations: Installation[],
  services: LoadBalancerService[],
  now: number
): LeaseInfo[] {
  const roles = leaseRoles(installations, services);
  return leases.flatMap(lease => {
    const role = roles.get(objectKey(lease)) ?? null;
    if (!role && ![CONTROL_PLANE_LEASE, SERVICES_LEASE].includes(lease.metadata.name)) return [];
    const leader = role && isHeld(lease, now) ? lease.spec?.holderIdentity : undefined;
    return [{ lease, role, leader }];
  });
}
