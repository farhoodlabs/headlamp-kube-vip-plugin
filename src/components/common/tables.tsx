/** Tables of Kubernetes objects, built on Headlamp's. */

import {
  DateLabel,
  SimpleTable,
  StatusLabel,
  Table,
} from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import React, { useMemo } from 'react';
import { isReady, KubeObject, Pod, podRestarts, podState } from '../../api/k8s';
import { NodeLink, ObjectLink } from './links';

export interface Column<T> {
  label: string;
  /** Used for sorting, searching and filtering, and shown unless `render` is given. */
  value: (item: T) => string | number;
  render?: (item: T) => React.ReactNode;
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
    label: 'Age',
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
  const tableColumns = useMemo(
    () =>
      columns.map(({ label, value, render, width }) => ({
        label,
        getter: render ?? value,
        sort: (item: T) => value(item),
        gridTemplate: width ?? 1,
      })),
    [columns]
  );
  return <SimpleTable columns={tableColumns} data={data} />;
}

/** A table that can be sorted, searched and filtered, for pages that list everything. */
export function FullTable<T extends object>({ columns, data }: TableProps<T>) {
  const tableColumns = useMemo(
    () =>
      columns.map(({ label, value, render, width }) => {
        // A number that is rendered as something else is only there to sort by.
        const searchable = !(render && data.length > 0 && typeof value(data[0]) === 'number');
        return {
          id: label,
          header: label,
          accessorFn: value,
          gridTemplate: width ?? 1,
          enableGlobalFilter: searchable,
          enableColumnFilter: searchable,
          ...(render && {
            Cell: ({ row }: { row: { original: T } }) => <>{render(row.original)}</>,
          }),
        };
      }),
    [columns, data]
  );
  return <Table columns={tableColumns} data={data} enableFacetedValues />;
}

export function PodStatus({ pod }: { pod: Pod }) {
  const ready = isReady(pod);
  const text = podState(pod);
  return (
    <StatusLabel status={ready ? 'success' : text === 'Pending' ? 'warning' : 'error'}>
      {ready || text !== 'Running' ? text : 'Not ready'}
    </StatusLabel>
  );
}

export const POD_COLUMNS: Column<Pod>[] = [
  {
    label: 'Pod',
    value: pod => pod.metadata.name,
    render: pod => <ObjectLink route="Pod" object={pod} />,
    width: 'auto',
  },
  {
    label: 'Node',
    value: pod => pod.spec?.nodeName ?? '—',
    render: pod => <NodeLink name={pod.spec?.nodeName} />,
  },
  { label: 'Status', value: podState, render: pod => <PodStatus pod={pod} /> },
  { label: 'Restarts', value: podRestarts, width: 'min-content' },
  ageColumn(pod => pod),
];
