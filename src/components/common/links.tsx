/** Links from the plugin's pages to Headlamp's own pages. */

import { Link } from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import React from 'react';
import { KubeObject } from '../../api/k8s';

type NamespacedRoute = 'service' | 'Pod' | 'DaemonSet' | 'Deployment' | 'configMap' | 'lease';

interface NamespacedLinkProps {
  route: NamespacedRoute;
  namespace: string | undefined;
  name: string;
}

export function NamespacedLink({ route, namespace, name }: NamespacedLinkProps) {
  return (
    <Link routeName={route} params={{ namespace, name }}>
      {name}
    </Link>
  );
}

export function ObjectLink({ route, object }: { route: NamespacedRoute; object: KubeObject }) {
  const { name, namespace } = object.metadata;
  return <NamespacedLink route={route} namespace={namespace} name={name} />;
}

export function NodeLink({ name }: { name: string | undefined }) {
  if (!name) return <>—</>;
  return (
    <Link routeName="node" params={{ name }}>
      {name}
    </Link>
  );
}
