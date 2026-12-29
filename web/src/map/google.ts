import type { LatLng } from '../lib/trip.ts';
import { COLORS, drawPin, type Marker, type Provider } from './engine.ts';

declare global {
  interface Window {
    gm_authFailure?: () => void;
    jhatpatMapsReady?: () => void;
  }
}

/** Loads Google Maps. `onRefused` is called if Google turns the key down, which it only reports after drawing a map. */
export async function loadGoogle(key: string, onRefused: () => void): Promise<Provider> {
  window.gm_authFailure = onRefused;
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    // The region makes Google draw borders the way Indian law requires.
    const query = new URLSearchParams({ key, v: 'weekly', loading: 'async', region: 'IN', language: 'en', callback: 'jhatpatMapsReady' });
    script.src = `https://maps.googleapis.com/maps/api/js?${query}`;
    script.async = true;
    script.onerror = () => reject(new Error('Google Maps could not be loaded'));
    window.jhatpatMapsReady = resolve;
    setTimeout(() => reject(new Error('Google Maps took too long to load')), 10_000);
    document.head.append(script);
  });
  await google.maps.importLibrary('maps');
  return provider();
}

function provider(): Provider {
  /** Google's own HTML markers need a map style from the Cloud console. This one works with just a key. */
  class PinOverlay extends google.maps.OverlayView {
    private readonly pin;
    private readonly holder = document.createElement('div');
    constructor(private marker: Marker, onPin: (id: string) => void) {
      super();
      this.pin = drawPin(marker, onPin);
      if (marker.selected !== undefined) google.maps.OverlayView.preventMapHitsFrom(this.pin.element);
      const [width, height] = this.pin.size;
      const [x, y] = this.pin.anchor;
      Object.assign(this.holder.style, {
        position: 'absolute',
        width: `${width}px`,
        height: `${height}px`,
        margin: `${-y}px 0 0 ${-x}px`,
        pointerEvents: 'none',
        zIndex: marker.icon === 'scooter' ? '1000' : '1',
      });
      this.holder.append(this.pin.element);
    }
    override onAdd() {
      const panes = this.getPanes()!;
      // Only this layer lets presses through.
      (this.marker.selected === undefined ? panes.markerLayer : panes.overlayMouseTarget).append(this.holder);
    }
    override draw() {
      const point = this.getProjection()?.fromLatLngToDivPixel(new google.maps.LatLng(this.marker.lat, this.marker.lng));
      if (!point) return;
      this.holder.style.left = `${point.x}px`;
      this.holder.style.top = `${point.y}px`;
    }
    override onRemove() {
      this.holder.remove();
    }
    move(marker: Marker) {
      this.marker = marker;
      this.pin.update(marker);
      this.draw();
    }
  }

  return {
    name: 'google',
    create(box, start, events) {
      const map = new google.maps.Map(box, {
        ...start,
        // One finger moves the map, and the mouse wheel scrolls the page, as with the other map.
        gestureHandling: 'greedy',
        scrollwheel: false,
        disableDefaultUI: true,
        zoomControl: true,
        zoomControlOptions: { position: google.maps.ControlPosition.LEFT_TOP },
        // A tap on a shop must place the pin instead of opening the shop's details.
        clickableIcons: false,
      });
      map.addListener('click', (e: google.maps.MapMouseEvent) => e.latLng && events.onClick(e.latLng.toJSON()));
      map.addListener('dragstart', () => events.onDrag());

      const pins = new Map<string, PinOverlay>();
      const traffic = new google.maps.TrafficLayer();
      let circles: google.maps.Circle[] = [];
      const line = (strokeColor: string, strokeWeight: number, zIndex: number) =>
        new google.maps.Polyline({ map, strokeColor, strokeWeight, zIndex, clickable: false });
      const casing = line(COLORS.casing, 10, 1);
      const ahead = line(COLORS.ahead, 6, 2);
      const behind = line(COLORS.behind, 6, 2);
      const clearCircles = () => circles.forEach((c) => c.setMap(null));

      return {
        look: () => ({ center: map.getCenter()!.toJSON() as LatLng, zoom: map.getZoom()! }),
        view(center, zoom) {
          if (map.getZoom() !== zoom) map.setZoom(zoom);
          map.setCenter(center);
        },
        place(m) {
          let pin = pins.get(m.id);
          if (!pin) {
            pin = new PinOverlay(m, events.onPin);
            pin.setMap(map);
            pins.set(m.id, pin);
          }
          pin.move(m);
        },
        remove(id) {
          pins.get(id)?.setMap(null);
          pins.delete(id);
        },
        areas(areas) {
          clearCircles();
          circles = areas.map(
            ({ lat, lng, radiusMeters }) =>
              new google.maps.Circle({
                map,
                center: { lat, lng },
                radius: radiusMeters,
                strokeColor: COLORS.area,
                strokeWeight: 1.5,
                fillColor: COLORS.area,
                fillOpacity: 0.08,
                clickable: false,
              }),
          );
        },
        route(done, rest) {
          casing.setPath([...done, ...rest]);
          behind.setPath(done);
          ahead.setPath(rest);
        },
        traffic: (on) => traffic.setMap(on ? map : null),
        destroy() {
          traffic.setMap(null);
          google.maps.event.clearInstanceListeners(map);
          pins.forEach((pin) => pin.setMap(null));
          clearCircles();
          box.replaceChildren();
        },
      };
    },
  };
}
