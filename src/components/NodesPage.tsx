/** Nodes: where kube-vip runs, what each node leads and which addresses it announces. */

import { Loader, SectionBox, StatusLabel } from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import React, { useMemo } from 'react';
import {
  isControlPlaneNode,
  isReady,
  labelAddress,
  Node,
  nodeInternalIP,
  normalizeAddress,
  Pod,
} from '../api/k8s';
import { useNodeData } from '../api/KubeVipDataContext';
import { rolesOf } from '../api/leases';
import DataErrors from './common/DataErrors';
import { NodeLink, ObjectLink } from './common/links';
import NotInstalled from './common/NotInstalled';
import { ageColumn, Column, FullTable, PodStatus } from './common/tables';

const HAS_IP_LABEL = 'kube-vip.io/has-ip';

interface NodeRow {
  node: Node;
  pods: Pod[];
  leads: string[];
  addresses: string[];
}

function nodeStatus({ node }: NodeRow): string {
  const state = isReady(node) ? 'Ready' : 'Not ready';
  return node.spec?.unschedulable ? `${state}, cordoned` : state;
}

const COLUMNS: Column<NodeRow>[] = [
  {
    label: 'Name',
    value: ({ node }) => node.metadata.name,
    render: ({ node }) => <NodeLink name={node.metadata.name} />,
    width: 'auto',
  },
  { label: 'Role', value: ({ node }) => (isControlPlaneNode(node) ? 'Control plane' : 'Worker') },
  { label: 'Internal IP', value: ({ node }) => nodeInternalIP(node) },
  {
    label: 'Status',
    value: nodeStatus,
    render: row => (
      <StatusLabel
        status={!isReady(row.node) ? 'error' : row.node.spec?.unschedulable ? 'warning' : 'success'}
      >
        {nodeStatus(row)}
      </StatusLabel>
    ),
    width: 'auto',
  },
  {
    label: 'kube-vip pod',
    value: ({ pods }) => pods.map(pod => pod.metadata.name).join(', ') || '—',
    render: ({ pods }) =>
      pods.length === 0
        ? '—'
        : pods.map(pod => (
            <div key={pod.metadata.name}>
              <ObjectLink route="Pod" object={pod} /> <PodStatus pod={pod} />
            </div>
          )),
    width: 'auto',
  },
  { label: 'Leads', value: ({ leads }) => leads.join(', ') || '—' },
  { label: 'Announces', value: ({ addresses }) => addresses.join(', ') || '—' },
  ageColumn(({ node }) => node),
];

export default function NodesPage() {
  const { installed, installations, nodes, leases, services, loading, errors } = useNodeData();

  const rows = useMemo<NodeRow[]>(() => {
    const pods = installations.flatMap(installation => installation.pods);
    // A label can survive a transfer or missed renewal. Prefer the current lock.
    const managed = new Set(
      installations.flatMap(({ settings }) =>
        settings.controlPlaneAddress ? [normalizeAddress(settings.controlPlaneAddress)] : []
      )
    );
    return nodes
      .map(node => {
        const { name, labels } = node.metadata;
        const held = leases.filter(l => l.leader === name);
        const leads = [...new Set(held.flatMap(rolesOf))].sort();
        const labelled = labelAddress(labels?.[HAS_IP_LABEL] ?? '');
        const addresses = [
          ...held.flatMap(l =>
            l.consumers.flatMap(c => (c.address ? [normalizeAddress(c.address)] : []))
          ),
          ...(labelled && !managed.has(labelled) ? [labelled] : []),
          ...services
            .filter(({ notHandled, host }) => notHandled === null && host === name)
            .flatMap(({ assigned }) => assigned),
        ];
        return {
          node,
          pods: pods.filter(pod => pod.spec?.nodeName === name),
          leads,
          addresses: [...new Set(addresses)],
        };
      })
      .sort((a, b) => b.pods.length - a.pods.length);
  }, [installations, nodes, leases, services]);

  if (loading) return <Loader title="Loading nodes" />;

  return (
    <>
      <DataErrors errors={errors} />
      {installed === false && <NotInstalled />}
      {rows.length > 0 && (
        <SectionBox title={`Nodes (${rows.length})`}>
          <FullTable columns={COLUMNS} data={rows} />
        </SectionBox>
      )}
    </>
  );
}
