import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre 6 parses tiles and the route in a worker it looks for next to its own file; Vite serves MapLibre from its
// pre-bundled copy, where the worker isn't, so only the background drew. The worker is one self-contained file: its
// address is given (in development and in a build alike, as pdf.js's worker is).
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

maplibregl.setWorkerUrl(workerUrl);

/**
 * An activity's route on a map: MapLibre (BSD-3-Clause) drawing OpenFreeMap's free tiles (no
 * key, no account; © OpenStreetMap contributors, credited on the map), the route as a line with its start and end, and
 * the place picked on the graphs as a dot. Loaded only when an activity's page opens (React.lazy), so the Temple
 * doesn't carry it otherwise. Light or dark with LiferOS's look.
 */

const STYLES = { light: 'https://tiles.openfreemap.org/styles/positron', dark: 'https://tiles.openfreemap.org/styles/dark' };

const cssColour = (name: string, fallback: string) => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
};

const ActivityMap: React.FC<{ coords: [number, number][]; here: [number, number] | null; label: string }> = ({ coords, here, label }) => {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));

  // The look can change while the page is open.
  useEffect(() => {
    const watch = new MutationObserver(() => setDark(document.documentElement.classList.contains('dark')));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!box.current || coords.length < 2) return;
    setReady(false);
    // A new map (another look) hasn't drawn anything yet.
    box.current.removeAttribute('data-idle');
    let m: MapLibreMap;
    try {
      const bounds = coords.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0]));
      m = new maplibregl.Map({ container: box.current, style: dark ? STYLES.dark : STYLES.light, bounds, fitBoundsOptions: { padding: 36 }, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false });
    } catch {
      // No WebGL here: the page says so where the map would be.
      setFailed(true);
      return;
    }
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    // The route goes on as soon as the map's style is there, not after every tile (a slow connection shows the route
    // at once, the streets as they come). When everything is drawn, the box says so (data-idle: the tests wait on it).
    m.on('idle', () => box.current?.setAttribute('data-idle', ''));
    m.once('style.load', () => {
      const line = cssColour('--attr-vitality', '#e0475f');
      const ends = cssColour('--attr-knowledge', '#2585c7');
      m.addSource('route', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } } });
      m.addSource('ends', { type: 'geojson', data: { type: 'FeatureCollection', features: [coords[0], coords[coords.length - 1]].map((c) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: c } })) } });
      m.addSource('here', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': dark ? '#000000' : '#ffffff', 'line-width': 7, 'line-opacity': 0.85 } });
      m.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': line, 'line-width': 4 } });
      m.addLayer({ id: 'ends-dot', type: 'circle', source: 'ends', paint: { 'circle-radius': 5, 'circle-color': ends, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } });
      m.addLayer({ id: 'here-dot', type: 'circle', source: 'here', paint: { 'circle-radius': 7, 'circle-color': line, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3 } });
      setReady(true);
    });
    m.on('error', (e) => {
      // A tile that didn't come is the map's own business; a style that never loads means no map.
      if (!m.isStyleLoaded() && String((e as unknown as { error?: { message?: string } }).error?.message ?? '').includes('style')) setFailed(true);
    });
    map.current = m;
    return () => {
      map.current = null;
      m.remove();
    };
  }, [coords, dark]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    (m.getSource('here') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: here ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: here } }] : [] });
  }, [here, ready]);

  if (failed) return <div className="activity-map activity-map--none">The map couldn’t be drawn here (this browser has no WebGL).</div>;
  return <div ref={box} className="activity-map" role="img" aria-label={label} />;
};

export default ActivityMap;
