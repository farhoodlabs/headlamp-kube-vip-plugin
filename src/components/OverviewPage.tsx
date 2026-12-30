/** Overview: is kube-vip healthy, what does it do and which node leads. */

import {
  Loader,
  NameValueTable,
  SectionBox,
  StatusLabel,
} from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import React from 'react';
import { health, Installation } from '../api/installations';
import { useConfiguration } from '../api/KubeVipDataContext';
import { CONTROL_PLANE_ROLE, electionMode, LeaseInfo, SERVICES_ROLE } from '../api/leases';
import { useText } from '../i18n';
import DataErrors from './common/DataErrors';
import { NamespacedLink, NodeLink, ObjectLink } from './common/links';
import NotInstalled from './common/NotInstalled';
import { HANDLED_COLUMNS } from './common/serviceColumns';
import { CompactTable, POD_COLUMNS } from './common/tables';

function Health({ workload }: { workload: { desired: number; ready: number } }) {
  const t = useText();
  const { status, text } = health(workload);
  return (
    <>
      <StatusLabel status={status}>{t(text)}</StatusLabel>{' '}
      {t('{{ready}} of {{desired}} ready', { ready: workload.ready, desired: workload.desired })}
    </>
  );
}

function Switch({ on }: { on: boolean | undefined }) {
  const t = useText();
  if (on === undefined) return <StatusLabel status="warning">{t('Unknown')}</StatusLabel>;
  return <StatusLabel status={on ? 'success' : ''}>{on ? t('On') : t('Off')}</StatusLabel>;
}

interface InstallationSectionProps {
  installation: Installation;
  leases: LeaseInfo[];
}

function InstallationSection({ installation, leases }: InstallationSectionProps) {
  const t = useText();
  const { kind, name, namespace, version, settings, pods } = installation;
  const leaderOf = (role: string) => {
    const mode = electionMode(installation, role);
    if (mode === 'none') return t('No election');
    if (mode === 'etcd') return t('External election (etcd)');
    if (mode === 'unknown') return t('Unknown');
    if (mode === 'per-service') return t('Elected per Service');
    const lock = leases.find(l =>
      l.consumers.some(c => c.installation === installation.key && c.role === role)
    );
    if (lock?.state === 'overdue')
      return <StatusLabel status="warning">{t('Renewal overdue')}</StatusLabel>;
    return <NodeLink name={lock?.leader} />;
  };
  const controlPlane = settings.switchValue('cp_enable');
  const services = settings.switchValue('svc_enable');

  return (
    <SectionBox title={name ?? t('Static pods in {{namespace}}', { namespace })}>
      <NameValueTable
        rows={[
          { name: t('Status'), value: <Health workload={installation} /> },
          {
            name: t('Runs as'),
            value: name ? (
              <>
                {kind} <NamespacedLink route="DaemonSet" namespace={namespace} name={name} />{' '}
                {t('in')} {namespace}
              </>
            ) : (
              t('Static pods')
            ),
          },
          { name: t('Version'), value: version },
          {
            name: t('Mode'),
            value:
              settings.modes
                .map(mode => (mode === 'Routing table' ? t('Routing table') : mode))
                .join(', ') ||
              (['vip_arp', 'bgp_enable', 'vip_routingtable', 'vip_wireguard'].some(name =>
                settings.unknown(name)
              )
                ? t('Unknown')
                : t('None set')),
          },
          { name: t('Control plane load balancing'), value: <Switch on={controlPlane} /> },
          {
            name: t('Control plane address'),
            value: settings.controlPlaneAddress ?? '—',
            hide: !controlPlane,
          },
          {
            name: t('Control plane leader'),
            value: leaderOf(CONTROL_PLANE_ROLE),
            hide: !controlPlane,
          },
          { name: t('Service load balancing'), value: <Switch on={services} /> },
          {
            name: t('Services leader'),
            value: leaderOf(SERVICES_ROLE),
            hide: !services,
          },
        ]}
      />
      {pods.length > 0 && <CompactTable columns={POD_COLUMNS} data={pods} />}
    </SectionBox>
  );
}

export default function OverviewPage() {
  const t = useText();
  const { installed, installations, cloudProvider, addressPools, services, leases, ...state } =
    useConfiguration();
  if (state.loading) return <Loader title={t('Loading kube-vip')} />;

  const handled = services.filter(({ notHandled }) => notHandled === null);
  return (
    <>
      <DataErrors errors={state.errors} />
      {installed === false && <NotInstalled />}
      {installations.map(installation => (
        <InstallationSection key={installation.key} installation={installation} leases={leases} />
      ))}
      {handled.length > 0 && (
        <SectionBox
          title={t('Services handled by kube-vip ({{total}})', { total: handled.length })}
        >
          <CompactTable columns={HANDLED_COLUMNS} data={handled} />
        </SectionBox>
      )}
      {cloudProvider && (
        <SectionBox title={t('Cloud provider')}>
          <NameValueTable
            rows={[
              { name: t('Status'), value: <Health workload={cloudProvider} /> },
              {
                name: t('Runs as'),
                value: (
                  <>
                    Deployment <ObjectLink route="Deployment" object={cloudProvider.deployment} />{' '}
                    {t('in')} {cloudProvider.deployment.metadata.namespace}
                  </>
                ),
              },
              { name: t('Version'), value: cloudProvider.version },
              {
                name: t('Address pools'),
                value: addressPools ? String(addressPools.pools.length) : t('Unavailable'),
              },
            ]}
          />
        </SectionBox>
      )}
    </>
  );
}
