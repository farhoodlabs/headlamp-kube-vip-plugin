/** Types and helpers for the Kubernetes objects the plugin reads. kube-vip has no CRDs. */

export interface OwnerReference {
  kind: string;
  name: string;
}

export interface KubeObject {
  apiVersion?: string;
  kind?: string;
  metadata: {
    name: string;
    namespace?: string;
    uid?: string;
    creationTimestamp?: string;
    labels?: Record<string, string>;
    annotations?: Record<string, string>;
    ownerReferences?: OwnerReference[];
  };
}

export interface EnvVar {
  name: string;
  value?: string;
  valueFrom?: {
    fieldRef?: { fieldPath: string };
    secretKeyRef?: { name?: string; key: string };
    configMapKeyRef?: { name?: string; key: string };
  };
}

export interface Container {
  name: string;
  image?: string;
  command?: string[];
  args?: string[];
  env?: EnvVar[];
  envFrom?: { prefix?: string; secretRef?: { name?: string }; configMapRef?: { name?: string } }[];
}

export interface PodSpec {
  nodeName?: string;
  containers?: Container[];
}

export interface Pod extends KubeObject {
  spec?: PodSpec;
  status?: {
    phase?: string;
    conditions?: { type: string; status: string }[];
    containerStatuses?: {
      restartCount: number;
      state?: { waiting?: { reason?: string }; terminated?: { reason?: string } };
    }[];
  };
}

export interface DaemonSet extends KubeObject {
  spec?: { template?: { spec?: PodSpec } };
  status?: { desiredNumberScheduled?: number; numberReady?: number };
}

export interface Deployment extends KubeObject {
  spec?: { replicas?: number; template?: { spec?: PodSpec } };
  status?: { readyReplicas?: number };
}

export interface ConfigMap extends KubeObject {
  data?: Record<string, string>;
}

export interface Lease extends KubeObject {
  spec?: {
    holderIdentity?: string;
    leaseDurationSeconds?: number;
    leaseTransitions?: number;
    renewTime?: string;
  };
}

export interface Node extends KubeObject {
  spec?: { unschedulable?: boolean };
  status?: {
    conditions?: { type: string; status: string }[];
    addresses?: { type: string; address: string }[];
    nodeInfo?: { kubeletVersion?: string };
  };
}

export interface Service extends KubeObject {
  spec?: {
    type?: string;
    loadBalancerIP?: string;
    loadBalancerClass?: string;
    ports?: { port: number; protocol?: string }[];
  };
  status?: { loadBalancer?: { ingress?: { ip?: string; hostname?: string }[] } };
}

/** Headlamp wraps API objects in classes that keep the original under `jsonData`. */
export function unwrapKubeObject(item: unknown): unknown {
  return item && typeof item === 'object' && 'jsonData' in item ? item.jsonData : item;
}

/** Identifies an object within its kind. */
export function objectKey({ metadata }: KubeObject): string {
  return `${metadata.namespace ?? ''}/${metadata.name}`;
}

/** The last part of an image reference, without its registry, tag and digest. */
function imageName(image: string | undefined): string | undefined {
  return image?.split('/').pop()?.split(/[:@]/)[0];
}

/** The tag of an image reference, or the digest of one that is pinned without a tag. */
export function imageVersion(image: string | undefined): string {
  const [reference, digest] = (image?.split('/').pop() ?? '').split('@');
  return reference.split(':')[1] ?? digest ?? 'latest';
}

/**
 * Finds a container by the name of its image. Unlike names and labels, that is the same
 * for every way of installing kube-vip, and it survives a registry mirror.
 */
export function findContainer(spec: PodSpec | undefined, images: string[]): Container | undefined {
  return spec?.containers?.find(({ image }) => images.includes(imageName(image) ?? ''));
}

function hasCondition(object: Pod | Node, type: string): boolean {
  return object.status?.conditions?.some(c => c.type === type && c.status === 'True') ?? false;
}

export function isReady(object: Pod | Node): boolean {
  return hasCondition(object, 'Ready');
}

/** Why a pod is not running, or its phase. */
export function podState(pod: Pod): string {
  for (const { state } of pod.status?.containerStatuses ?? []) {
    const reason = state?.waiting?.reason ?? state?.terminated?.reason;
    if (reason) return reason;
  }
  return pod.status?.phase ?? 'Unknown';
}

export function podRestarts(pod: Pod): number {
  return pod.status?.containerStatuses?.reduce((sum, c) => sum + c.restartCount, 0) ?? 0;
}

export function isControlPlaneNode({ metadata }: Node): boolean {
  const labels = metadata.labels ?? {};
  return (
    'node-role.kubernetes.io/control-plane' in labels || 'node-role.kubernetes.io/master' in labels
  );
}

export function nodeInternalIP(node: Node): string {
  return node.status?.addresses?.find(a => a.type === 'InternalIP')?.address ?? '—';
}

/** Browser URL parsing canonicalizes valid IPv6 without changing DNS names. */
export function normalizeAddress(value: string): string {
  if (!value.includes(':') || !/^[a-f\d:.]+$/i.test(value)) return value;
  try {
    return new URL(`http://[${value}]/`).hostname.slice(1, -1);
  } catch {
    return value;
  }
}

export function labelAddress(value: string): string {
  return normalizeAddress(/^[a-f\d]{32}$/i.test(value) ? value.match(/.{4}/g)!.join(':') : value);
}
