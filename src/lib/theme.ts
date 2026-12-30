export type ThemeMode = 'light' | 'dark';
/** What the person chose: a fixed look, or "Automatic" (follow the computer). */
export type ThemePreference = ThemeMode | 'system';

const STORAGE_KEY = 'liferos.theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

function readSaved(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getThemePreference(): ThemePreference {
  const saved = readSaved();
  // Nothing chosen yet: keep the look LiferOS opens with.
  return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : getInitialTheme();
}

export function systemTheme(): ThemeMode {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
}

export const resolveTheme = (preference: ThemePreference): ThemeMode => (preference === 'system' ? systemTheme() : preference);

export function getInitialTheme(): ThemeMode {
  const saved = readSaved();
  if (saved === 'light' || saved === 'dark') return saved;
  if (saved === 'system') return systemTheme();
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

/** Shows `mode`, and remembers the choice (a fixed look, or "Automatic"). */
export function applyTheme(mode: ThemeMode, preference: ThemePreference = mode) {
  document.documentElement.classList.toggle('dark', mode === 'dark');
  try {
    localStorage.setItem(STORAGE_KEY, preference);
  } catch {
    // storage blocked: the look still applies until reload
  }
}

/** Calls back when the computer switches between light and dark. */
export function onSystemThemeChange(callback: (mode: ThemeMode) => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(DARK_QUERY);
  const listener = () => callback(query.matches ? 'dark' : 'light');
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
