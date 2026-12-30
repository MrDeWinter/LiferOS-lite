import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { heatCoords } from '../../lib/training/history';
import type { HeatLine } from '../../lib/training/heatStore';

maplibregl.setWorkerUrl(workerUrl);

/**
 * The person's own heatmap: every route as a thin see-through line, so the ways taken
 * most often glow brightest, over OpenFreeMap's tiles (MapLibre, © OpenStreetMap contributors, credited on the map).
 * Loaded only when the heatmap opens. The lines are drawn on dark streets in the dark look and light ones in the light.
 */

const STYLES = { light: 'https://tiles.openfreemap.org/styles/positron', dark: 'https://tiles.openfreemap.org/styles/dark' };

type Collection = GeoJSON.FeatureCollection<GeoJSON.LineString>;
const collect = (lines: readonly HeatLine[]): Collection => ({
  type: 'FeatureCollection',
  features: lines.map((l): GeoJSON.Feature<GeoJSON.LineString> => ({ type: 'Feature', properties: { id: l.id }, geometry: { type: 'LineString', coordinates: heatCoords(l.line) } })).filter((f) => f.geometry.coordinates.length >= 2),
});

/** Where most of the routes are: the box around the middle 90% of their points (a holiday's run doesn't zoom it out). */
function boundsOf(data: Collection): maplibregl.LngLatBounds | null {
  const lng: number[] = [];
  const lat: number[] = [];
  for (const f of data.features) for (const [lo, la] of f.geometry.coordinates) {
    lng.push(lo);
    lat.push(la);
  }
  if (!lng.length) return null;
  lng.sort((a, b) => a - b);
  lat.sort((a, b) => a - b);
  const q = (list: number[], share: number) => list[Math.min(list.length - 1, Math.max(0, Math.floor((list.length - 1) * share)))];
  return new maplibregl.LngLatBounds([q(lng, 0.05), q(lat, 0.05)], [q(lng, 0.95), q(lat, 0.95)]);
}

/** Others' shared stretches (polylines), as lines. */
const collectOthers = (lines: readonly string[]): Collection => ({
  type: 'FeatureCollection',
  features: lines.map((l): GeoJSON.Feature<GeoJSON.LineString> => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: heatCoords(l) } })).filter((f) => f.geometry.coordinates.length >= 2),
});

const ActivityHeatmap: React.FC<{ lines: readonly HeatLine[]; others?: readonly string[]; label: string }> = ({ lines, others = [], label }) => {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const framed = useRef(false);
  const latest = useRef(lines);
  latest.current = lines;
  const latestOthers = useRef(others);
  latestOthers.current = others;

  useEffect(() => {
    const watch = new MutationObserver(() => setDark(document.documentElement.classList.contains('dark')));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!box.current) return;
    setReady(false);
    box.current.removeAttribute('data-idle');
    framed.current = false;
    let m: MapLibreMap;
    try {
      m = new maplibregl.Map({ container: box.current, style: dark ? STYLES.dark : STYLES.light, center: [0, 30], zoom: 1, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false });
    } catch {
      setFailed(true);
      return;
    }
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    m.on('idle', () => box.current?.setAttribute('data-idle', ''));
    m.once('style.load', () => {
      const colour = dark ? '#ff7a45' : '#d8243f';
      // Others who share underneath, in a colour of their own.
      m.addSource('others', { type: 'geojson', data: collectOthers(latestOthers.current) });
      m.addLayer({ id: 'others-line', type: 'line', source: 'others', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': dark ? '#3d8fd6' : '#1f6fb2', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1, 14, 2.2], 'line-opacity': dark ? 0.35 : 0.4 } });
      m.addSource('heat', { type: 'geojson', data: collect(latest.current) });
      // A soft glow, then the line itself: where routes overlap, both add up.
      m.addLayer({ id: 'heat-glow', type: 'line', source: 'heat', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': colour, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3, 14, 8], 'line-opacity': dark ? 0.1 : 0.07, 'line-blur': 3 } });
      m.addLayer({ id: 'heat-line', type: 'line', source: 'heat', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': dark ? '#d9822b' : colour, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1, 14, 2.4], 'line-opacity': dark ? 0.45 : 0.38 } });
      setReady(true);
    });
    m.on('error', (e) => {
      if (!m.isStyleLoaded() && String((e as unknown as { error?: { message?: string } }).error?.message ?? '').includes('style')) setFailed(true);
    });
    map.current = m;
    return () => {
      map.current = null;
      m.remove();
    };
  }, [dark]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const data = collect(lines);
    (m.getSource('heat') as GeoJSONSource | undefined)?.setData(data);
    // Framed once, when there's something to frame (more routes coming in don't move the map under the person).
    if (!framed.current) {
      const b = boundsOf(data);
      if (b) {
        framed.current = true;
        m.fitBounds(b, { padding: 40, duration: 0, maxZoom: 14 });
      }
    }
  }, [lines, ready]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    (m.getSource('others') as GeoJSONSource | undefined)?.setData(collectOthers(others));
  }, [others, ready]);

  if (failed) return <div className="activity-map activity-heatmap activity-map--none">The map couldn’t be drawn here (this browser has no WebGL).</div>;
  return <div ref={box} className="activity-map activity-heatmap" role="img" aria-label={label} />;
};

export default ActivityHeatmap;
