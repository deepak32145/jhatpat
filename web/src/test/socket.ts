import { act } from '@testing-library/react';

type Listener = (...args: never[]) => void;

/** Stands in for a Socket.IO connection. */
export class FakeSocket {
  static all: FakeSocket[] = [];
  static get last() {
    return FakeSocket.all.at(-1)!;
  }
  connected = true;
  active = true;
  /** What the server remembers of the rider. */
  lastLocation: object | null = null;
  acceptsLocations = true;
  connects = 0;
  sent: { event: string; data: unknown }[] = [];
  private listeners = new Map<string, Set<Listener>>();

  constructor(readonly options: { auth(done: (data: { token: string }) => void): void }) {
    FakeSocket.all.push(this);
  }
  on(event: string, listener: Listener) {
    this.listeners.set(event, (this.listeners.get(event) ?? new Set()).add(listener));
  }
  off(event: string, listener: Listener) {
    this.listeners.get(event)?.delete(listener);
  }
  emit(event: string, data: unknown, reply: (answer: unknown) => void) {
    this.sent.push({ event, data });
    reply(event === 'order:last-location' ? this.lastLocation : this.acceptsLocations);
  }
  connect() {
    this.connects++;
  }
  disconnect() {
    this.connected = false;
  }
  /** Something arrives from the server. */
  fire(event: string, ...args: unknown[]) {
    return act(async () => this.listeners.get(event)?.forEach((l) => l(...(args as never[]))));
  }
  positions() {
    return this.sent.filter((s) => s.event === 'rider:location').map((s) => s.data as Record<string, number | string>);
  }
}

export const connect = (options: FakeSocket['options']) => new FakeSocket(options);
