/** Configuration: kube-vip's settings, the cloud provider's address pools and the leases. */

import {
  Loader,
  NameValueTable,
  SectionBox,
  StatusLabel,
} from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import React from 'react';
import { useConfiguration } from '../api/KubeVipDataContext';
import { LeaseInfo, roleLabel, rolesOf } from '../api/leases';
import { AddressPool } from '../api/pools';
import { Setting } from '../api/settings';
import { useText } from '../i18n';
import { msg, Translate } from '../messages';
import DataErrors from './common/DataErrors';
import { NamespacedLink, NodeLink, ObjectLink } from './common/links';
import NotInstalled from './common/NotInstalled';
import { Column, CompactTable, Since } from './common/tables';

function settingValue({ value, source }: Setting, t: Translate): React.ReactNode {
  if (value === undefined) return source;
  if (value === 'true') return <StatusLabel status="success">{t('On')}</StatusLabel>;
  return value === 'false' ? t('Off') : value === 'Hidden' ? t('Hidden') : value;
}

const POOL_COLUMNS: Column<AddressPool>[] = [
  { label: msg('For'), value: ({ namespace }, t) => namespace ?? t('All namespaces') },
  { label: msg('Type'), value: ({ kind }, t) => (kind === 'Range' ? t('Range') : kind) },
  {
    label: msg('Addresses'),
    value: ({ addresses }, t) => addresses.replace(/From DHCP/g, t('From DHCP')),
    width: 'auto',
  },
];

const LEASE_COLUMNS: Column<LeaseInfo>[] = [
  {
    label: msg('Lease'),
    value: ({ lease }) => lease.metadata.name,
    render: ({ lease }) => <ObjectLink route="lease" object={lease} />,
    width: 'auto',
  },
  { label: msg('Namespace'), value: ({ lease }) => lease.metadata.namespace ?? '—' },
  {
    label: msg('For'),
    value: (info, t) =>
      rolesOf(info)
        .map(role => roleLabel(role, t))
        .join(', ') || t('Not in use'),
  },
  {
    label: msg('Leader'),
    value: ({ leader }) => leader ?? '—',
    render: ({ state, leader, lease }, t) =>
      state === 'overdue' ? (
        <StatusLabel status="warning">
          {t('Renewal overdue (last holder {{holder}})', {
            holder: lease.spec?.holderIdentity ?? '—',
          })}
        </StatusLabel>
      ) : state === 'expired' ? (
        <StatusLabel status="warning">{t('Expired')}</StatusLabel>
      ) : (
        <NodeLink name={leader} />
      ),
  },
  { label: msg('Changes of leader'), value: ({ lease }) => lease.spec?.leaseTransitions ?? 0 },
  {
    label: msg('Renewed'),
    value: ({ lease }) => -new Date(lease.spec?.renewTime ?? 0).getTime(),
    render: ({ lease }, t) =>
      lease.spec?.renewTime ? <Since date={lease.spec.renewTime} /> : t('Never'),
    width: 'min-content',
  },
];

export default function ConfigPage() {
  const t = useText();
  const { installed, installations, cloudProvider, addressPools, leases, loading, errors } =
    useConfiguration();
  if (loading) return <Loader title={t('Loading configuration')} />;

  const { pools, options } = addressPools ?? { pools: [], options: [] };

  return (
    <>
      <DataErrors errors={errors} />
      {installed === false && <NotInstalled />}

      {installations.map(({ key, name, namespace, settings }) => (
        <SectionBox
          key={key}
          title={
            name
              ? t('Settings of {{name}}', { name })
              : t('Settings of the static pods in {{namespace}}', { namespace })
          }
        >
          <NameValueTable
            rows={[
              ...settings.list(t).map(setting => ({
                name: setting.label,
                value: settingValue(setting, t),
              })),
              {
                name: t('Also set by'),
                value: settings.externalSources.join(', '),
                hide: settings.externalSources.length === 0,
              },
            ]}
          />
        </SectionBox>
      ))}

      {(cloudProvider || pools.length > 0) && (
        <SectionBox title={t('Address pools')}>
          {cloudProvider && (
            <NameValueTable
              rows={[
                {
                  name: 'ConfigMap',
                  value: (
                    <>
                      <NamespacedLink route="configMap" {...cloudProvider.configMap} /> {t('in')}{' '}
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
            <NameValueTable
              rows={[
                {
                  name: t('Status'),
                  value: addressPools ? t('No address pools are set.') : t('Unavailable'),
                },
              ]}
            />
          )}
        </SectionBox>
      )}

      {leases.length > 0 && (
        <SectionBox title={t('Leader election')}>
          <CompactTable columns={LEASE_COLUMNS} data={leases} />
        </SectionBox>
      )}
    </>
  );
}
