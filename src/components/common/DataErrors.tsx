import {
  NameValueTable,
  SectionBox,
  StatusLabel,
} from '@kinvolk/headlamp-plugin/lib/CommonComponents';
import React from 'react';
import { ResourceError } from '../../api/KubeVipDataContext';
import { useText } from '../../i18n';
import { Translate } from '../../messages';

function describe({ resource, status, message }: ResourceError, t: Translate): string {
  switch (status) {
    case 401:
      return t('You are not signed in to this cluster, or your session has expired.');
    case 403:
      return t(
        'You do not have permission to list {{resource}}. The plugin needs the "list" and "watch" verbs on it.',
        { resource }
      );
    default: {
      const reason = message === 'Unknown error' ? t('Unknown error') : message;
      return status ? `${reason} (HTTP ${status})` : reason;
    }
  }
}

/** Explains which lists could not be loaded and why. Renders nothing without errors. */
export default function DataErrors({ errors }: { errors: ResourceError[] }) {
  const t = useText();
  if (errors.length === 0) return null;
  return (
    <SectionBox title={t('Some data could not be loaded')}>
      <NameValueTable
        rows={errors.map(error => ({
          name: error.resource,
          value: (
            <>
              <StatusLabel status="error">
                {error.status === 403 ? t('No permission') : t('Error')}
              </StatusLabel>{' '}
              {describe(error, t)}{' '}
              {error.namespace && t('(namespace {{namespace}})', { namespace: error.namespace })}
            </>
          ),
        }))}
      />
    </SectionBox>
  );
}
