/** Tables of Kubernetes objects, built on Headlamp's. */

import {
  DateLabel,
  SimpleTable,
  StatusLabel,
  Table,
} from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import React, { useMemo } from 'react';
import { isReady, KubeObject, Pod, podRestarts, podState } from '../../api/k8s';
import { useText } from '../../i18n';
import { msg, Translate } from '../../messages';
import { NodeLink, ObjectLink } from './links';

export interface Column<T> {
  label: string;
  /** Used for sorting, searching and filtering, and shown unless `render` is given. */
  value: (item: T, t: Translate) => string | number;
  render?: (item: T, t: Translate) => React.ReactNode;
  width?: string | number;
}

/**
 * The time since a date. Headlamp before 0.43 goes on showing the first date a label was
 * given, so a new date gets a new label. Dates change when leases are renewed, and when
 * sorting a table puts another object in the same row.
 */
export function Since({ date }: { date: string }) {
  return <DateLabel key={date} date={date} format="mini" />;
}

/** Sorts by creation time, which orders ages correctly where their text would not. */
export function ageColumn<T>(getObject: (item: T) => KubeObject): Column<T> {
  const created = (item: T) => getObject(item).metadata.creationTimestamp;
  return {
    label: msg('Age'),
    value: item => -new Date(created(item) ?? 0).getTime(),
    render: item => <Since date={created(item) ?? ''} />,
    width: 'min-content',
  };
}

interface TableProps<T> {
  columns: Column<T>[];
  data: T[];
}

/** A sortable table for the few rows of a section on a larger page. */
export function CompactTable<T extends object>({ columns, data }: TableProps<T>) {
  const t = useText();
  const tableColumns = useMemo(
    () =>
      columns.map(({ label, value, render, width }) => ({
        label: t(label),
        getter: (item: T) => (render ?? value)(item, t),
        sort: (item: T) => value(item, t),
        gridTemplate: width ?? 1,
      })),
    [columns, t]
  );
  return <SimpleTable columns={tableColumns} data={data} />;
}

// Headlamp memoizes headers by column ID. Subscribe inside the header so
// changing the language also updates a table which is already mounted.
function ColumnLabel({ label }: { label: string }) {
  const t = useText();
  return <>{t(label)}</>;
}

/** A table that can be sorted, searched and filtered, for pages that list everything. */
export function FullTable<T extends object>({ columns, data }: TableProps<T>) {
  const t = useText();
  const tableColumns = useMemo(
    () =>
      columns.map(({ label, value, render, width }) => {
        // A number that is rendered as something else is only there to sort by.
        const searchable = !(render && data.length > 0 && typeof value(data[0], t) === 'number');
        return {
          id: label,
          header: t(label),
          Header: <ColumnLabel label={label} />,
          accessorFn: (item: T) => value(item, t),
          gridTemplate: width ?? 1,
          enableGlobalFilter: searchable,
          enableColumnFilter: searchable,
          ...(render && {
            Cell: ({ row }: { row: { original: T } }) => <>{render(row.original, t)}</>,
          }),
        };
      }),
    [columns, data, t]
  );
  // Headlamp caches accessor values by row and column ID. Recompute those
  // values when the language changes, preserving filters and sorting.
  const rows = useMemo(() => data.slice(), [data, t]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Table columns={tableColumns} data={rows} enableFacetedValues />;
}

export function PodStatus({ pod }: { pod: Pod }) {
  const t = useText();
  const ready = isReady(pod);
  const text = podState(pod);
  return (
    <StatusLabel status={ready ? 'success' : text === 'Pending' ? 'warning' : 'error'}>
      {!ready && text === 'Running'
        ? t('Not ready')
        : text === 'Pending'
        ? t('Pending')
        : text === 'Unknown'
        ? t('Unknown')
        : text}
    </StatusLabel>
  );
}

export const POD_COLUMNS: Column<Pod>[] = [
  {
    label: msg('Pod'),
    value: pod => pod.metadata.name,
    render: pod => <ObjectLink route="Pod" object={pod} />,
    width: 'auto',
  },
  {
    label: msg('Node'),
    value: pod => pod.spec?.nodeName ?? '—',
    render: pod => <NodeLink name={pod.spec?.nodeName} />,
  },
  { label: msg('Status'), value: podState, render: pod => <PodStatus pod={pod} /> },
  { label: msg('Restarts'), value: podRestarts, width: 'min-content' },
  ageColumn(pod => pod),
];
