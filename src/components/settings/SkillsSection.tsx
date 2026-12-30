import React, { useState } from 'react';
import { Bot, CloudSun, Dumbbell, ExternalLink, Globe, Map as MapIcon, PersonStanding, Shapes, Swords, Workflow } from 'lucide-react';
import { REPDB, REPDB_SITE } from '../../lib/training/repdb';
import type { SkillCapability, WingTab } from '../../types';
import { INITIAL_SKILLS } from '../../data/mockData';
import { SectionHead } from './SectionHead';

/** The platforms LiferOS is built on: each one is a wing, and its source is open. */
const PLATFORMS: { wing: WingTab; name: string; what: string; repo: string; url: string; icon: React.ReactNode; color: string }[] = [
  { wing: 'company', name: 'Paperclip', what: 'The AI workforce behind The Company: agents, tasks, budgets and approvals.', repo: 'paperclipai/paperclip', url: 'https://github.com/paperclipai/paperclip', icon: <Bot size={16} />, color: 'linear-gradient(145deg, #8b7bff, #4b3fd1)' },
  { wing: 'automation', name: 'Activepieces', what: 'The workflow builder behind Automation, with its many connectors.', repo: 'activepieces/activepieces', url: 'https://github.com/activepieces/activepieces', icon: <Workflow size={16} />, color: 'linear-gradient(145deg, #ffb340, #e0601b)' },
  { wing: 'intelligence', name: 'God’s Eye View', what: 'The live 3D map behind Odin: flights, ships, satellites and world events.', repo: 'bilawalsidhu/gods-eye-view', url: 'https://github.com/bilawalsidhu/gods-eye-view', icon: <Globe size={16} />, color: 'linear-gradient(145deg, #ff4d6d, #3a0ca3)' },
];

const WING_NAMES: Record<SkillCapability['integratedInWing'], string> = {
  workspace: 'Workspace',
  academy: 'The Academy',
  automation: 'Automation',
  intelligence: 'Odin',
  company: 'The Company',
};

const CATEGORIES = Array.from(new Set(INITIAL_SKILLS.map((s) => s.category)));

/**
 * Settings → Skills & tools: every tool LiferOS is built from, with where each one lives.
 * It was the Skills Matrix wing in the menu; it is a reference, so it sits in Settings now.
 */
export const SkillsSection: React.FC<{ onGoToWing: (wing: WingTab) => void }> = ({ onGoToWing }) => {
  const [category, setCategory] = useState('');
  const skills = category ? INITIAL_SKILLS.filter((s) => s.category === category) : INITIAL_SKILLS;

  return (
    <>
      <SectionHead title="Skills & tools" scope="Built into LiferOS" intro="The open-source tools LiferOS is built from, and the wing each one lives in." />

      <section className="settings-card">
        <div className="settings-row">
          <div>
            <div className="t-headline">Platforms</div>
            <div className="t-footnote">The three big pieces. Each one is its own wing.</div>
          </div>
        </div>
        <ul className="settings-tools">
          {PLATFORMS.map((p) => (
            <li key={p.wing}>
              <span className="settings-card__icon" style={{ background: p.color }}>
                {p.icon}
              </span>
              <span className="settings-tools__text">
                <span className="t-headline">{p.name}</span>
                <span className="t-footnote">{p.what}</span>
                <a href={p.url} target="_blank" rel="noreferrer" className="settings-link t-footnote">
                  {p.repo} <ExternalLink size={11} />
                </a>
              </span>
              <button type="button" className="btn-modern-secondary" onClick={() => onGoToWing(p.wing)}>
                Open
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* Data under someone else's licence: its credit is one of its terms (lib/training/repdb.ts). */}
      <section className="settings-card">
        <div className="settings-row">
          <div>
            <div className="t-headline">Data and its licences</div>
            <div className="t-footnote">Others’ work LiferOS uses under their own licences, with the credit each asks for.</div>
          </div>
        </div>
        <ul className="settings-tools">
          <li>
            <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #8b6cf2, #c2389a)' }}>
              <Dumbbell size={16} />
            </span>
            <span className="settings-tools__text">
              <span className="t-headline">RepDB exercise library</span>
              <span className="t-footnote">
                The exercises in the Temple’s Training, with their pictures. Exercise data by{' '}
                <a href={REPDB_SITE} target="_blank" rel="noreferrer" className="settings-link">
                  RepDB (repdb.co)
                </a>
                , under RepDB’s own free licence rather than LiferOS’s MIT: used inside LiferOS with this credit, and never passed on as a dataset.
              </span>
              <a href="https://github.com/RepDB/exercise-dataset" target="_blank" rel="noreferrer" className="settings-link t-footnote">
                RepDB/exercise-dataset · {REPDB.release} <ExternalLink size={11} />
              </a>
            </span>
            <button type="button" className="btn-modern-secondary" onClick={() => onGoToWing('temple')}>
              The Temple
            </button>
          </li>
          <li>
            <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #e0475f, #8b6cf2)' }}>
              <PersonStanding size={16} />
            </span>
            <span className="settings-tools__text">
              <span className="t-headline">MuscleMap body drawings</span>
              <span className="t-footnote">The front and back of the body in Training’s weekly muscle map, on the computer and the phone: MuscleMap’s hand-traced muscle outlines (only those, not its photos), under the MIT licence, kept with its copyright notice.</span>
              <a href="https://github.com/Jsplice/MuscleMap" target="_blank" rel="noreferrer" className="settings-link t-footnote">
                Jsplice/MuscleMap · MIT <ExternalLink size={11} />
              </a>
            </span>
            <button type="button" className="btn-modern-secondary" onClick={() => onGoToWing('temple')}>
              The Temple
            </button>
          </li>
          <li>
            <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #e0475f, #2585c7)' }}>
              <MapIcon size={16} />
            </span>
            <span className="settings-tools__text">
              <span className="t-headline">Maps of runs, walks and rides</span>
              <span className="t-footnote">
                An activity’s route on a map, on the computer and the phone: drawn by MapLibre (BSD-3-Clause in the browser, BSD-2-Clause on the phone) from OpenFreeMap’s free tiles (no key, no account), with map data © OpenStreetMap contributors under the Open Database Licence, credited on every map.
              </span>
              <a href="https://maplibre.org" target="_blank" rel="noreferrer" className="settings-link t-footnote">
                MapLibre · BSD <ExternalLink size={11} />
              </a>
              <a href="https://openfreemap.org" target="_blank" rel="noreferrer" className="settings-link t-footnote">
                OpenFreeMap · © OpenStreetMap contributors (ODbL) <ExternalLink size={11} />
              </a>
            </span>
            <button type="button" className="btn-modern-secondary" onClick={() => onGoToWing('temple')}>
              The Temple
            </button>
          </li>
          <li>
            <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #2585c7, #008300)' }}>
              <CloudSun size={16} />
            </span>
            <span className="settings-tools__text">
              <span className="t-headline">Activities from elsewhere, and the world they went through</span>
              <span className="t-footnote">
                Garmin’s FIT files are read on this device by fit-file-parser (MIT); GPX, TCX and Strava’s export by LiferOS itself. The weather when an activity started and the ground’s height along it come from Open-Meteo (free, no key; CC BY 4.0, the ground from the Copernicus DEM GLO-90), and the surface and kind of way from OpenStreetMap (ODbL) through Odin. Each is credited where it shows.
              </span>
              <a href="https://github.com/jimmykane/fit-parser" target="_blank" rel="noreferrer" className="settings-link t-footnote">
                fit-file-parser · MIT <ExternalLink size={11} />
              </a>
              <a href="https://open-meteo.com" target="_blank" rel="noreferrer" className="settings-link t-footnote">
                Open-Meteo · CC BY 4.0 <ExternalLink size={11} />
              </a>
            </span>
            <button type="button" className="btn-modern-secondary" onClick={() => onGoToWing('temple')}>
              The Temple
            </button>
          </li>
          <li>
            <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #5856d6, #64d2ff)' }}>
              <Shapes size={16} />
            </span>
            <span className="settings-tools__text">
              <span className="t-headline">Spotkit illustrations</span>
              <span className="t-footnote">The small drawings above empty lists, pages and panels: Spotkit’s way of drawing them and its layouts, by Devesh Shirsath, under the MIT licence, redrawn in LiferOS’s colours with LiferOS’s own icons.</span>
              <a href="https://github.com/Devesh-Shirsath/spotkit" target="_blank" rel="noreferrer" className="settings-link t-footnote">
                Devesh-Shirsath/spotkit · MIT <ExternalLink size={11} />
              </a>
            </span>
          </li>
          <li>
            <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #af52de, #ff9f0a)' }}>
              <Swords size={16} />
            </span>
            <span className="settings-tools__text">
              <span className="t-headline">The games’ pictures and music</span>
              <span className="t-footnote">The bosses, gear and sound effects of the Academy’s games, and the 25 music loops in the top bar: made for LiferOS and released with it under its MIT licence.</span>
            </span>
            <button type="button" className="btn-modern-secondary" onClick={() => onGoToWing('academy')}>
              The Academy
            </button>
          </li>
        </ul>
      </section>

      <section className="settings-card">
        <div className="settings-row">
          <div>
            <div className="t-headline">Skills</div>
            <div className="t-footnote">Extra abilities that plug into the wings.</div>
          </div>
          <select className="settings-input" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Show skills of a kind" style={{ maxWidth: 190 }}>
            <option value="">All kinds</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <ul className="settings-tools">
          {skills.map((s) => (
            <li key={s.id}>
              <span className="settings-tools__text">
                <span className="t-headline">
                  {s.name} <span className="settings-badge">{s.category}</span>
                </span>
                <span className="t-footnote">{s.description}</span>
                <a href={s.githubUrl} target="_blank" rel="noreferrer" className="settings-link t-footnote">
                  {s.repo} <ExternalLink size={11} />
                </a>
              </span>
              <button type="button" className="btn-modern-secondary" onClick={() => onGoToWing(s.integratedInWing)}>
                {WING_NAMES[s.integratedInWing]}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
};
