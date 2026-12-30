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
import DataErrors from './common/DataErrors';
import { NamespacedLink, NodeLink, ObjectLink } from './common/links';
import NotInstalled from './common/NotInstalled';
import { HANDLED_COLUMNS } from './common/serviceColumns';
import { CompactTable, POD_COLUMNS } from './common/tables';

function Health({ workload }: { workload: { desired: number; ready: number } }) {
  const { status, text } = health(workload);
  return (
    <>
      <StatusLabel status={status}>{text}</StatusLabel> {workload.ready} of {workload.desired} ready
    </>
  );
}

function Switch({ on }: { on: boolean | undefined }) {
  if (on === undefined) return <StatusLabel status="warning">Unknown</StatusLabel>;
  return <StatusLabel status={on ? 'success' : ''}>{on ? 'On' : 'Off'}</StatusLabel>;
}

interface InstallationSectionProps {
  installation: Installation;
  leases: LeaseInfo[];
}

function InstallationSection({ installation, leases }: InstallationSectionProps) {
  const { kind, name, namespace, version, settings, pods } = installation;
  const leaderOf = (role: string) => {
    const mode = electionMode(installation, role);
    if (mode === 'none') return 'No election';
    if (mode === 'etcd') return 'External election (etcd)';
    if (mode === 'unknown') return 'Unknown';
    if (mode === 'per-service') return 'Elected per Service';
    const lock = leases.find(l =>
      l.consumers.some(c => c.installation === installation.key && c.role === role)
    );
    if (lock?.state === 'overdue')
      return <StatusLabel status="warning">Renewal overdue</StatusLabel>;
    return <NodeLink name={lock?.leader} />;
  };
  const controlPlane = settings.switchValue('cp_enable');
  const services = settings.switchValue('svc_enable');

  return (
    <SectionBox title={name ?? `Static pods in ${namespace}`}>
      <NameValueTable
        rows={[
          { name: 'Status', value: <Health workload={installation} /> },
          {
            name: 'Runs as',
            value: name ? (
              <>
                {kind} <NamespacedLink route="DaemonSet" namespace={namespace} name={name} /> in{' '}
                {namespace}
              </>
            ) : (
              kind
            ),
          },
          { name: 'Version', value: version },
          {
            name: 'Mode',
            value:
              settings.modes.join(', ') ||
              (['vip_arp', 'bgp_enable', 'vip_routingtable', 'vip_wireguard'].some(name =>
                settings.unknown(name)
              )
                ? 'Unknown'
                : 'None set'),
          },
          { name: 'Control plane load balancing', value: <Switch on={controlPlane} /> },
          {
            name: 'Control plane address',
            value: settings.controlPlaneAddress ?? '—',
            hide: !controlPlane,
          },
          {
            name: 'Control plane leader',
            value: leaderOf(CONTROL_PLANE_ROLE),
            hide: !controlPlane,
          },
          { name: 'Service load balancing', value: <Switch on={services} /> },
          {
            name: 'Services leader',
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
  const { installed, installations, cloudProvider, addressPools, services, leases, ...state } =
    useConfiguration();
  if (state.loading) return <Loader title="Loading kube-vip" />;

  const handled = services.filter(({ notHandled }) => notHandled === null);
  return (
    <>
      <DataErrors errors={state.errors} />
      {installed === false && <NotInstalled />}
      {installations.map(installation => (
        <InstallationSection key={installation.key} installation={installation} leases={leases} />
      ))}
      {handled.length > 0 && (
        <SectionBox title={`Services handled by kube-vip (${handled.length})`}>
          <CompactTable columns={HANDLED_COLUMNS} data={handled} />
        </SectionBox>
      )}
      {cloudProvider && (
        <SectionBox title="Cloud provider">
          <NameValueTable
            rows={[
              { name: 'Status', value: <Health workload={cloudProvider} /> },
              {
                name: 'Runs as',
                value: (
                  <>
                    Deployment <ObjectLink route="Deployment" object={cloudProvider.deployment} />{' '}
                    in {cloudProvider.deployment.metadata.namespace}
                  </>
                ),
              },
              { name: 'Version', value: cloudProvider.version },
              {
                name: 'Address pools',
                value: addressPools ? String(addressPools.pools.length) : 'Unavailable',
              },
            ]}
          />
        </SectionBox>
      )}
    </>
  );
}
