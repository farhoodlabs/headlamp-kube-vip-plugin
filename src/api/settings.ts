/** kube-vip's settings, read from the environment and arguments of its container. */

import { Container, EnvVar } from './k8s';

export interface Setting {
  name: string;
  label: string;
  /** Undefined when the value comes from elsewhere, which `source` then names. */
  value?: string;
  source?: string;
}

const LABELS: Record<string, string> = {
  address: 'VIP address',
  vip_address: 'VIP address (legacy)',
  port: 'API server port',
  vip_interface: 'Interface',
  vip_servicesinterface: 'Services interface',
  vip_subnet: 'VIP subnet',
  vip_ddns: 'Dynamic DNS for the VIP',
  vip_arp: 'ARP mode',
  bgp_enable: 'BGP mode',
  vip_routingtable: 'Routing table mode',
  vip_wireguard: 'WireGuard mode',
  cp_enable: 'Control plane load balancing',
  cp_namespace: 'Control plane namespace',
  svc_enable: 'Service load balancing',
  svc_namespace: 'Services namespace',
  svc_election: 'Leader election per Service',
  svc_leasename: 'Services lease',
  lb_class_only: 'Only Services with a load balancer class',
  lb_class_name: 'Load balancer class',
  lb_class_legacy_handling: 'Legacy load balancer class handling',
  vip_leaderelection: 'Leader election',
  vip_leasename: 'Control plane lease',
  vip_leaseduration: 'Lease duration (s)',
  vip_renewdeadline: 'Renew deadline (s)',
  vip_retryperiod: 'Retry period (s)',
  lb_enable: 'IPVS load balancer',
  lb_port: 'IPVS port',
  lb_fwdmethod: 'IPVS forwarding method',
  bgp_routerid: 'BGP router ID',
  bgp_as: 'BGP local AS',
  bgp_peers: 'BGP peers',
  bgp_peeraddress: 'BGP peer address',
  bgp_peeras: 'BGP peer AS',
  bgp_peerpass: 'BGP peer password',
  enable_node_labeling: 'Node labels',
  prometheus_server: 'Prometheus endpoint',
  vip_loglevel: 'Log level',
  vip_nodename: 'Node name',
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
};
const TEXT_FLAGS: Record<string, string> = {
  address: 'address',
  vip: 'vip_address',
  serviceNamespace: 'svc_namespace',
  servicesLeaseName: 'svc_leasename',
  lbClassName: 'lb_class_name',
  leaseName: 'vip_leasename',
  namespace: 'cp_namespace',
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

function sourceOf({ valueFrom }: EnvVar): string {
  if (valueFrom?.secretKeyRef) {
    return `Secret ${valueFrom.secretKeyRef.name}, key ${valueFrom.secretKeyRef.key}`;
  }
  if (valueFrom?.configMapKeyRef) {
    return `ConfigMap ${valueFrom.configMapKeyRef.name}, key ${valueFrom.configMapKeyRef.key}`;
  }
  return valueFrom?.fieldRef ? `Pod field ${valueFrom.fieldRef.fieldPath}` : 'Not set';
}

function parseArgs(args: string[]): Map<string, string> {
  const values = new Map<string, string>();
  args.forEach((arg, index) => {
    const [, flag, value] = /^--([^=]+)(?:=([\s\S]*))?$/.exec(arg) ?? [];
    if (flag in SWITCH_FLAGS) values.set(SWITCH_FLAGS[flag], value ?? 'true');
    // Only text can be given as an argument of its own: `--address 192.0.2.10`.
    if (flag in TEXT_FLAGS) values.set(TEXT_FLAGS[flag], value ?? args[index + 1] ?? '');
  });
  return values;
}

/** The settings of one kube-vip container. */
export class KubeVipSettings {
  private readonly values: Map<string, string>;
  private readonly env: EnvVar[];
  /** Secrets and ConfigMaps whose content also ends up in the environment. */
  readonly externalSources: string[];

  constructor(container: Container | undefined) {
    this.values = parseArgs([...(container?.command ?? []), ...(container?.args ?? [])]);
    this.env = container?.env ?? [];
    for (const { name, value } of this.env) {
      if (value) this.values.set(name, value);
    }
    this.externalSources = (container?.envFrom ?? []).flatMap(({ secretRef, configMapRef }) => [
      ...(secretRef ? [`Secret ${secretRef.name}`] : []),
      ...(configMapRef ? [`ConfigMap ${configMapRef.name}`] : []),
    ]);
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
    return this.get('address') ?? this.get('vip_address');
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
  list(): Setting[] {
    const fromElsewhere = new Map(
      this.env.filter(({ valueFrom }) => valueFrom).map(env => [env.name, sourceOf(env)])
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
          label: LABELS[name] ?? name,
          value: value === undefined ? undefined : redact(name, value),
          source: fromElsewhere.get(name),
        };
      });
  }
}
