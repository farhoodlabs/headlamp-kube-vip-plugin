/** Match each lock to all its consumers, preserving installation identity. */
import { Translate } from '../messages';
import { DEFAULT_NAMESPACE, Installation } from './installations';
import { Lease, objectKey } from './k8s';
import { ANNOTATIONS, LoadBalancerService, whyNotHandled } from './services';

const CONTROL_PLANE_LEASE = 'plndr-cp-lock';
const SERVICES_LEASE = 'plndr-svcs-lock';
const CLOCK_TOLERANCE_MS = 60_000;

export const CONTROL_PLANE_ROLE = 'Control plane';
export const SERVICES_ROLE = 'Services';

interface Consumer {
  installation: string;
  role: string;
  address?: string;
  /** Services covered by this lock, excluding any with a separate election. */
  services?: LoadBalancerService[];
}

export interface LeaseInfo {
  lease: Lease;
  consumers: Consumer[];
  state: 'unused' | 'held' | 'overdue' | 'expired';
  leader?: string;
}

export function rolesOf({ consumers }: LeaseInfo): string[] {
  return [...new Set(consumers.map(c => c.role))].sort();
}

export function roleLabel(role: string, t: Translate): string {
  if (role === CONTROL_PLANE_ROLE) return t('Control plane');
  if (role === SERVICES_ROLE) return t('Services');
  return role;
}

function leaseKey(name: string, namespace: string): string {
  return name.includes('/') ? name : `${namespace}/${name}`;
}

export function electionMode({ settings, kind }: Installation, role: string) {
  if (settings.get('leaderElectionType') === 'etcd') return 'etcd';
  if (role === SERVICES_ROLE) {
    if (settings.unknown('svc_election')) return 'unknown';
    if (settings.isOn('svc_election')) return 'per-service';
  }
  const lockName = role === SERVICES_ROLE ? 'svc_leasename' : 'vip_leasename';
  if (
    settings.unknown(lockName) ||
    (kind === 'Static pods' &&
      settings.unknown('cp_namespace') &&
      !settings.get(lockName)?.includes('/'))
  )
    return 'unknown';
  if (settings.isOn('vip_arp') || settings.isOn('vip_wireguard')) return 'global';
  if (
    settings.unknown('vip_leaderelection') ||
    settings.unknown('bgp_enable') ||
    settings.unknown('vip_routingtable')
  )
    return 'unknown';
  if (
    (settings.isOn('bgp_enable') || settings.isOn('vip_routingtable')) &&
    !settings.isOn('vip_leaderelection')
  )
    return 'none';
  return 'global';
}

/** A shared lock can cover two reconcilers, or multiple Services. */
function leaseRoles(installations: Installation[], services: LoadBalancerService[]) {
  const roles = new Map<string, Consumer[]>();
  function add(key: string, consumer: Consumer) {
    const group = roles.get(key);
    if (group) group.push(consumer);
    else roles.set(key, [consumer]);
  }
  for (const installation of installations) {
    const { settings, key, namespace, kind } = installation;
    // A static pod has no service-account mount to supply the namespace.
    const fallback = kind === 'Static pods' ? settings.get('cp_namespace') || namespace : namespace;
    if (settings.isOn('cp_enable') && electionMode(installation, CONTROL_PLANE_ROLE) === 'global') {
      const name = settings.get('vip_leasename') || CONTROL_PLANE_LEASE;
      add(leaseKey(name, fallback), {
        installation: key,
        role: CONTROL_PLANE_ROLE,
        address: settings.controlPlaneAddress,
      });
    }
    if (!settings.isOn('svc_enable')) continue;
    const mode = electionMode(installation, SERVICES_ROLE);
    if (mode === 'global') {
      const name = settings.get('svc_leasename') || SERVICES_LEASE;
      const covered = services.filter(
        ({ service, host }) =>
          host &&
          service.metadata.annotations?.[ANNOTATIONS.forceElection] !== 'true' &&
          whyNotHandled(service, [installation]) === null
      );
      add(leaseKey(name, fallback), { installation: key, role: SERVICES_ROLE, services: covered });
    }
    const onDemand =
      settings.isOn('per_service_election_on_demand') && (mode === 'global' || mode === 'none');
    if (mode !== 'per-service' && !onDemand) continue;
    for (const info of services) {
      const { service } = info;
      const { metadata } = service;
      if (onDemand && metadata.annotations?.[ANNOTATIONS.forceElection] !== 'true') continue;
      if (whyNotHandled(service, [installation]) !== null) continue;
      const name = metadata.annotations?.[ANNOTATIONS.lease] || `kubevip-${metadata.name}`;
      add(leaseKey(name, metadata.namespace ?? ''), {
        installation: key,
        role: `Service ${objectKey(service)}`,
        services: [info],
      });
    }
  }
  return roles;
}

export function leaseNamespaces(
  installations: Installation[],
  services: LoadBalancerService[]
): string[] {
  const keys = leaseRoles(installations, services).keys();
  const namespaces = [
    ...installations.map(i => i.namespace),
    ...[...keys].map(key => key.split('/')[0]),
  ];
  return namespaces.length ? [...new Set(namespaces)].sort() : [DEFAULT_NAMESPACE];
}

function renewalState({ spec }: Lease, now: number): LeaseInfo['state'] {
  if (!spec?.holderIdentity || !spec.renewTime || !spec.leaseDurationSeconds) return 'expired';
  const expires = Date.parse(spec.renewTime) + spec.leaseDurationSeconds * 1000;
  if (now < expires) return 'held';
  // A fast browser clock can make a healthy renewal look late. Show the last
  // holder separately until the tolerance elapses, without claiming leadership.
  return now < expires + CLOCK_TOLERANCE_MS ? 'overdue' : 'expired';
}

export function describeLeases(
  leases: Lease[],
  installations: Installation[],
  services: LoadBalancerService[],
  now: number
): LeaseInfo[] {
  const roles = leaseRoles(installations, services);
  return leases.flatMap(lease => {
    const consumers = roles.get(objectKey(lease)) ?? [];
    if (!consumers.length && ![CONTROL_PLANE_LEASE, SERVICES_LEASE].includes(lease.metadata.name))
      return [];
    const state = consumers.length ? renewalState(lease, now) : 'unused';
    return [
      {
        lease,
        consumers,
        state,
        leader: state === 'held' ? lease.spec?.holderIdentity : undefined,
      },
    ];
  });
}
