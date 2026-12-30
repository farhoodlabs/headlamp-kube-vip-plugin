import i18next from '@kinvolk/headlamp-plugin/lib/i18n/config';
import { initializePluginI18n } from '@kinvolk/headlamp-plugin/lib/plugin/pluginI18n';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { expect, it, vi } from 'vitest';
import es from '../../locales/es/translation.json';
import { servicesOnly } from '../test/fixtures';
import { fakeApi, renderPage } from '../test/harness';
import ServicesPage from './ServicesPage';

it('loads the packaged locale, updates tables and falls back to English', async () => {
  const fetchLocale = vi.fn(async () => Response.json(es));
  vi.stubGlobal('fetch', fetchLocale);
  await initializePluginI18n(
    'kube-vip',
    { name: 'kube-vip', headlamp: { i18n: ['es'] } },
    '/plugins/headlamp-kube-vip'
  );
  expect(fetchLocale).toHaveBeenCalledWith(expect.stringContaining('/locales/es/translation.json'));
  fakeApi(servicesOnly);
  renderPage(<ServicesPage />);
  await screen.findByText('Services handled by kube-vip (3)');
  await act(async () => {
    await i18next.changeLanguage('es');
  });
  await screen.findByText('Services gestionados por kube-vip (3)');
  await screen.findByText('Usa la clase de balanceador de carga example.com/lb');
  expect(screen.getByText('192.0.2.20')).toBeInTheDocument();
  const table = within(screen.getByRole('link', { name: 'web' }).closest('table')!);
  const header = await table.findByRole('columnheader', { name: /Nombre/ });
  const order = () => table.getAllByRole('link').map(a => a.textContent);
  const before = order();
  fireEvent.click(within(header).getByRole('button'));
  await waitFor(() => expect(order()).not.toEqual(before));
  fireEvent.click(screen.getAllByRole('button', { name: /búsqueda/ })[0]);
  const search = await screen.findByRole('textbox');
  fireEvent.change(search, { target: { value: 'Pendiente' } });
  await waitFor(() => expect(table.queryByRole('link', { name: 'web' })).not.toBeInTheDocument());
  expect(table.getByRole('link', { name: 'waiting' })).toBeInTheDocument();
  fireEvent.change(search, { target: { value: '' } });
  await table.findByRole('link', { name: 'web' });
  await act(async () => {
    await i18next.changeLanguage('fr');
  });
  await screen.findByText('Services handled by kube-vip (3)');
  await screen.findByText('Uses the load balancer class example.com/lb');
  await act(async () => {
    await i18next.changeLanguage('en');
  });
});
