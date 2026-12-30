/** Address pools of the kube-vip cloud provider, kept in the keys of its ConfigMap. */

export interface AddressPool {
  /** The namespace the pool is for, or null for the global one. */
  namespace: string | null;
  kind: 'CIDR' | 'Range';
  addresses: string;
}

export interface AddressPools {
  pools: AddressPool[];
  /** The other settings in the ConfigMap. */
  options: { name: string; value: string }[];
}

const DHCP_POOL = '0.0.0.0/32';

export function parsePools(data: Record<string, string> = {}): AddressPools {
  const pools: AddressPool[] = [];
  const options: AddressPools['options'] = [];
  for (const [name, value] of Object.entries(data)) {
    const [, kind, scope] = /^(cidr|range)-(.+)$/.exec(name) ?? [];
    if (!kind) {
      options.push({ name, value });
      continue;
    }
    pools.push({
      namespace: scope === 'global' ? null : scope,
      kind: kind === 'cidr' ? 'CIDR' : 'Range',
      addresses: value
        .split(',')
        .map(part => (part.trim() === DHCP_POOL ? 'From DHCP' : part.trim()))
        .join(', '),
    });
  }
  // The global pool first: it applies wherever a namespace has none of its own.
  pools.sort((a, b) => (a.namespace ?? '').localeCompare(b.namespace ?? ''));
  return { pools, options };
}
