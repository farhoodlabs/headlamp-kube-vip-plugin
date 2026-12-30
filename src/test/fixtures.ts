/** Kubernetes objects of clusters with kube-vip, shaped like the API returns them. */

import {
  ConfigMap,
  Container,
  DaemonSet,
  Deployment,
  EnvVar,
  KubeObject,
  Lease,
  Node,
  Pod,
  Service,
} from '../api/k8s';

/** Lists by the path they are served at. */
export type ApiObjects = Record<string, KubeObject[]>;

export const PATHS = {
  daemonSets: '/apis/apps/v1/daemonsets',
  deployments: '/apis/apps/v1/deployments',
  services: '/api/v1/services',
  nodes: '/api/v1/nodes',
  pods: (namespace = 'kube-system') => `/api/v1/namespaces/${namespace}/pods`,
  configMaps: (namespace = 'kube-system') => `/api/v1/namespaces/${namespace}/configmaps`,
  leases: (namespace = 'kube-system') =>
    `/apis/coordination.k8s.io/v1/namespaces/${namespace}/leases`,
};

export function daysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
}

function meta(name: string, namespace?: string, extra: Partial<KubeObject['metadata']> = {}) {
  return {
    name,
    namespace,
    uid: `${namespace}-${name}`,
    creationTimestamp: daysAgo(30),
    ...extra,
  };
}

function toEnv(env: Record<string, string>): EnvVar[] {
  return Object.entries(env).map(([name, value]) => ({ name, value }));
}

export function kubeVipContainer(env: Record<string, string>, extra: Partial<Container> = {}) {
  return {
    name: 'kube-vip',
    image: 'ghcr.io/kube-vip/kube-vip:v1.3.1',
    args: ['manager'],
    env: toEnv(env),
    ...extra,
  };
}

export const CONTROL_PLANE_ENV = {
  address: '192.0.2.10',
  port: '6443',
  vip_arp: 'true',
  cp_enable: 'true',
  svc_enable: 'false',
};
export const SERVICES_ENV = { vip_arp: 'true', cp_enable: 'false', svc_enable: 'true' };

export function daemonSet(
  name: string,
  container: Container,
  { namespace = 'kube-system', ready = 3, desired = 3 } = {}
): DaemonSet {
  return {
    metadata: meta(name, namespace),
    spec: { template: { spec: { containers: [container] } } },
    status: { desiredNumberScheduled: desired, numberReady: ready },
  };
}

interface PodOptions {
  namespace?: string;
  node?: string;
  ready?: boolean;
  /** Name of the DaemonSet; a static pod is owned by its node instead. */
  owner?: string;
}

export function pod(
  name: string,
  container: Container,
  { namespace = 'kube-system', node = 'node-1', ready = true, owner }: PodOptions = {}
): Pod {
  return {
    metadata: meta(name, namespace, {
      ownerReferences: [owner ? { kind: 'DaemonSet', name: owner } : { kind: 'Node', name: node }],
    }),
    spec: { nodeName: node, containers: [container] },
    status: {
      phase: 'Running',
      conditions: [{ type: 'Ready', status: ready ? 'True' : 'False' }],
      containerStatuses: [
        {
          restartCount: ready ? 0 : 7,
          state: ready ? {} : { waiting: { reason: 'CrashLoopBackOff' } },
        },
      ],
    },
  };
}

export function node(name: string, { controlPlane = false, cordoned = false, ready = true } = {}) {
  return {
    metadata: meta(name, undefined, {
      labels: controlPlane ? { 'node-role.kubernetes.io/control-plane': '' } : {},
    }),
    spec: { unschedulable: cordoned || undefined },
    status: {
      conditions: [{ type: 'Ready', status: ready ? 'True' : 'False' }],
      addresses: [{ type: 'InternalIP', address: `198.51.100.${name.slice(-1)}` }],
    },
  } satisfies Node;
}

interface ServiceOptions {
  namespace?: string;
  annotations?: Record<string, string>;
  addresses?: string[];
  spec?: Service['spec'];
}

export function service(
  name: string,
  { namespace = 'apps', annotations, addresses = [], spec }: ServiceOptions = {}
): Service {
  return {
    kind: 'Service',
    metadata: meta(name, namespace, { annotations }),
    spec: { type: 'LoadBalancer', ports: [{ port: 443, protocol: 'TCP' }], ...spec },
    status: { loadBalancer: { ingress: addresses.map(ip => ({ ip })) } },
  };
}

export function lease(
  name: string,
  holder: string,
  { namespace = 'kube-system', renewed = new Date().toISOString(), duration = 5 } = {}
): Lease {
  return {
    metadata: meta(name, namespace),
    spec: {
      holderIdentity: holder,
      leaseDurationSeconds: duration,
      leaseTransitions: 4,
      renewTime: renewed,
    },
  };
}

export function cloudProvider(env: Record<string, string> = {}, namespace = 'kube-system') {
  return {
    metadata: meta('kube-vip-cloud-provider', namespace),
    spec: {
      replicas: 1,
      template: {
        spec: {
          containers: [
            {
              name: 'provider',
              image: 'ghcr.io/kube-vip/kube-vip-cloud-provider:v0.0.12',
              env: toEnv(env),
            },
          ],
        },
      },
    },
    status: { readyReplicas: 1 },
  } satisfies Deployment;
}

export function configMap(
  name: string,
  data: Record<string, string>,
  namespace = 'kube-system'
): ConfigMap {
  return { metadata: meta(name, namespace), data };
}

const NODES = [
  node('node-1', { controlPlane: true }),
  node('node-2', { controlPlane: true, cordoned: true }),
  node('node-3', { controlPlane: true }),
  node('node-4'),
];

const EMPTY: ApiObjects = {
  [PATHS.daemonSets]: [],
  [PATHS.deployments]: [],
  [PATHS.services]: [],
  [PATHS.nodes]: NODES,
  [PATHS.pods()]: [],
  [PATHS.configMaps()]: [],
  [PATHS.leases()]: [],
};

/** Pods other than kube-vip's, which every cluster has in kube-system. */
const otherPod = pod('coredns-abc12', {
  name: 'coredns',
  image: 'registry.k8s.io/coredns:v1.12.0',
});

export const withoutKubeVip: ApiObjects = { ...EMPTY, [PATHS.pods()]: [otherPod] };

function podsOf(owner: string, container: Container, namespace?: string): Pod[] {
  return ['node-1', 'node-2', 'node-3'].map((nodeName, index) =>
    pod(`${owner}-${index}`, container, { node: nodeName, owner, namespace })
  );
}

const helmContainer = kubeVipContainer(CONTROL_PLANE_ENV);

/**
 * The Helm chart balancing the control plane only, next to another load balancer for
 * Services. A Services lease is left over from an earlier configuration.
 */
export const controlPlaneOnly: ApiObjects = {
  ...EMPTY,
  [PATHS.daemonSets]: [
    daemonSet('kube-vip', helmContainer),
    daemonSet('cilium', { name: 'cilium-agent', image: 'quay.io/cilium/cilium:v1.18.0' }),
  ],
  [PATHS.pods()]: [otherPod, ...podsOf('kube-vip', helmContainer)],
  [PATHS.services]: [
    service('gateway', { addresses: ['192.0.2.50'] }),
    service('internal', { spec: { type: 'ClusterIP' } }),
  ],
  [PATHS.leases()]: [
    lease('plndr-cp-lock', 'node-1', { duration: 300 }),
    lease('plndr-svcs-lock', 'node-3', { renewed: daysAgo(400) }),
    lease('kube-scheduler', 'node-2'),
  ],
};

const servicesContainer = kubeVipContainer(SERVICES_ENV);

/** The generated manifest handling Services, with the cloud provider and address pools. */
export const servicesOnly: ApiObjects = {
  ...EMPTY,
  [PATHS.daemonSets]: [daemonSet('kube-vip-ds', servicesContainer)],
  [PATHS.pods()]: podsOf('kube-vip-ds', servicesContainer),
  [PATHS.deployments]: [cloudProvider()],
  [PATHS.configMaps()]: [
    configMap('kubevip', {
      'cidr-global': '192.0.2.128/26',
      'range-apps': '192.0.2.20-192.0.2.29,192.0.2.40-192.0.2.49',
      'cidr-dhcp': '0.0.0.0/32',
      'search-order': 'desc',
    }),
  ],
  [PATHS.services]: [
    service('web', {
      addresses: ['192.0.2.20'],
      annotations: {
        'kube-vip.io/loadbalancerIPs': '192.0.2.20',
        'kube-vip.io/vipHost': 'node-2',
      },
    }),
    service('moved', {
      addresses: ['192.0.2.21'],
      annotations: { 'kube-vip.io/loadbalancerIPs': '192.0.2.99' },
    }),
    service('waiting'),
    service('skipped', { annotations: { 'kube-vip.io/ignore': 'true' } }),
    service('other-class', { spec: { loadBalancerClass: 'example.com/lb' } }),
  ],
  [PATHS.leases()]: [lease('plndr-svcs-lock', 'node-2', { duration: 300 })],
};

const staticContainer = kubeVipContainer(CONTROL_PLANE_ENV, {
  image: 'registry.example.com/mirror/kube-vip:v0.9.2',
});

/** Static pods for the control plane and a DaemonSet in its own namespace for Services. */
export const mixedInstall: ApiObjects = {
  ...EMPTY,
  [PATHS.daemonSets]: [daemonSet('edge-vip', servicesContainer, { namespace: 'network' })],
  [PATHS.pods()]: ['node-1', 'node-3'].map(name =>
    pod(`kube-vip-${name}`, staticContainer, { node: name })
  ),
  [PATHS.pods('network')]: podsOf('edge-vip', servicesContainer, 'network'),
  [PATHS.leases()]: [lease('plndr-cp-lock', 'node-3', { duration: 300 })],
  [PATHS.leases('network')]: [
    lease('plndr-svcs-lock', 'node-1', { namespace: 'network', duration: 300 }),
  ],
};
