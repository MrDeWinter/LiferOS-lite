// What time on the computer counts as, shared by the watcher in the desktop suite (vite-plugins/activity/watcher.mjs)
// and the page (computer.ts): work (Dexterity · Focus), reading (Knowledge · Reading), a distraction (for things to
// avoid), or not counted. The person's own labels always win; without one, LiferOS guesses from the app's program and,
// in a browser, from the page's title. Nothing here leaves the computer: titles are only read on it.

/** @typedef {'work' | 'reading' | 'distraction' | 'other'} TimeKind */

/** @type {TimeKind[]} */
export const TIME_KINDS = ['work', 'reading', 'distraction', 'other'];

/** @type {Record<TimeKind, string>} */
export const KIND_LABELS = { work: 'Work', reading: 'Reading', distraction: 'Distraction', other: 'Not counted' };

/** Input within this long counts as someone being there. */
export const PRESENT_MS = 3 * 60_000;
/** A break shorter than this keeps a block of work or reading going. */
export const BREAK_MS = 2 * 60_000;
/** A distraction left in front without anyone there counts this long at most. */
export const UNATTENDED_MS = 10 * 60_000;

const BROWSERS = new Set(['chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi', 'arc', 'chromium', 'librewolf', 'waterfox', 'zen', 'iexplore']);

/** Programs (lower case, without .exe) and what they usually are. */
const APPS = {
  // Code and data
  code: 'work', 'code - insiders': 'work', cursor: 'work', antigravity: 'work', windsurf: 'work', zed: 'work', devenv: 'work', rider64: 'work', idea64: 'work',
  pycharm64: 'work', webstorm64: 'work', clion64: 'work', goland64: 'work', phpstorm64: 'work', rubymine64: 'work', datagrip64: 'work', studio64: 'work',
  sublime_text: 'work', 'notepad++': 'work', windowsterminal: 'work', wt: 'work', powershell: 'work', pwsh: 'work', mintty: 'work', postman: 'work', insomnia: 'work',
  dbeaver: 'work', ssms: 'work', tableplus: 'work', githubdesktop: 'work', sourcetree: 'work', fork: 'work', gitkraken: 'work', 'docker desktop': 'work', rstudio: 'work',
  // Office, writing and talking with people
  winword: 'work', excel: 'work', powerpnt: 'work', onenote: 'work', msaccess: 'work', visio: 'work', mspub: 'work', outlook: 'work', olk: 'work', thunderbird: 'work',
  'ms-teams': 'work', teams: 'work', slack: 'work', zoom: 'work', obsidian: 'work', notion: 'work', logseq: 'work', typora: 'work', scrivener: 'work', soffice: 'work',
  // Design, video and sound
  figma: 'work', photoshop: 'work', illustrator: 'work', indesign: 'work', afterfx: 'work', 'adobe premiere pro': 'work', resolve: 'work', blender: 'work', unity: 'work',
  unrealeditor: 'work', inkscape: 'work', krita: 'work', designer: 'work', photo: 'work', publisher: 'work', reaper: 'work', 'ableton live 12 suite': 'work', fl64: 'work',
  // Reading
  acrobat: 'reading', acrord32: 'reading', sumatrapdf: 'reading', foxitpdfreader: 'reading', foxitpdfeditor: 'reading', kindle: 'reading', calibre: 'reading',
  'ebook-viewer': 'reading', thorium: 'reading', okular: 'reading', zotero: 'reading', 'mendeley reference manager': 'reading',
  // Games and streaming
  steam: 'distraction', steamwebhelper: 'distraction', epicgameslauncher: 'distraction', 'battle.net': 'distraction', riotclientux: 'distraction', leagueclientux: 'distraction',
  tiktok: 'distraction', netflix: 'distraction',
};

/** Sites (lower case, as their pages' titles name them) and what they usually are. */
const SITES = {
  youtube: 'distraction', netflix: 'distraction', reddit: 'distraction', facebook: 'distraction', instagram: 'distraction', tiktok: 'distraction', x: 'distraction',
  twitter: 'distraction', twitch: 'distraction', '9gag': 'distraction', pinterest: 'distraction', tumblr: 'distraction', 'prime video': 'distraction', 'disney+': 'distraction',
  max: 'distraction', hulu: 'distraction', imgur: 'distraction', threads: 'distraction', snapchat: 'distraction',
  'stack overflow': 'reading', 'mdn web docs': 'reading', mdn: 'reading', wikipedia: 'reading', w3schools: 'reading', geeksforgeeks: 'reading', medium: 'reading',
  'dev community': 'reading', arxiv: 'reading', 'arxiv.org': 'reading', coursera: 'reading', udemy: 'reading', 'khan academy': 'reading', edx: 'reading',
  freecodecamp: 'reading', 'read the docs': 'reading', 'google scholar': 'reading', researchgate: 'reading', pubmed: 'reading', 'google books': 'reading',
  github: 'work', gitlab: 'work', 'google docs': 'work', 'google sheets': 'work', 'google slides': 'work', 'google drive': 'work', gmail: 'work', outlook: 'work',
  notion: 'work', figma: 'work', linear: 'work', jira: 'work', confluence: 'work', trello: 'work', asana: 'work', claude: 'work', chatgpt: 'work', gemini: 'work',
  vercel: 'work', netlify: 'work', supabase: 'work', 'google calendar': 'work', canva: 'work', miro: 'work', clickup: 'work', 'microsoft teams': 'work',
};

/** LiferOS's own wings, by the name in its tab's title ("CRM · LiferOS"). */
const WINGS = { 'the temple': 'other', odin: 'other', 'the academy': 'reading' };

const READING_WORDS = /\.pdf\b|\bdocs?\b|documentation|reference|tutorial|\bguide\b|handbook|manual|\bcourse\b|lesson|\bpaper\b/i;

// Characters some browsers put in titles that take no room (Edge puts one inside "Microsoft Edge").
const INVISIBLE = new RegExp(`[${String.fromCharCode(0x200b)}-${String.fromCharCode(0x200f)}${String.fromCharCode(0x2060)}]`, 'g');

/** A browser window's title without the browser's name ("How to … - Stack Overflow - Google Chrome"). */
export function pageTitleOf(title) {
  return String(title ?? '')
    .replace(INVISIBLE, '')
    .replace(/\s+[-—–]\s+(?:Google Chrome|Microsoft Edge|Mozilla Firefox|Firefox|Brave|Opera|Vivaldi|Arc|Chromium|LibreWolf|Waterfox|Zen Browser)\s*$/i, '')
    .replace(/\s+and \d+ more pages?(?=\s+[-—–]\s+|$)/i, '')
    .trim();
}

/**
 * The site a page's title names, usually its last part ("… - Stack Overflow", "Home / X", "Pull requests · GitHub").
 * A known or labelled site near the end wins, since a browser may put its profile's name after it ("… - YouTube -
 * Work" in Edge).
 */
export function siteOf(pageTitle, labels = {}) {
  const parts = String(pageTitle ?? '')
    .split(/\s+(?:[-—–|·/•:])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return '';
  for (let i = parts.length - 1; i >= Math.max(0, parts.length - 3); i--) {
    const key = parts[i].toLowerCase();
    if (SITES[key] || labels.sites?.[key]) return parts[i];
  }
  const last = parts[parts.length - 1];
  if (parts.length > 1 && last.length <= 40) return last;
  // A title that's only a site's name ("YouTube", "Gmail"), or a page without one.
  return pageTitle.length <= 40 ? pageTitle.trim() : '';
}

/**
 * What a moment in front of the computer was: its kind, the name it's counted under (the app, the site, or a
 * LiferOS wing), and whether that's LiferOS's guess or the person's own label.
 * @param {{ exe?: string, app?: string, title?: string }} seen
 * @param {{ apps?: Record<string, TimeKind>, sites?: Record<string, TimeKind> }} [labels]
 * @returns {{ kind: TimeKind, name: string, type: 'app' | 'site', key: string, guessed: boolean }}
 */
export function classify(seen, labels = {}) {
  const exe = String(seen.exe ?? '').toLowerCase();
  const appName = String(seen.app || seen.exe || 'Unknown');
  const own = (type, key) => (type === 'app' ? labels.apps?.[key] : labels.sites?.[key]);
  if (BROWSERS.has(exe)) {
    const page = pageTitleOf(seen.title);
    const liferos = /^(.*?)\s+·\s+LiferOS$/.exec(page) ?? (/^LiferOS\b/.test(page) ? [page, ''] : null);
    if (liferos) {
      const wing = liferos[1].trim();
      const key = `liferos${wing ? `: ${wing.toLowerCase()}` : ''}`;
      const name = wing ? `LiferOS: ${wing}` : 'LiferOS';
      const mine = own('site', key);
      return { kind: mine ?? WINGS[wing.toLowerCase()] ?? 'work', name, type: 'site', key, guessed: !mine };
    }
    const site = siteOf(page, labels);
    const key = site.toLowerCase();
    if (key) {
      const mine = own('site', key);
      if (mine) return { kind: mine, name: site, type: 'site', key, guessed: false };
      if (SITES[key]) return { kind: SITES[key], name: site, type: 'site', key, guessed: true };
    }
    const mine = own('app', exe);
    return { kind: mine ?? (READING_WORDS.test(page) ? 'reading' : 'other'), name: site || appName, type: site ? 'site' : 'app', key: key || exe, guessed: !mine };
  }
  const mine = own('app', exe);
  return { kind: mine ?? APPS[exe] ?? 'other', name: appName, type: 'app', key: exe, guessed: !mine };
}

/**
 * Whether input keeps arriving at an even beat with nothing else happening, the way a mouse jiggler or a script
 * moves things. People are irregular. `times` are when input last happened, as the watcher saw them (oldest
 * first, each different): at least eight gaps of 15 seconds or more, nearly all the same.
 * @param {number[]} times
 */
export function steadyInput(times) {
  if (times.length < 9) return false;
  const gaps = times.slice(-9).slice(1).map((t, i) => t - times.slice(-9)[i]);
  if (gaps.some((g) => g < 15_000)) return false;
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  const spread = Math.sqrt(gaps.reduce((a, g) => a + (g - mean) ** 2, 0) / gaps.length);
  return spread / mean < 0.08;
}

/**
 * A day's time, from the watcher's spans: for each kind the time counted (work, reading and other while someone is
 * there; a distraction while it's in front, up to UNATTENDED_MS without anyone), the blocks of work and of reading
 * (a break under BREAK_MS keeps one going), and what it was spent on. Spans with a steady beat don't count.
 * @param {{ s: number, e: number, exe?: string, app?: string, title?: string, on?: boolean, steady?: boolean }[]} spans
 * @param {{ apps?: Record<string, TimeKind>, sites?: Record<string, TimeKind> }} [labels]
 */
export function summarizeDay(spans, labels = {}) {
  /** @type {Record<TimeKind, number>} */
  const ms = { work: 0, reading: 0, distraction: 0, other: 0 };
  /** @type {Map<string, { name: string, kind: TimeKind, type: string, key: string, guessed: boolean, ms: number }>} */
  const top = new Map();
  /** @type {Record<'work' | 'reading', [number, number][]>} */
  const stretches = { work: [], reading: [] };
  let steadyMs = 0;
  let first = 0;
  let last = 0;
  const cache = new Map();
  for (const span of [...spans].sort((a, b) => a.s - b.s)) {
    const length = Math.max(0, span.e - span.s);
    if (!length) continue;
    if (span.steady) {
      steadyMs += length;
      continue;
    }
    const id = `${span.exe}\u0000${span.title}`;
    let c = cache.get(id);
    if (!c) cache.set(id, (c = classify(span, labels)));
    const counted = span.on ? length : c.kind === 'distraction' ? Math.min(length, UNATTENDED_MS) : 0;
    if (!counted) continue;
    ms[c.kind] += counted;
    first ||= span.s;
    last = Math.max(last, span.e);
    const key = `${c.type}:${c.key}`;
    const row = top.get(key) ?? { name: c.name, kind: c.kind, type: c.type, key: c.key, guessed: c.guessed, ms: 0 };
    row.ms += counted;
    top.set(key, row);
    if (span.on && (c.kind === 'work' || c.kind === 'reading')) stretches[c.kind].push([span.s, span.e]);
  }
  /** Blocks: stretches of one kind whose breaks are all shorter than BREAK_MS, as the time spent in them. */
  const blocks = (list) => {
    const out = [];
    let start = -1;
    let end = 0;
    let spent = 0;
    for (const [s, e] of list) {
      if (start >= 0 && s - end <= BREAK_MS) {
        spent += e - s;
        end = Math.max(end, e);
      } else {
        if (start >= 0) out.push(spent);
        start = s;
        end = e;
        spent = e - s;
      }
    }
    if (start >= 0) out.push(spent);
    return out;
  };
  return {
    ms,
    blocks: { work: blocks(stretches.work), reading: blocks(stretches.reading) },
    top: [...top.values()].sort((a, b) => b.ms - a.ms).slice(0, 12),
    steadyMs,
    first: first || null,
    last: last || null,
  };
}
