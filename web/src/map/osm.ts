import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { LatLng } from '../lib/trip.ts';
import { COLORS, drawPin, type Pin, type Provider } from './engine.ts';

/** OpenStreetMap's public tiles suit light use only. Set VITE_MAP_TILE_URL to your own provider for real traffic. */
const TILES = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const at = (p: LatLng): L.LatLngTuple => [p.lat, p.lng];

export const osm: Provider = {
  name: 'osm',
  create(box, start, events) {
    const map = L.map(box, { scrollWheelZoom: false, zoomAnimation: false }).setView(at(start.center), start.zoom);
    L.tileLayer(TILES, { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(map);
    map.on('click', (e) => events.onClick({ lat: e.latlng.lat, lng: e.latlng.lng }));
    map.on('dragstart', () => events.onDrag());
    const resize = new ResizeObserver(() => map.invalidateSize());
    resize.observe(box);

    const pins = new Map<string, { pin: Pin; marker: L.Marker }>();
    const circles = L.featureGroup().addTo(map);
    const line = (color: string, weight: number) => L.polyline([], { color, weight, interactive: false }).addTo(map);
    const casing = line(COLORS.casing, 10);
    const ahead = line(COLORS.ahead, 6);
    const behind = line(COLORS.behind, 6);

    return {
      look: () => ({ center: { lat: map.getCenter().lat, lng: map.getCenter().lng }, zoom: map.getZoom() }),
      view: (center, zoom) => void map.setView(at(center), zoom, { animate: false }),
      place(m) {
        let known = pins.get(m.id);
        if (!known) {
          const pin = drawPin(m, events.onPin);
          const icon = L.divIcon({ html: pin.element, className: '', iconSize: pin.size, iconAnchor: pin.anchor });
          const zIndexOffset = m.icon === 'scooter' ? 1000 : 0;
          known = { pin, marker: L.marker(at(m), { icon, zIndexOffset, keyboard: false, interactive: false }).addTo(map) };
          pins.set(m.id, known);
        }
        known.marker.setLatLng(at(m));
        known.pin.update(m);
      },
      remove(id) {
        pins.get(id)?.marker.remove();
        pins.delete(id);
      },
      areas(areas) {
        circles.clearLayers();
        for (const a of areas) {
          L.circle(at(a), { radius: a.radiusMeters, color: COLORS.area, weight: 1.5, fillOpacity: 0.08, interactive: false }).addTo(circles);
        }
      },
      route(done, rest) {
        casing.setLatLngs([...done, ...rest].map(at));
        behind.setLatLngs(done.map(at));
        ahead.setLatLngs(rest.map(at));
      },
      destroy() {
        resize.disconnect();
        map.remove();
      },
    };
  },
};
