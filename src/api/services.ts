/** Works out which Services kube-vip load-balances, and with which addresses. */

import { english, msg, Values } from '../messages';
import { Installation } from './installations';
import { normalizeAddress, Service } from './k8s';

export const ANNOTATION_PREFIX = 'kube-vip.io/';
export const ANNOTATIONS = {
  addresses: `${ANNOTATION_PREFIX}loadbalancerIPs`,
  egress: `${ANNOTATION_PREFIX}egress`,
  host: `${ANNOTATION_PREFIX}vipHost`,
  ignore: `${ANNOTATION_PREFIX}ignore`,
  lease: `${ANNOTATION_PREFIX}leaseName`,
  forceElection: `${ANNOTATION_PREFIX}forcePerServiceElection`,
} as const;

const DEFAULT_CLASS = 'kube-vip.io/kube-vip-class';
/** Requests an address from DHCP. */
const DHCP_ADDRESS = '0.0.0.0';

export interface LoadBalancerService {
  service: Service;
  /** Why kube-vip leaves the Service alone, or null when it handles it. */
  notHandled: string | null;
  reasonValues?: Values;
  /** Addresses in use, as reported in the Service's status. */
  assigned: string[];
  /** Addresses that were asked for but are not in use. */
  missing: string[];
  /** The node that announces the addresses, when kube-vip recorded one. */
  host?: string;
}

export function isLoadBalancer(service: Service): boolean {
  return service.spec?.type === 'LoadBalancer';
}

/** The kube-vip annotations of a Service, without their prefix. */
export function kubeVipAnnotations({ metadata }: Service): [string, string][] {
  return Object.entries(metadata.annotations ?? {})
    .filter(([name]) => name.startsWith(ANNOTATION_PREFIX))
    .map(([name, value]) => [name.slice(ANNOTATION_PREFIX.length), value]);
}

interface Reason {
  key: string;
  values?: Values;
}
function whyIgnoredBy({ settings }: Installation, service: Service): Reason | null {
  const ownClass = settings.get('lb_class_name') ?? DEFAULT_CLASS;
  const usedClass = service.spec?.loadBalancerClass;
  const namespace = settings.get('svc_namespace');

  if (settings.switchValue('svc_enable') === false)
    return { key: msg('Service load balancing is turned off in kube-vip') };
  if (namespace && namespace !== service.metadata.namespace) {
    return { key: msg('kube-vip only watches the namespace {{namespace}}'), values: { namespace } };
  }
  if (usedClass && !settings.unknown('lb_class_name') && usedClass !== ownClass)
    return { key: msg('Uses the load balancer class {{usedClass}}'), values: { usedClass } };
  if (
    settings.unknown('svc_enable') ||
    settings.unknown('svc_namespace') ||
    (usedClass
      ? settings.unknown('lb_class_name')
      : settings.unknown('lb_class_only') || settings.unknown('lb_class_legacy_handling'))
  )
    return { key: UNKNOWN };
  if (
    service.metadata.annotations?.[ANNOTATIONS.forceElection] === 'true' &&
    !settings.isOn('per_service_election_on_demand')
  ) {
    return settings.unknown('per_service_election_on_demand')
      ? { key: UNKNOWN }
      : { key: msg('On-demand Service elections are disabled') };
  }
  const needsClass =
    settings.isOn('lb_class_only') || !settings.isOn('lb_class_legacy_handling', true);
  if (!usedClass && needsClass)
    return { key: msg('Does not use the load balancer class {{ownClass}}'), values: { ownClass } };
  return null;
}

export const UNKNOWN = msg('Unknown, because not everything about kube-vip could be loaded');

/**
 * Why no kube-vip installation handles the Service, or null when one does. `complete`
 * tells whether these are all installations: if not, one that is missing may handle it.
 */
function classify(service: Service, installations: Installation[], complete = true): Reason | null {
  if (service.metadata.annotations?.[ANNOTATIONS.ignore] === 'true') {
    return {
      key: msg('Has the annotation {{annotation}}'),
      values: { annotation: ANNOTATIONS.ignore },
    };
  }
  // Where Services are on at all, the reason is more specific.
  const active = installations.filter(
    ({ settings }) => settings.switchValue('svc_enable') !== false
  );
  const reasons = (active.length > 0 ? active : installations).map(installation =>
    whyIgnoredBy(installation, service)
  );
  if (reasons.includes(null)) return null;
  if (!complete || reasons.some(reason => reason?.key === UNKNOWN)) return { key: UNKNOWN };
  return reasons[0] ?? { key: msg('kube-vip was not found') };
}

export function whyNotHandled(
  service: Service,
  installations: Installation[],
  complete = true
): string | null {
  const reason = classify(service, installations, complete);
  return reason && english(reason.key, reason.values);
}

function requestedAddresses({ metadata, spec }: Service): string[] {
  const requested = metadata.annotations?.[ANNOTATIONS.addresses] ?? spec?.loadBalancerIP ?? '';
  return requested
    .split(',')
    .map(address => normalizeAddress(address.trim()))
    .filter(address => address !== '' && address !== DHCP_ADDRESS);
}

export function describeService(
  service: Service,
  installations: Installation[],
  complete = true
): LoadBalancerService {
  const reason = classify(service, installations, complete);
  const assigned = (service.status?.loadBalancer?.ingress ?? []).flatMap(({ ip, hostname }) =>
    ip || hostname ? [ip ? normalizeAddress(ip) : hostname!] : []
  );
  return {
    service,
    notHandled: reason?.key ?? null,
    reasonValues: reason?.values,
    assigned: [...new Set(assigned)],
    missing: requestedAddresses(service).filter(address => !assigned.includes(address)),
    host: service.metadata.annotations?.[ANNOTATIONS.host],
  };
}

export function formatPorts({ spec }: Service): string {
  return (spec?.ports ?? []).map(p => `${p.port}/${p.protocol ?? 'TCP'}`).join(', ') || '—';
}
