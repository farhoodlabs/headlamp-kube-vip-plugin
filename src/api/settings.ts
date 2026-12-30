/** kube-vip's settings, read from the environment and arguments of its container. */

import { english, msg, Translate } from '../messages';
import { Container, EnvVar } from './k8s';

export interface Setting {
  name: string;
  label: string;
  /** Undefined when the value comes from elsewhere, which `source` then names. */
  value?: string;
  source?: string;
}

const LABELS: Record<string, string> = {
  address: msg('VIP address'),
  vip_address: msg('VIP address (legacy)'),
  port: msg('API server port'),
  vip_interface: msg('Interface'),
  vip_servicesinterface: msg('Services interface'),
  vip_subnet: msg('VIP subnet'),
  vip_ddns: msg('Dynamic DNS for the VIP'),
  vip_arp: msg('ARP mode'),
  bgp_enable: msg('BGP mode'),
  vip_routingtable: msg('Routing table mode'),
  vip_wireguard: msg('WireGuard mode'),
  cp_enable: msg('Control plane load balancing'),
  cp_namespace: msg('Control plane namespace'),
  svc_enable: msg('Service load balancing'),
  svc_namespace: msg('Services namespace'),
  svc_election: msg('Leader election per Service'),
  per_service_election_on_demand: msg('On-demand Service elections'),
  leaderElectionType: msg('Election backend'),
  svc_leasename: msg('Services lease'),
  lb_class_only: msg('Only Services with a load balancer class'),
  lb_class_name: msg('Load balancer class'),
  lb_class_legacy_handling: msg('Legacy load balancer class handling'),
  vip_leaderelection: msg('Leader election'),
  vip_leasename: msg('Control plane lease'),
  vip_leaseduration: msg('Lease duration (s)'),
  vip_renewdeadline: msg('Renew deadline (s)'),
  vip_retryperiod: msg('Retry period (s)'),
  lb_enable: msg('IPVS load balancer'),
  lb_port: msg('IPVS port'),
  lb_fwdmethod: msg('IPVS forwarding method'),
  bgp_routerid: msg('BGP router ID'),
  bgp_as: msg('BGP local AS'),
  bgp_peers: msg('BGP peers'),
  bgp_peeraddress: msg('BGP peer address'),
  bgp_peeras: msg('BGP peer AS'),
  bgp_peerpass: msg('BGP peer password'),
  enable_node_labeling: msg('Node labels'),
  prometheus_server: msg('Prometheus endpoint'),
  vip_loglevel: msg('Log level'),
  vip_nodename: msg('Node name'),
};

/** Arguments that set the same things as the environment, which takes precedence. */
const SWITCH_FLAGS: Record<string, string> = {
  arp: 'vip_arp',
  bgp: 'bgp_enable',
  table: 'vip_routingtable',
  wireguard: 'vip_wireguard',
  controlplane: 'cp_enable',
  services: 'svc_enable',
  servicesElection: 'svc_election',
  lbClassOnly: 'lb_class_only',
  lbClassNameLegacyHandling: 'lb_class_legacy_handling',
  leaderElection: 'vip_leaderelection',
  perServiceElectionOnDemand: 'per_service_election_on_demand',
  ddns: 'vip_ddns',
  enableLoadBalancer: 'lb_enable',
  enableNodeLabeling: 'enable_node_labeling',
};
const TEXT_FLAGS: Record<string, string> = {
  address: 'address',
  vip: 'vip_address',
  serviceNamespace: 'svc_namespace',
  servicesLeaseName: 'svc_leasename',
  lbClassName: 'lb_class_name',
  leaseName: 'vip_leasename',
  namespace: 'cp_namespace',
  leaderElectionType: 'leaderElectionType',
  interface: 'vip_interface',
  serviceInterface: 'vip_servicesinterface',
  vipSubnet: 'vip_subnet',
  port: 'port',
  nodeName: 'vip_nodename',
  leaseDuration: 'vip_leaseduration',
  leaseRenewDuration: 'vip_renewdeadline',
  leaseRetry: 'vip_retryperiod',
  lbPort: 'lb_port',
  lbForwardingMethod: 'lb_fwdmethod',
  bgpRouterID: 'bgp_routerid',
  localAS: 'bgp_as',
  peerAS: 'bgp_peeras',
  peerAddress: 'bgp_peeraddress',
  peerPass: 'bgp_peerpass',
  bgppeers: 'bgp_peers',
  log: 'vip_loglevel',
  prometheusHTTPServer: 'prometheus_server',
};

const HIDDEN = 'Hidden';

/** Shows a list of BGP peers, `address:AS:password:…`, without their passwords. */
function redactPeers(peers: string): string {
  return peers
    .split(',')
    .map(peer => {
      const match = /^(\[[^\]]*\]|unnumbered:[^:]*|[^:[\]]*)(:\d*)?(:[^:]*)?(:.*)?$/.exec(peer);
      if (!match) return HIDDEN;
      const [, address, as = '', password = '', options = ''] = match;
      return `${address}${as}${password.length > 1 ? ':********' : password}${options}`;
    })
    .join(', ');
}

/** What may be shown of a setting. Anyone who can view pods can open the plugin's pages. */
export function redact(name: string, value: string): string {
  if (name === 'bgp_peers') return redactPeers(value);
  // The settings with a path or a number in them are not secret themselves.
  const secret = /pass|secret|token|credential|private|(^|_)key$/i.test(name);
  return secret && value !== '' ? HIDDEN : value;
}

function sourceOf({ valueFrom }: EnvVar, t: Translate): string {
  if (valueFrom?.secretKeyRef) {
    return t('Secret {{resource}}, key {{field}}', {
      resource: valueFrom.secretKeyRef.name,
      field: valueFrom.secretKeyRef.key,
    });
  }
  if (valueFrom?.configMapKeyRef) {
    return t('ConfigMap {{resource}}, key {{field}}', {
      resource: valueFrom.configMapKeyRef.name,
      field: valueFrom.configMapKeyRef.key,
    });
  }
  return valueFrom?.fieldRef
    ? t('Pod field {{path}}', { path: valueFrom.fieldRef.fieldPath })
    : t('Not set');
}

function parseArgs(args: string[]): Map<string, string> {
  const values = new Map<string, string>();
  args.forEach((arg, index) => {
    const [, flag, value] = /^--([^=]+)(?:=([\s\S]*))?$/.exec(arg) ?? [];
    if (Object.prototype.hasOwnProperty.call(SWITCH_FLAGS, flag))
      values.set(SWITCH_FLAGS[flag], value ?? 'true');
    // Only text can be given as an argument of its own: `--address 192.0.2.10`.
    if (Object.prototype.hasOwnProperty.call(TEXT_FLAGS, flag))
      values.set(TEXT_FLAGS[flag], value ?? args[index + 1] ?? '');
  });
  return values;
}

/** The settings of one kube-vip container. */
export class KubeVipSettings {
  private readonly values: Map<string, string>;
  private readonly env: EnvVar[];
  private readonly prefixes: string[];
  /** Secrets and ConfigMaps whose content also ends up in the environment. */
  readonly externalSources: string[];

  constructor(container: Container | undefined) {
    this.values = parseArgs([...(container?.command ?? []), ...(container?.args ?? [])]);
    this.env = container?.env ?? [];
    this.prefixes = (container?.envFrom ?? []).map(source => source.prefix ?? '');
    for (const { name, value, valueFrom } of this.env) {
      if (valueFrom) this.values.delete(name);
      else if (value) this.values.set(name, value);
    }
    for (const name of this.values.keys()) {
      if (this.unknown(name)) this.values.delete(name);
    }
    this.externalSources = (container?.envFrom ?? []).flatMap(({ secretRef, configMapRef }) => [
      ...(secretRef ? [`Secret ${secretRef.name}`] : []),
      ...(configMapRef ? [`ConfigMap ${configMapRef.name}`] : []),
    ]);
  }

  /** Explicit env entries override envFrom. Neither requires reading Secret content. */
  unknown(name: string): boolean {
    const literal = this.env.find(e => e.name === name);
    if (literal) return Boolean(literal.valueFrom);
    // The backend is a CLI setting, not an environment variable.
    return name !== 'leaderElectionType' && this.prefixes.some(prefix => name.startsWith(prefix));
  }

  switchValue(name: string): boolean | undefined {
    return this.unknown(name) ? undefined : this.isOn(name);
  }

  /** Reads a switch the way kube-vip does. */
  isOn(name: string, fallback = false): boolean {
    const value = this.values.get(name);
    return value === undefined ? fallback : ['1', 't', 'T', 'true', 'TRUE', 'True'].includes(value);
  }

  get(name: string): string | undefined {
    return this.values.get(name);
  }

  /** The virtual address of the control plane. */
  get controlPlaneAddress(): string | undefined {
    return this.unknown('address') ? undefined : this.get('address') ?? this.get('vip_address');
  }

  /** How kube-vip announces addresses to the network. */
  get modes(): string[] {
    return [
      ...(this.isOn('vip_arp') ? ['ARP'] : []),
      ...(this.isOn('bgp_enable') ? ['BGP'] : []),
      ...(this.isOn('vip_routingtable') ? ['Routing table'] : []),
      ...(this.isOn('vip_wireguard') ? ['WireGuard'] : []),
    ];
  }

  /** Everything that is set and safe to show: known settings first, in a fixed order. */
  list(t: Translate = english): Setting[] {
    const fromElsewhere = new Map(
      this.env.filter(({ valueFrom }) => valueFrom).map(env => [env.name, sourceOf(env, t)])
    );
    const names = [...new Set([...this.values.keys(), ...fromElsewhere.keys()])];
    const order = Object.keys(LABELS);
    const rank = (name: string) => (name in LABELS ? order.indexOf(name) : order.length);
    return names
      .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
      .map(name => {
        const value = this.values.get(name);
        return {
          name,
          label: Object.prototype.hasOwnProperty.call(LABELS, name) ? t(LABELS[name]) : name,
          value: value === undefined ? undefined : redact(name, value),
          source: fromElsewhere.get(name),
        };
      });
  }
}
