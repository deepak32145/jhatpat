import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { useAuth } from '../lib/auth.ts';
import { useCart } from '../lib/cart.ts';
import { useLocation } from '../lib/location.ts';
import { FakeWorker } from './clock.ts';
import { resetServer, serve } from './server.ts';
import { FakeSocket } from './socket.ts';

vi.mock('socket.io-client', async () => ({ io: (await import('./socket.ts')).connect }));

// What browsers have and jsdom does not.
const element = HTMLElement.prototype;
Object.defineProperty(element, 'clientWidth', { configurable: true, value: 600 });
Object.defineProperty(element, 'clientHeight', { configurable: true, value: 400 });
element.scrollIntoView = () => undefined;
element.setPointerCapture = () => undefined;
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute('open');
};
Object.assign(SVGSVGElement.prototype, { createSVGRect: () => ({}) }); // How Leaflet recognises SVG support.
window.scrollTo = () => undefined;
URL.createObjectURL = () => 'blob:test';
URL.revokeObjectURL = () => undefined;
vi.stubGlobal('Worker', FakeWorker);
vi.stubGlobal(
  'ResizeObserver',
  class {
    constructor(private readonly changed: () => void) {}
    observe() {
      this.changed();
    }
    disconnect() {}
  },
);

beforeEach(() => {
  resetServer();
  FakeSocket.all = [];
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal('fetch', serve);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  useAuth.setState({ status: 'out', token: null, user: null, loginOpen: false });
  useCart.setState({ quantities: {}, coupon: '', open: false });
  useLocation.setState({ place: null, store: null, etaMinutes: 0, dialogOpen: false });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
