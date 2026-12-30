import { openWing } from '../settings';

/**
 * Opening the Temple on a tab (and Training on a section) from anywhere: a notification about shoes, say. Like
 * academyView.ts: the choice is kept in this browser (where the Temple reads it when it opens) and told to a Temple
 * already on screen.
 */

export type TempleTab = 'overview' | 'body' | 'food' | 'training' | 'journal' | 'goals';
export type TrainingSection = 'plan' | 'activities' | 'library' | 'progress';

export const TEMPLE_TAB_KEY = 'liferos.temple.tab';
export const TRAINING_SECTION_KEY = 'liferos.temple.training.section';
const EVENT = 'liferos:temple-open';

export interface TempleOpen {
  tab: TempleTab;
  section?: TrainingSection;
  /** Activities' own part (Recent, Log, Totals, Records, Fitness, Heatmap). */
  view?: string;
}

export const ACTIVITIES_VIEW_KEY = 'liferos.temple.activities.view';

export function openTemple(open: TempleOpen): void {
  try {
    localStorage.setItem(TEMPLE_TAB_KEY, open.tab);
    if (open.section) localStorage.setItem(TRAINING_SECTION_KEY, open.section);
    if (open.view) localStorage.setItem(ACTIVITIES_VIEW_KEY, open.view);
  } catch {
    // Told to a Temple on screen only.
  }
  window.dispatchEvent(new CustomEvent<TempleOpen>(EVENT, { detail: open }));
  openWing('temple');
}

export function onTempleOpen(listener: (open: TempleOpen) => void): () => void {
  const handler = (e: Event) => listener((e as CustomEvent<TempleOpen>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
