/**
 * KubeVipDataContext — shared data provider for the plugin's pages.
 *
 * Everything is read through Headlamp's `useList` hooks, which cache each list, share it
 * between mounted components and keep it current. The context value is the raw JSON of
 * those objects, filtered to what belongs to kube-vip.
 */

import { K8s } from '@kinvolk/headlamp-plugin/lib';
import React, { createContext, useContext, useMemo, useState } from 'react';
import {
  DEFAULT_NAMESPACE,
  findCloudProvider,
  findInstallations,
  Installation,
  isKubeVipDaemonSet,
} from './installations';
import {
  ConfigMap,
  DaemonSet,
  Deployment,
  Lease,
  Node,
  Pod,
  Service,
  unwrapKubeObject,
} from './k8s';
import { describeLeases, leaseNamespaces } from './leases';
import { parsePools } from './pools';
import { describeService, isLoadBalancer, LoadBalancerService } from './services';

/** The lists the plugin loads, named as in Kubernetes RBAC rules. */
export type ResourceName =
  | 'daemonsets'
  | 'pods'
  | 'deployments'
  | 'configmaps'
  | 'services'
  | 'nodes'
  | 'leases';

export interface ResourceError {
  resource: ResourceName;
  /** HTTP status, when the API server answered. */
  status?: number;
  message: string;
  namespace?: string;
}

interface LoadedList<T> {
  items: T[];
  /** Nothing has arrived yet. */
  loading: boolean;
  /** A request is under way, so the items of some namespaces can still be missing. */
  fetching: boolean;
  errors: ResourceError[];
}

type ListResult = Iterable<unknown> & [unknown[] | null, Partial<ResourceError> | null];

/** Turns the result of a `useList` hook into unwrapped, typed items. */
function useLoadedList<T>(
  resource: ResourceName,
  result: ListResult & { isFetching: boolean; errors?: Partial<ResourceError>[] | null }
): LoadedList<T> {
  const [items, error] = result as ListResult;
  const unwrapped = useMemo(() => (items ?? []).map(unwrapKubeObject) as T[], [items]);
  return {
    items: unwrapped,
    loading: items === null && !error,
    fetching: result.isFetching,
    errors: (result.errors?.length ? result.errors : error ? [error] : []).map(
      ({ status, message, namespace }) => ({
        resource,
        status,
        namespace,
        message: message || 'Unknown error',
      })
    ),
  };
}

/**
 * Whether there is nothing complete to show yet. The first load waits for every request.
 * Later ones, such as polling, happen in the background.
 */
function useFirstLoad(lists: Pick<LoadedList<unknown>, 'loading' | 'fetching'>[]): boolean {
  const [loadedOnce, setLoadedOnce] = useState(false);
  const loading = lists.some(list => list.loading);
  const complete = !loading && !lists.some(list => list.fetching);
  if (complete && !loadedOnce) setLoadedOnce(true);
  return loading || !(complete || loadedOnce);
}

export interface KubeVipInstallations {
  /** Whether kube-vip runs in the cluster, or null when that could not be determined. */
  installed: boolean | null;
  installations: Installation[];
  /** True until there is a complete answer to show. */
  loading: boolean;
  errors: ResourceError[];
}

/** Finds the kube-vip workloads. Needs no provider, so it also serves Headlamp's own pages. */
export function useKubeVipInstallations(): KubeVipInstallations {
  const { DaemonSet: DaemonSets, Pod: Pods } = K8s.ResourceClasses;
  const daemonSets = useLoadedList<DaemonSet>('daemonsets', DaemonSets.useList());
  // Static pods run in kube-system. Listing the pods of the whole cluster would be slow.
  const namespaces = useMemo(() => {
    const found = daemonSets.items
      .filter(isKubeVipDaemonSet)
      .map(({ metadata }) => metadata.namespace ?? DEFAULT_NAMESPACE);
    return [...new Set([DEFAULT_NAMESPACE, ...found])].sort();
  }, [daemonSets.items]);
  const pods = useLoadedList<Pod>('pods', Pods.useList({ namespace: namespaces }));
  const installations = useMemo(
    () => findInstallations(daemonSets.items, pods.items),
    [daemonSets.items, pods.items]
  );

  const errors = [...daemonSets.errors, ...pods.errors];
  return {
    installed: installations.length > 0 || (errors.length > 0 ? null : false),
    installations,
    loading: useFirstLoad([daemonSets, pods]),
    errors,
  };
}

export interface KubeVipContextValue extends KubeVipInstallations {
  services: LoadBalancerService[];
}

const KubeVipContext = createContext<KubeVipContextValue | null>(null);

export function useKubeVipContext(): KubeVipContextValue {
  const ctx = useContext(KubeVipContext);
  if (!ctx) {
    throw new Error('useKubeVipContext must be used within a KubeVipDataProvider');
  }
  return ctx;
}

/** kube-vip renews its leases every few seconds, so they are polled rather than watched. */
const LEASE_POLL_MS = 10_000;

export function KubeVipDataProvider({ children }: { children: React.ReactNode }) {
  const resources = K8s.ResourceClasses;
  const kubeVip = useKubeVipInstallations();
  const { installations } = kubeVip;
  const complete = kubeVip.errors.length === 0;

  const allServices = useLoadedList<Service>('services', resources.Service.useList());
  const services = useMemo(
    () =>
      allServices.items
        .filter(isLoadBalancer)
        .map(service => describeService(service, installations, complete)),
    [allServices.items, installations, complete]
  );

  const value = {
    ...kubeVip,
    services,
    loading: useFirstLoad([allServices, { loading: kubeVip.loading, fetching: false }]),
    errors: [...kubeVip.errors, ...allServices.errors],
  };
  return <KubeVipContext.Provider value={value}>{children}</KubeVipContext.Provider>;
}

/** Subscribe only to the data a route displays. Headlamp shares the cached lists. */
export function useLeadership() {
  const ctx = useKubeVipContext();
  const { installations, services } = ctx;
  const resources = K8s.ResourceClasses;
  const namespaces = useMemo(
    () => leaseNamespaces(installations, services),
    [installations, services]
  );
  const allLeases = useLoadedList<Lease>(
    'leases',
    resources.Lease.useList({ namespace: namespaces, refetchInterval: LEASE_POLL_MS })
  );
  // Compared with the time they were loaded, so that paused polling does not expire them.
  const leasesLoadedAt = useMemo(
    () => Date.now(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allLeases.items]
  );
  const leases = useMemo(
    () => describeLeases(allLeases.items, installations, services, leasesLoadedAt),
    [allLeases.items, installations, services, leasesLoadedAt]
  );

  return {
    ...ctx,
    leases,
    loading: useFirstLoad([allLeases, { loading: ctx.loading, fetching: false }]),
    errors: [...ctx.errors, ...allLeases.errors],
  };
}

export function useNodeData() {
  const ctx = useLeadership();
  const nodes = useLoadedList<Node>('nodes', K8s.ResourceClasses.Node.useList());
  return {
    ...ctx,
    nodes: nodes.items,
    loading: useFirstLoad([nodes, { loading: ctx.loading, fetching: false }]),
    errors: [...ctx.errors, ...nodes.errors],
  };
}

export function useConfiguration() {
  const ctx = useLeadership();
  const resources = K8s.ResourceClasses;
  const deployments = useLoadedList<Deployment>('deployments', resources.Deployment.useList());
  const cloudProvider = useMemo(() => findCloudProvider(deployments.items), [deployments.items]);
  const poolSource = cloudProvider?.configMap ?? { namespace: DEFAULT_NAMESPACE, name: 'kubevip' };
  const configMaps = useLoadedList<ConfigMap>(
    'configmaps',
    resources.ConfigMap.useList({
      namespace: poolSource.namespace,
      fieldSelector: `metadata.name=${poolSource.name}`,
    })
  );
  const addressPools =
    configMaps.errors.length || deployments.errors.length
      ? null
      : parsePools(configMaps.items[0]?.data);
  return {
    ...ctx,
    cloudProvider,
    addressPools,
    loading: useFirstLoad([deployments, configMaps, { loading: ctx.loading, fetching: false }]),
    errors: [...ctx.errors, ...deployments.errors, ...configMaps.errors],
  };
}
