import { StatusLabel } from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import React from 'react';
import { formatPorts, LoadBalancerService } from '../../api/services';
import { useText } from '../../i18n';
import { msg } from '../../messages';
import { NodeLink, ObjectLink } from './links';
import { ageColumn, Column } from './tables';

/** The addresses in use, plus a warning for those that were asked for but are not. */
export function Addresses({ info: { assigned, missing } }: { info: LoadBalancerService }) {
  const t = useText();
  return (
    <>
      {assigned.join(', ')}
      {assigned.length > 0 && missing.length > 0 && ' '}
      {missing.length > 0 && (
        <StatusLabel status="warning">
          {t('Requested {{addresses}}', { addresses: missing.join(', ') })}
        </StatusLabel>
      )}
      {assigned.length + missing.length === 0 && (
        <StatusLabel status="warning">{t('Pending')}</StatusLabel>
      )}
    </>
  );
}

const NAME: Column<LoadBalancerService> = {
  label: msg('Name'),
  value: ({ service }) => service.metadata.name,
  render: ({ service }) => <ObjectLink route="service" object={service} />,
  width: 'auto',
};

const NAMESPACE: Column<LoadBalancerService> = {
  label: msg('Namespace'),
  value: ({ service }) => service.metadata.namespace ?? '—',
};

const AGE = ageColumn<LoadBalancerService>(({ service }) => service);

export const HANDLED_COLUMNS: Column<LoadBalancerService>[] = [
  NAME,
  NAMESPACE,
  {
    label: msg('Address'),
    value: ({ assigned, missing }, t) => [...assigned, ...missing].join(', ') || t('Pending'),
    render: info => <Addresses info={info} />,
    width: 'auto',
  },
  { label: msg('Ports'), value: ({ service }) => formatPorts(service) },
  {
    label: msg('Announced by'),
    value: ({ host }) => host ?? '—',
    render: ({ host }) => <NodeLink name={host} />,
  },
  AGE,
];

export const OTHER_COLUMNS: Column<LoadBalancerService>[] = [
  NAME,
  NAMESPACE,
  { label: msg('Address'), value: ({ assigned }) => assigned.join(', ') || '—' },
  {
    label: msg('Why kube-vip does not handle it'),
    value: ({ notHandled, reasonValues }, t) => (notHandled ? t(notHandled, reasonValues) : ''),
  },
  AGE,
];
