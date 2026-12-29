import { expect, it, vi } from 'vitest';

it.each([
  ['1', 'loading'],
  [null, 'out'],
])('tries to restore a session only where there was one (%s)', async (hint, status) => {
  if (hint) localStorage.setItem('jp_has_session', hint);
  vi.resetModules();
  const { useAuth } = await import('./auth.ts');
  expect(useAuth.getState().status).toBe(status);
});
