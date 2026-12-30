import { StatusLabel } from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import React from 'react';
import { formatPorts, LoadBalancerService } from '../../api/services';
import { NodeLink, ObjectLink } from './links';
import { ageColumn, Column } from './tables';

/** The addresses in use, plus a warning for those that were asked for but are not. */
export function Addresses({ info: { assigned, missing } }: { info: LoadBalancerService }) {
  return (
    <>
      {assigned.join(', ')}
      {assigned.length > 0 && missing.length > 0 && ' '}
      {missing.length > 0 && (
        <StatusLabel status="warning">Requested {missing.join(', ')}</StatusLabel>
      )}
      {assigned.length + missing.length === 0 && (
        <StatusLabel status="warning">Pending</StatusLabel>
      )}
    </>
  );
}

const NAME: Column<LoadBalancerService> = {
  label: 'Name',
  value: ({ service }) => service.metadata.name,
  render: ({ service }) => <ObjectLink route="service" object={service} />,
  width: 'auto',
};

const NAMESPACE: Column<LoadBalancerService> = {
  label: 'Namespace',
  value: ({ service }) => service.metadata.namespace ?? '—',
};

const AGE = ageColumn<LoadBalancerService>(({ service }) => service);

export const HANDLED_COLUMNS: Column<LoadBalancerService>[] = [
  NAME,
  NAMESPACE,
  {
    label: 'Address',
    value: ({ assigned, missing }) => [...assigned, ...missing].join(', ') || 'Pending',
    render: info => <Addresses info={info} />,
    width: 'auto',
  },
  { label: 'Ports', value: ({ service }) => formatPorts(service) },
  {
    label: 'Announced by',
    value: ({ host }) => host ?? '—',
    render: ({ host }) => <NodeLink name={host} />,
  },
  AGE,
];

export const OTHER_COLUMNS: Column<LoadBalancerService>[] = [
  NAME,
  NAMESPACE,
  { label: 'Address', value: ({ assigned }) => assigned.join(', ') || '—' },
  { label: 'Why kube-vip does not handle it', value: ({ notHandled }) => notHandled ?? '' },
  AGE,
];
