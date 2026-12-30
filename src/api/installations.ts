/** Finds kube-vip and its cloud provider, however they were installed. */

import { msg } from '../messages';
import {
  DaemonSet,
  Deployment,
  EnvVar,
  findContainer,
  imageVersion,
  isReady,
  objectKey,
  Pod,
} from './k8s';
import { KubeVipSettings } from './settings';

/** Where static pods run, and where kube-vip's own manifests and chart install it. */
export const DEFAULT_NAMESPACE = 'kube-system';

const KUBE_VIP_IMAGES = ['kube-vip', 'kube-vip-iptables'];
const CLOUD_PROVIDER_IMAGES = ['kube-vip-cloud-provider'];

/**
 * One kube-vip workload. A cluster can have several, such as static pods for the control
 * plane and a DaemonSet for Services.
 */
export interface Installation {
  /** Unique among the installations. */
  key: string;
  kind: 'DaemonSet' | 'Static pods';
  /** Name of the DaemonSet; static pods have no common name. */
  name?: string;
  namespace: string;
  version: string;
  settings: KubeVipSettings;
  pods: Pod[];
  desired: number;
  ready: number;
}

export interface CloudProvider {
  deployment: Deployment;
  version: string;
  desired: number;
  ready: number;
  /** The ConfigMap with its address pools. */
  configMap: { namespace: string; name: string };
}

export function isKubeVipDaemonSet(daemonSet: DaemonSet): boolean {
  return findContainer(daemonSet.spec?.template?.spec, KUBE_VIP_IMAGES) !== undefined;
}

/** Groups the kube-vip pods by the workload they belong to. */
export function findInstallations(daemonSets: DaemonSet[], pods: Pod[]): Installation[] {
  const podsByOwner = new Map<string, Pod[]>();
  for (const pod of pods) {
    if (!findContainer(pod.spec, KUBE_VIP_IMAGES)) continue;
    if (pod.status?.phase === 'Succeeded' || pod.status?.phase === 'Failed') continue;
    const owners = pod.metadata.ownerReferences ?? [];
    const owner = owners.find(({ kind }) => kind === 'DaemonSet')?.name;
    const mirror = pod.metadata.annotations?.['kubernetes.io/config.mirror'];
    if (!owner && !owners.some(ref => ref.kind === 'Node') && !(mirror && owners.length === 0))
      continue;
    const key = `${pod.metadata.namespace}/${owner ?? ''}`;
    podsByOwner.set(key, [...(podsByOwner.get(key) ?? []), pod]);
  }

  const installations: Installation[] = [];
  for (const daemonSet of daemonSets.filter(isKubeVipDaemonSet)) {
    const key = objectKey(daemonSet);
    const container = findContainer(daemonSet.spec?.template?.spec, KUBE_VIP_IMAGES);
    installations.push({
      key,
      kind: 'DaemonSet',
      name: daemonSet.metadata.name,
      namespace: daemonSet.metadata.namespace ?? '',
      version: imageVersion(container?.image),
      settings: new KubeVipSettings(container),
      pods: podsByOwner.get(key) ?? [],
      desired: daemonSet.status?.desiredNumberScheduled ?? 0,
      ready: daemonSet.status?.numberReady ?? 0,
    });
    podsByOwner.delete(key);
  }

  // What is left are static pods, or pods of DaemonSets that could not be listed.
  for (const [key, ownPods] of podsByOwner) {
    const [namespace, name] = key.split('/');
    const container = findContainer(ownPods[0].spec, KUBE_VIP_IMAGES);
    installations.push({
      key,
      kind: name ? 'DaemonSet' : 'Static pods',
      name: name || undefined,
      namespace,
      version: imageVersion(container?.image),
      settings: new KubeVipSettings(container),
      pods: ownPods,
      desired: ownPods.length,
      ready: ownPods.filter(isReady).length,
    });
  }
  return installations.sort((a, b) => a.key.localeCompare(b.key));
}

export function findCloudProvider(deployments: Deployment[]): CloudProvider | null {
  for (const deployment of deployments) {
    const container = findContainer(deployment.spec?.template?.spec, CLOUD_PROVIDER_IMAGES);
    if (!container) continue;
    const env = (name: string) => container.env?.find((e: EnvVar) => e.name === name)?.value;
    return {
      deployment,
      version: imageVersion(container.image),
      desired: deployment.spec?.replicas ?? 1,
      ready: deployment.status?.readyReplicas ?? 0,
      configMap: {
        namespace: env('KUBEVIP_NAMESPACE') || DEFAULT_NAMESPACE,
        name: env('KUBEVIP_CONFIG_MAP') || 'kubevip',
      },
    };
  }
  return null;
}

/** Whether everything that should run does, as a Headlamp status. */
export function health({ desired, ready }: { desired: number; ready: number }): {
  status: 'success' | 'warning' | 'error';
  text: string;
} {
  if (desired === 0) return { status: 'warning', text: msg('No pods scheduled') };
  if (ready >= desired) return { status: 'success', text: msg('Healthy') };
  if (ready > 0) return { status: 'warning', text: msg('Degraded') };
  return { status: 'error', text: msg('Not ready') };
}
