// A page for tests/osint/places.e2e.mjs: Odin's "Find a place from clues" panel on its own, with the globe's fetches
// answered by the test, and what it saves reported back to the test. A stub God's Eye View handle gives the panel a
// camera so the "In my current view" mode has a view to read (a small rectangle over Aarhus).
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { FindFromClues } from '../../src/components/odin/FindFromClues';

const RAD = Math.PI / 180;
(window as unknown as { __godsEyeView: unknown }).__godsEyeView = {
  viewer: {
    camera: {
      computeViewRectangle: () => ({ south: 56.15 * RAD, north: 56.18 * RAD, west: 10.18 * RAD, east: 10.23 * RAD }),
      positionCartographic: { latitude: 56.165 * RAD, longitude: 10.205 * RAD, height: 4000 },
    },
  },
};

const saved: unknown[] = [];
(window as unknown as { __saved: unknown[] }).__saved = saved;

createRoot(document.getElementById('root')!).render(
  <div className="theme-dark" style={{ width: 420, padding: 16 }}>
    <FindFromClues
      cases={[{ id: 'nb-case', name: 'Harbour Co', icon: '🔎', case: { subject: '', openedAt: '2026-11-02T00:00:00Z' }, chapters: [{ id: 'c1', name: 'Sources' }, { id: 'c2', name: 'Findings' }] }]}
      onSave={(caseId, source, at) => saved.push({ caseId, title: source.title, chapter: source.chapter, at, html: source.html })}
    />
  </div>,
);
