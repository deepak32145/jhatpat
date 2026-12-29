import { beforeEach, expect, it, vi } from 'vitest';
import type { EngineEvents } from './engine.ts';
import { loadGoogle } from './google.ts';

// A stand-in for Google's library: remembers what it is told and calls back like the real one.
type Handler = (e?: object) => void;
let maps: FakeMap[];
let lines: { options: { strokeColor: string }; setPath: ReturnType<typeof vi.fn> }[];
let circles: { map: unknown; setMap(map: unknown): void }[];
let traffic: unknown;
let projection: object | null;
const pane = () => document.body.querySelector('#pane')!;

class FakeMap {
  handlers: Record<string, Handler> = {};
  constructor(
    readonly box: HTMLElement,
    public options: { center: object; zoom: number },
  ) {
    maps.push(this);
    box.append('map');
  }
  addListener(event: string, handler: Handler) {
    this.handlers[event] = handler;
  }
  getCenter = () => ({ toJSON: () => this.options.center });
  getZoom = () => this.options.zoom;
  setCenter = (center: object) => (this.options.center = center);
  setZoom = vi.fn((zoom: number) => (this.options.zoom = zoom));
}
class FakeOverlay {
  static preventMapHitsFrom = vi.fn();
  onAdd() {}
  draw() {}
  onRemove() {}
  setMap(map: unknown) {
    if (map) {
      this.onAdd();
      this.draw();
    } else this.onRemove();
  }
  getPanes = () => ({ markerLayer: pane(), overlayMouseTarget: pane() });
  getProjection = () => projection;
}

beforeEach(() => {
  [maps, lines, circles, traffic] = [[], [], [], undefined];
  projection = { fromLatLngToDivPixel: (p: { lat: number }) => ({ x: p.lat * 10, y: 5 }) };
  document.head.innerHTML = '';
  document.body.innerHTML = '<div id="box"></div><div id="pane"></div>';
  vi.stubGlobal('google', {
    maps: {
      importLibrary: async () => undefined,
      Map: FakeMap,
      OverlayView: FakeOverlay,
      LatLng: class { constructor(readonly lat: number, readonly lng: number) {} },
      Polyline: class { setPath = vi.fn(); constructor(readonly options: { strokeColor: string }) { lines.push(this); } },
      Circle: class {
        map: unknown;
        constructor(readonly options: { map: unknown; radius: number }) { this.map = options.map; circles.push(this); }
        setMap(map: unknown) { this.map = map; }
      },
      TrafficLayer: class { setMap(map: unknown) { traffic = map; } },
      ControlPosition: { LEFT_TOP: 1 },
      event: { clearInstanceListeners: vi.fn() },
    },
  });
});

async function load(refused = vi.fn()) {
  const loading = loadGoogle('KEY', refused);
  window.jhatpatMapsReady!();
  return loading;
}
const noEvents: EngineEvents = { onClick: vi.fn(), onDrag: vi.fn(), onPin: vi.fn() };
const START = { center: { lat: 1, lng: 2 }, zoom: 12 };

it('loads with the key, and reports a refused key', async () => {
  const refused = vi.fn();
  expect((await load(refused)).name).toBe('google');
  expect(document.head.querySelector('script')!.src).toContain('key=KEY');
  window.gm_authFailure!();
  expect(refused).toHaveBeenCalled();
});

it('gives up when the library does not arrive', async () => {
  const blocked = loadGoogle('KEY', vi.fn());
  document.head.querySelector('script')!.onerror!(new Event('error'));
  await expect(blocked).rejects.toThrow('could not be loaded');
  vi.useFakeTimers();
  const slow = loadGoogle('KEY', vi.fn());
  vi.advanceTimersByTime(10_000);
  vi.useRealTimers();
  await expect(slow).rejects.toThrow('took too long');
});

it('drives a Google map', async () => {
  const box = document.querySelector<HTMLElement>('#box')!;
  const engine = (await load()).create(box, START, noEvents);
  const map = maps[0]!;
  expect(engine.look()).toEqual(START);
  engine.view({ lat: 3, lng: 4 }, 12);
  expect(map.setZoom).not.toHaveBeenCalled();
  engine.view({ lat: 3, lng: 4 }, 15);
  expect(engine.look()).toEqual({ center: { lat: 3, lng: 4 }, zoom: 15 });

  map.handlers['click']!({ latLng: { toJSON: () => ({ lat: 7, lng: 8 }) } });
  map.handlers['click']!({});
  map.handlers['dragstart']!();
  expect(noEvents.onClick).toHaveBeenCalledExactlyOnceWith({ lat: 7, lng: 8 });
  expect(noEvents.onDrag).toHaveBeenCalled();

  engine.route([{ lat: 1, lng: 1 }], [{ lat: 2, lng: 2 }]);
  expect(lines.map((l) => l.setPath.mock.calls[0]![0].length)).toEqual([2, 1, 1]);
  engine.traffic!(true);
  expect(traffic).toBe(map);
  engine.traffic!(false);
  expect(traffic).toBeNull();
  engine.areas([{ lat: 1, lng: 1, radiusMeters: 500 }]);
  engine.areas([]);
  expect(circles.map((c) => c.map)).toEqual([null]);
  engine.place({ id: 'home', icon: '🏠', label: 'Home', lat: 1, lng: 1 });
  engine.destroy();
  expect(box).toBeEmptyDOMElement();
  expect(pane()).toBeEmptyDOMElement();
});

it('places, turns, moves and removes pins', async () => {
  const engine = (await load()).create(document.querySelector<HTMLElement>('#box')!, START, noEvents);
  engine.place({ id: 'r', icon: 'scooter', label: 'You', lat: 1, lng: 1, heading: 90 });
  const holder = pane().firstElementChild as HTMLElement;
  expect(holder.style.left).toBe('10px');
  expect((holder.firstElementChild as HTMLElement).style.transform).toBe('rotate(90deg)');
  engine.place({ id: 'r', icon: 'scooter', label: 'You', lat: 2, lng: 1 });
  expect(holder.style.left).toBe('20px');
  projection = null;
  engine.place({ id: 'r', icon: 'scooter', label: 'You', lat: 3, lng: 1 });
  expect(holder.style.left).toBe('20px');
  engine.remove('r');
  engine.remove('unknown');
  expect(pane()).toBeEmptyDOMElement();

  engine.place({ id: 's1', icon: '1', label: 'Saket', lat: 1, lng: 1, selected: true });
  const button = pane().querySelector('button')!;
  expect(button).toHaveAttribute('aria-pressed', 'true');
  expect(FakeOverlay.preventMapHitsFrom).toHaveBeenCalledWith(button);
  button.click();
  expect(noEvents.onPin).toHaveBeenCalledWith('s1');
});
