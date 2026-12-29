import { screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useAuth } from '../lib/auth.ts';
import { open, signIn, token } from '../test/app.tsx';
import { user } from '../test/data.ts';
import { callsTo, on, refuse } from '../test/server.ts';

it('renames, manages addresses and signs out', async () => {
  signIn();
  const { act } = open('/account');
  const name = screen.getByLabelText('Name');
  await act.clear(name);
  await act.type(name, ' Asha Rao ');
  on('PATCH /identity/me', null);
  on('POST /identity/auth/refresh', { accessToken: token(), user: user('CUSTOMER', { name: 'Asha Rao' }) });
  await act.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Saved')).toBeVisible();
  expect(callsTo('PATCH /identity/me')[0]!.body).toEqual({ name: 'Asha Rao' });
  expect(useAuth.getState().user!.name).toBe('Asha Rao');

  await act.click(screen.getByRole('button', { name: 'Add address' }));
  await act.click(screen.getByRole('button', { name: 'Cancel' }));
  await act.click(screen.getByRole('button', { name: 'Add address' }));
  await act.type(screen.getByLabelText('Flat, house or building'), 'C-7');
  await act.type(screen.getByLabelText('Street, sector or area'), 'Saket');
  on('POST /identity/me/addresses', (call) => ({ ...call.body, id: 'a2' }));
  await act.click(screen.getByRole('button', { name: 'Save address' }));
  const remove = await screen.findByRole('button', { name: 'Delete Home address, C-7' });
  vi.mocked(window.confirm).mockReturnValueOnce(false);
  await act.click(remove);
  on('DELETE /identity/me/addresses/a2', refuse(500, 'Not now.'));
  await act.click(remove);
  expect(await screen.findByText('Not now.')).toBeVisible();
  on('DELETE /identity/me/addresses/a2', null);
  await act.click(remove);
  await waitFor(() => expect(remove).not.toBeInTheDocument());

  on('POST /identity/auth/logout', null);
  await act.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(await screen.findByText('Sign in to continue.')).toBeVisible();
  expect(localStorage.getItem('jp_has_session')).toBeNull();
});
