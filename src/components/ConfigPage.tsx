/** Configuration: kube-vip's settings, the cloud provider's address pools and the leases. */

import {
  DateLabel,
  Loader,
  NameValueTable,
  SectionBox,
  StatusLabel,
} from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import React from 'react';
import { useKubeVipContext } from '../api/KubeVipDataContext';
import { LeaseInfo } from '../api/leases';
import { AddressPool } from '../api/pools';
import { Setting } from '../api/settings';
import DataErrors from './common/DataErrors';
import { NamespacedLink, NodeLink, ObjectLink } from './common/links';
import NotInstalled from './common/NotInstalled';
import { Column, CompactTable } from './common/tables';

function settingValue({ value, source }: Setting): React.ReactNode {
  if (value === undefined) return source;
  if (value === 'true') return <StatusLabel status="success">On</StatusLabel>;
  return value === 'false' ? 'Off' : value;
}

const POOL_COLUMNS: Column<AddressPool>[] = [
  { label: 'For', value: ({ namespace }) => namespace ?? 'All namespaces' },
  { label: 'Type', value: ({ kind }) => kind },
  { label: 'Addresses', value: ({ addresses }) => addresses, width: 'auto' },
];

const LEASE_COLUMNS: Column<LeaseInfo>[] = [
  {
    label: 'Lease',
    value: ({ lease }) => lease.metadata.name,
    render: ({ lease }) => <ObjectLink route="lease" object={lease} />,
    width: 'auto',
  },
  { label: 'Namespace', value: ({ lease }) => lease.metadata.namespace ?? '—' },
  { label: 'For', value: ({ role }) => role ?? 'Not in use' },
  {
    label: 'Leader',
    value: ({ leader }) => leader ?? '—',
    render: ({ role, leader }) =>
      role && !leader ? (
        <StatusLabel status="warning">Expired</StatusLabel>
      ) : (
        <NodeLink name={leader} />
      ),
  },
  { label: 'Changes of leader', value: ({ lease }) => lease.spec?.leaseTransitions ?? 0 },
  {
    label: 'Renewed',
    value: ({ lease }) => -new Date(lease.spec?.renewTime ?? 0).getTime(),
    render: ({ lease }) =>
      lease.spec?.renewTime ? <DateLabel date={lease.spec.renewTime} format="mini" /> : 'Never',
    width: 'min-content',
  },
];

export default function ConfigPage() {
  const { installed, installations, cloudProvider, addressPools, leases, loading, errors } =
    useKubeVipContext();
  if (loading) return <Loader title="Loading configuration" />;

  const relevantErrors = errors.filter(({ resource }) =>
    ['daemonsets', 'pods', 'deployments', 'configmaps', 'leases'].includes(resource)
  );
  const { pools, options } = addressPools;

  return (
    <>
      <DataErrors errors={relevantErrors} />
      {installed === false && <NotInstalled />}

      {installations.map(({ key, name, namespace, settings }) => (
        <SectionBox key={key} title={`Settings of ${name ?? `the static pods in ${namespace}`}`}>
          <NameValueTable
            rows={[
              ...settings.list().map(setting => ({
                name: setting.label,
                value: settingValue(setting),
              })),
              {
                name: 'Also set by',
                value: settings.externalSources.join(', '),
                hide: settings.externalSources.length === 0,
              },
            ]}
          />
        </SectionBox>
      ))}

      {(cloudProvider || pools.length > 0) && (
        <SectionBox title="Address pools">
          {cloudProvider && (
            <NameValueTable
              rows={[
                {
                  name: 'ConfigMap',
                  value: (
                    <>
                      <NamespacedLink route="configMap" {...cloudProvider.configMap} /> in{' '}
                      {cloudProvider.configMap.namespace}
                    </>
                  ),
                },
                ...options,
              ]}
            />
          )}
          {pools.length > 0 ? (
            <CompactTable columns={POOL_COLUMNS} data={pools} />
          ) : (
            <NameValueTable rows={[{ name: 'Status', value: 'No address pools are set.' }]} />
          )}
        </SectionBox>
      )}

      {leases.length > 0 && (
        <SectionBox title="Leader election">
          <CompactTable columns={LEASE_COLUMNS} data={leases} />
        </SectionBox>
      )}
    </>
  );
}
