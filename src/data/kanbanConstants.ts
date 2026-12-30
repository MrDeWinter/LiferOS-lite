/**
 * Creative Flow Kanban constants — columns, energy levels, tag palettes,
 * deadline badges and the demo cards. From the original Intuitive Kanban
 * (Bonsu-tech). The demo's two studio partners become the board's owner
 * (DEMO_OWNER, swapped for whoever the board is made for) and a clearly
 * labelled sample teammate.
 */
import { Coffee, Cookie, Zap, type LucideIcon } from 'lucide-react';
import { ColumnConfig, EnergyLevel, KanbanCard } from '../types/kanban';

/** Stands for the board's owner in the demo cards (replaced when a demo board is made). */
export const DEMO_OWNER = 'author';
/** The demo's second person: a sample, not anyone in LiferOS. */
export const SAMPLE_TEAMMATE_ID = 'sample-teammate';

export const BOARD_COLUMNS: ColumnConfig[] = [
  {
    id: 'idea',
    title: 'Idea / Concept',
    emoji: '💡',
    description: 'The sandbox for unvetted, raw thoughts.',
  },
  {
    id: 'planning',
    title: 'Planning / Briefing',
    emoji: '📋',
    description: 'Active scoping. Requires Definition of Ready before moving.',
    requiresReadyCheck: true,
  },
  {
    id: 'ready',
    title: 'Ready to Start',
    emoji: '🎯',
    description: 'Priority lane. Cards are fully briefed and ranked vertically.',
  },
  {
    id: 'inprogress',
    title: 'In Progress',
    emoji: '🛠️',
    description: 'Active execution. Max 3 cards recommended.',
    wipLimit: 3,
  },
  {
    id: 'blocked',
    title: 'Waiting / Blocked',
    emoji: '⏳',
    description: 'Pending external feedback or asset delivery.',
  },
  {
    id: 'review',
    title: 'Review & Polish',
    emoji: '✨',
    description: 'Feedback loops and final QA before launch.',
  },
  {
    id: 'done',
    title: 'Done / Launched',
    emoji: '🎉',
    description: 'The archive for completed studio work.',
  },
];

export const ENERGY_CONFIG: Record<
  EnergyLevel,
  {
    label: string;
    sublabel: string;
    /** Drawn as a Lucide icon, never an emoji: emoji look different on every system and can't take the board's colours. */
    icon: LucideIcon;
    badgeBg: string;
    badgeText: string;
    borderColor: string;
    lightBg: string;
  }
> = {
  'high-voltage': {
    label: 'High Voltage',
    sublabel: 'Deep work / 3+ hrs',
    icon: Zap,
    badgeBg: 'bg-amber-500/15',
    badgeText: 'text-amber-800 dark:text-amber-300',
    borderColor: 'border-amber-400 dark:border-amber-500/60',
    lightBg: 'bg-amber-50 dark:bg-amber-950/30',
  },
  coffee: {
    label: 'Coffee',
    sublabel: 'Medium focus / 1 hr',
    icon: Coffee,
    badgeBg: 'bg-orange-500/15',
    badgeText: 'text-orange-800 dark:text-orange-300',
    borderColor: 'border-orange-400 dark:border-orange-500/60',
    lightBg: 'bg-orange-50 dark:bg-orange-950/30',
  },
  snack: {
    label: 'Snack',
    sublabel: 'Low energy / 15 mins',
    icon: Cookie,
    badgeBg: 'bg-emerald-500/15',
    badgeText: 'text-emerald-800 dark:text-emerald-300',
    borderColor: 'border-emerald-400 dark:border-emerald-500/60',
    lightBg: 'bg-emerald-50 dark:bg-emerald-950/30',
  },
};

export const DEFAULT_TAGS = [
  'Brand',
  'Content',
  'Strategy',
  'Personal',
  'Admin',
  'UI/UX',
  'Motion',
  'Sound Design',
  'Editorial',
];

export const AVAILABLE_TAGS = DEFAULT_TAGS;

export const POPULAR_TAG_EMOJIS = [
  '🎨', '✍️', '💡', '🌿', '📋', '💻', '🎬', '🎧', '📰', '🚀',
  '⚙️', '🧪', '📦', '🎯', '📢', '🔍', '✨', '⚡', '🔥', '📊',
  '🛡️', '🏷️', '🛠️', '💎', '☕', '❤️', '🌟', '📌'
];

export interface TagColorTheme {
  id: string;
  name: string;
  badgeBg: string;
  text: string;
  border: string;
  dotColor: string;
}

export const TAG_PALETTES: Record<string, TagColorTheme> = {
  violet: {
    id: 'violet',
    name: 'Electric Violet',
    badgeBg: 'bg-violet-100 dark:bg-violet-950/60 text-violet-800 dark:text-violet-300 border-violet-300 dark:border-violet-700/80 font-semibold',
    text: 'text-violet-800 dark:text-violet-300',
    border: 'border-violet-300 dark:border-violet-700/80',
    dotColor: 'bg-violet-500',
  },
  pink: {
    id: 'pink',
    name: 'Rose Pink',
    badgeBg: 'bg-pink-100 dark:bg-pink-950/60 text-pink-800 dark:text-pink-300 border-pink-300 dark:border-pink-700/80 font-semibold',
    text: 'text-pink-800 dark:text-pink-300',
    border: 'border-pink-300 dark:border-pink-700/80',
    dotColor: 'bg-pink-500',
  },
  blue: {
    id: 'blue',
    name: 'Ocean Blue',
    badgeBg: 'bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border-blue-300 dark:border-blue-700/80 font-semibold',
    text: 'text-blue-800 dark:text-blue-300',
    border: 'border-blue-300 dark:border-blue-700/80',
    dotColor: 'bg-blue-500',
  },
  emerald: {
    id: 'emerald',
    name: 'Vibrant Emerald',
    badgeBg: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/80 font-semibold',
    text: 'text-emerald-800 dark:text-emerald-300',
    border: 'border-emerald-300 dark:border-emerald-700/80',
    dotColor: 'bg-emerald-500',
  },
  amber: {
    id: 'amber',
    name: 'Tangerine Amber',
    badgeBg: 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-700/80 font-semibold',
    text: 'text-amber-900 dark:text-amber-300',
    border: 'border-amber-300 dark:border-amber-700/80',
    dotColor: 'bg-amber-500',
  },
  rose: {
    id: 'rose',
    name: 'Crimson Coral',
    badgeBg: 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-700/80 font-semibold',
    text: 'text-rose-800 dark:text-rose-300',
    border: 'border-rose-300 dark:border-rose-700/80',
    dotColor: 'bg-rose-500',
  },
  cyan: {
    id: 'cyan',
    name: 'Cyan Azure',
    badgeBg: 'bg-cyan-100 dark:bg-cyan-950/60 text-cyan-900 dark:text-cyan-300 border-cyan-300 dark:border-cyan-700/80 font-semibold',
    text: 'text-cyan-900 dark:text-cyan-300',
    border: 'border-cyan-300 dark:border-cyan-700/80',
    dotColor: 'bg-cyan-500',
  },
  purple: {
    id: 'purple',
    name: 'Deep Purple',
    badgeBg: 'bg-purple-100 dark:bg-purple-950/60 text-purple-900 dark:text-purple-300 border-purple-300 dark:border-purple-700/80 font-semibold',
    text: 'text-purple-900 dark:text-purple-300',
    border: 'border-purple-300 dark:border-purple-700/80',
    dotColor: 'bg-purple-500',
  },
  yellow: {
    id: 'yellow',
    name: 'Sunburst Gold',
    badgeBg: 'bg-yellow-100 dark:bg-yellow-950/60 text-yellow-900 dark:text-yellow-300 border-yellow-300 dark:border-yellow-700/80 font-semibold',
    text: 'text-yellow-900 dark:text-yellow-300',
    border: 'border-yellow-300 dark:border-yellow-700/80',
    dotColor: 'bg-yellow-500',
  },
  teal: {
    id: 'teal',
    name: 'Teal Mint',
    badgeBg: 'bg-teal-100 dark:bg-teal-950/60 text-teal-900 dark:text-teal-300 border-teal-300 dark:border-teal-700/80 font-semibold',
    text: 'text-teal-900 dark:text-teal-300',
    border: 'border-teal-300 dark:border-teal-700/80',
    dotColor: 'bg-teal-500',
  },
  indigo: {
    id: 'indigo',
    name: 'Royal Indigo',
    badgeBg: 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700/80 font-semibold',
    text: 'text-indigo-800 dark:text-indigo-300',
    border: 'border-indigo-300 dark:border-indigo-700/80',
    dotColor: 'bg-indigo-500',
  },
  fuchsia: {
    id: 'fuchsia',
    name: 'Neon Fuchsia',
    badgeBg: 'bg-fuchsia-100 dark:bg-fuchsia-950/60 text-fuchsia-900 dark:text-fuchsia-300 border-fuchsia-300 dark:border-fuchsia-700/80 font-semibold',
    text: 'text-fuchsia-900 dark:text-fuchsia-300',
    border: 'border-fuchsia-300 dark:border-fuchsia-700/80',
    dotColor: 'bg-fuchsia-500',
  },
};

export const DEFAULT_TAG_CONFIGS: Record<string, { emoji: string; colorKey: string }> = {
  Brand: { emoji: '🎨', colorKey: 'violet' },
  Content: { emoji: '✍️', colorKey: 'pink' },
  Strategy: { emoji: '💡', colorKey: 'blue' },
  Personal: { emoji: '🌿', colorKey: 'emerald' },
  Admin: { emoji: '📋', colorKey: 'amber' },
  'UI/UX': { emoji: '💻', colorKey: 'cyan' },
  Motion: { emoji: '🎬', colorKey: 'purple' },
  'Sound Design': { emoji: '🎧', colorKey: 'yellow' },
  Editorial: { emoji: '📰', colorKey: 'indigo' },
};

export interface TagStyleResult {
  bg: string;
  text: string;
  border: string;
  emoji: string;
  label: string;
  colorKey: string;
  dotColor: string;
}

export function parseTagString(raw: string): { emoji?: string; label: string } {
  const trimmed = raw.trim();
  const emojiRegex = /^(\p{Extended_Pictographic}|\p{Emoji_Presentation}|\uD83C[\uDF00-\uDFFF]|\uD83D[\uDC00-\uDE4F]|\uD83D[\uDE80-\uDEFF])\s*/u;
  const match = trimmed.match(emojiRegex);
  if (match) {
    const emoji = match[1];
    const label = trimmed.slice(match[0].length).trim();
    return { emoji, label: label || trimmed };
  }
  return { label: trimmed };
}

export const TAG_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  Brand: { bg: TAG_PALETTES.violet.badgeBg, text: TAG_PALETTES.violet.text, border: TAG_PALETTES.violet.border },
  Content: { bg: TAG_PALETTES.pink.badgeBg, text: TAG_PALETTES.pink.text, border: TAG_PALETTES.pink.border },
  Strategy: { bg: TAG_PALETTES.blue.badgeBg, text: TAG_PALETTES.blue.text, border: TAG_PALETTES.blue.border },
  Personal: { bg: TAG_PALETTES.emerald.badgeBg, text: TAG_PALETTES.emerald.text, border: TAG_PALETTES.emerald.border },
  Admin: { bg: TAG_PALETTES.amber.badgeBg, text: TAG_PALETTES.amber.text, border: TAG_PALETTES.amber.border },
  'UI/UX': { bg: TAG_PALETTES.cyan.badgeBg, text: TAG_PALETTES.cyan.text, border: TAG_PALETTES.cyan.border },
  Motion: { bg: TAG_PALETTES.purple.badgeBg, text: TAG_PALETTES.purple.text, border: TAG_PALETTES.purple.border },
  'Sound Design': { bg: TAG_PALETTES.yellow.badgeBg, text: TAG_PALETTES.yellow.text, border: TAG_PALETTES.yellow.border },
  Editorial: { bg: TAG_PALETTES.indigo.badgeBg, text: TAG_PALETTES.indigo.text, border: TAG_PALETTES.indigo.border },
};

export const getTagColor = (
  tag: string,
  customStyles?: Record<string, { emoji?: string; colorKey?: string }>
): TagStyleResult => {
  const { emoji: parsedEmoji, label } = parseTagString(tag);
  const custom = customStyles?.[tag] || customStyles?.[label];
  const defaultConf = DEFAULT_TAG_CONFIGS[tag] || DEFAULT_TAG_CONFIGS[label];

  const emoji = custom?.emoji || parsedEmoji || defaultConf?.emoji || '🏷️';
  let colorKey = custom?.colorKey || defaultConf?.colorKey;

  if (!colorKey || !TAG_PALETTES[colorKey]) {
    const keys = Object.keys(TAG_PALETTES);
    let hash = 0;
    for (let i = 0; i < tag.length; i++) hash = tag.charCodeAt(i) + ((hash << 5) - hash);
    colorKey = keys[Math.abs(hash) % keys.length];
  }

  const palette = TAG_PALETTES[colorKey] || TAG_PALETTES.violet;

  return {
    bg: palette.badgeBg,
    text: palette.text,
    border: palette.border,
    emoji,
    label: label || tag,
    colorKey,
    dotColor: palette.dotColor,
  };
};

export const INITIAL_CARDS: KanbanCard[] = [
  {
    id: 'card-1',
    title: 'Generative Typography System & Specimen Posters',
    columnId: 'inprogress',
    order: 0,
    coverImage: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=600&q=80',
    categoryTags: ['Brand', 'Motion'],
    energy: 'high-voltage',
    assigneeId: DEMO_OWNER,
    assigneeIds: [DEMO_OWNER, SAMPLE_TEAMMATE_ID],
    createdAt: '2026-09-18T10:00:00.000Z',
    movedToColumnAt: '2026-09-19T14:30:00.000Z',
    subtasks: [
      { id: 'st-1', text: 'Define variable axis parameters for kinetic letterforms', completed: true },
      { id: 'st-2', text: 'Render 3 vector typographic poster proofs in Figma', completed: true },
      { id: 'st-3', text: 'Write glsl shader for reactive web font preview', completed: false },
    ],
    definitionOfReady: [
      { id: 'dr-1', text: 'Creative brief signed off with partner', completed: true },
      { id: 'dr-2', text: 'Visual reference moodboard compiled', completed: true },
      { id: 'dr-3', text: 'Milestone deliverables and time budget estimated', completed: true },
    ],
    referenceLinks: [
      { id: 'rl-1', title: 'Figma Typography Canvas', url: 'https://figma.com/@studio/typography', type: 'figma' },
      { id: 'rl-2', title: 'Moodboard & Visual References', url: 'https://are.na/studio/kinetic-type', type: 'moodboard' },
    ],
    notes: 'Focus on high-contrast black-and-white forms first before adding subtle chrome gradients. Ensure web font latency is under 50ms.',
    comments: [
      {
        id: 'comment-1',
        cardId: 'card-1',
        authorId: SAMPLE_TEAMMATE_ID,
        authorName: 'Alex (sample)',
        authorAvatar: 'A',
        authorColor: 'emerald',
        text: 'Uploaded the initial variable font axis prototypes to the Figma canvas. Check out the optical weight curve!',
        createdAt: '2026-09-21T14:20:00.000Z',
        reactions: [
          { emoji: '👍', partnerIds: [DEMO_OWNER] },
          { emoji: '🔥', partnerIds: [DEMO_OWNER, SAMPLE_TEAMMATE_ID] },
        ],
      },
      {
        id: 'comment-2',
        cardId: 'card-1',
        authorId: DEMO_OWNER,
        authorName: 'You',
        authorAvatar: 'Y',
        authorColor: 'indigo',
        text: 'Looking sharp! I will test the GLSL shader reactivity with the 60fps loop today.',
        createdAt: '2026-09-22T08:15:00.000Z',
        reactions: [
          { emoji: '👀', partnerIds: [SAMPLE_TEAMMATE_ID] },
          { emoji: '🚀', partnerIds: [SAMPLE_TEAMMATE_ID] },
        ],
      },
    ],
  },
  {
    id: 'card-2',
    title: 'Micro-interactions Sound Design for Mobile Kit',
    columnId: 'inprogress',
    order: 1,
    coverImage: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=600&q=80',
    categoryTags: ['Sound Design', 'UI/UX'],
    energy: 'coffee',
    assigneeId: SAMPLE_TEAMMATE_ID,
    assigneeIds: [SAMPLE_TEAMMATE_ID],
    createdAt: '2026-09-17T09:00:00.000Z',
    movedToColumnAt: '2026-09-20T11:00:00.000Z',
    subtasks: [
      { id: 'st-4', text: 'Synthesize 4 tactile haptic click tones in Ableton', completed: true },
      { id: 'st-5', text: 'Export compressed lossless audio stems (.caf, .ogg)', completed: false },
    ],
    definitionOfReady: [
      { id: 'dr-4', text: 'Audio format constraints documented', completed: true },
      { id: 'dr-5', text: 'UI interaction trigger matrix mapped out', completed: true },
    ],
    referenceLinks: [
      { id: 'rl-3', title: 'Audio Asset Drive Folder', url: 'https://drive.google.com/drive/studio/audio', type: 'doc' },
    ],
    notes: 'Warm wooden percussion timbre preferred over harsh modern synth beeps.',
    comments: [
      {
        id: 'comment-3',
        cardId: 'card-2',
        authorId: DEMO_OWNER,
        authorName: 'You',
        authorAvatar: 'Y',
        authorColor: 'indigo',
        text: 'Please make sure the tap tone has minimal latency (<12ms) on iOS devices.',
        createdAt: '2026-09-21T09:30:00.000Z',
        reactions: [
          { emoji: '👀', partnerIds: [SAMPLE_TEAMMATE_ID] },
        ],
      },
    ],
  },
  {
    id: 'card-3',
    title: 'Update Studio Media Kit & Partner Deck (Q4)',
    columnId: 'inprogress',
    order: 2,
    coverImage: '',
    categoryTags: ['Admin', 'Strategy'],
    energy: 'snack',
    assigneeId: DEMO_OWNER,
    assigneeIds: [DEMO_OWNER],
    createdAt: '2026-09-19T08:00:00.000Z',
    movedToColumnAt: '2026-09-20T16:00:00.000Z',
    subtasks: [
      { id: 'st-6', text: 'Refresh 2026 client testimonials & metric highlights', completed: true },
      { id: 'st-7', text: 'Export PDF & update Notion sharing link', completed: false },
    ],
    definitionOfReady: [
      { id: 'dr-6', text: 'Updated case study figures approved', completed: true },
    ],
    referenceLinks: [
      { id: 'rl-4', title: 'Notion Media Kit 2026', url: 'https://notion.so/studio/deck-2026', type: 'doc' },
    ],
    notes: 'Quick snack task! Can be knocked out in 15 minutes before lunch.',
  },
  {
    id: 'card-4',
    title: 'Artisan Cold Brew Brand Packaging & Die-cuts',
    columnId: 'ready',
    order: 0,
    coverImage: 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?auto=format&fit=crop&w=600&q=80',
    categoryTags: ['Brand', 'Editorial'],
    energy: 'high-voltage',
    assigneeId: SAMPLE_TEAMMATE_ID,
    assigneeIds: [SAMPLE_TEAMMATE_ID],
    createdAt: '2026-09-16T12:00:00.000Z',
    movedToColumnAt: '2026-09-18T10:00:00.000Z',
    subtasks: [
      { id: 'st-8', text: 'Review Pantone swatch physical paper proofs', completed: true },
      { id: 'st-9', text: 'Finalize foil stamp vector coordinates on box lid', completed: true },
      { id: 'st-10', text: 'Verify nutrition facts barcode scanner test', completed: false },
    ],
    definitionOfReady: [
      { id: 'dr-7', text: 'Die lines verified with packaging printer', completed: true },
      { id: 'dr-8', text: 'Copywriting and ingredients legally cleared', completed: true },
      { id: 'dr-9', text: 'High Voltage energy block scheduled on calendar', completed: true },
    ],
    referenceLinks: [
      { id: 'rl-5', title: 'Illustrator Print Production Package', url: 'https://drive.google.com/studio/packaging', type: 'doc' },
    ],
    notes: 'Top priority in queue. Everything is vetted and ready for Alex to begin.',
  },
  {
    id: 'card-5',
    title: 'Curate Monthly Creative Studio Inspiration Journal',
    columnId: 'ready',
    order: 1,
    coverImage: '',
    categoryTags: ['Content', 'Personal'],
    energy: 'coffee',
    assigneeId: DEMO_OWNER,
    assigneeIds: [DEMO_OWNER],
    createdAt: '2026-09-18T15:00:00.000Z',
    movedToColumnAt: '2026-09-19T09:00:00.000Z',
    subtasks: [
      { id: 'st-11', text: 'Select 8 standout architectural and UI projects', completed: false },
      { id: 'st-12', text: 'Draft 2-sentence takeaways for each piece', completed: false },
    ],
    definitionOfReady: [
      { id: 'dr-10', text: 'Content theme decided (Minimalist Brutalism)', completed: true },
      { id: 'dr-11', text: 'Image credits verified', completed: true },
    ],
    referenceLinks: [],
    notes: 'Aim to publish to Substack on Thursday morning.',
  },
  {
    id: 'card-6',
    title: 'Autumn Lookbook & Editorial Campaign Scoping',
    columnId: 'planning',
    order: 0,
    coverImage: 'https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=600&q=80',
    categoryTags: ['Content', 'Strategy'],
    energy: 'high-voltage',
    assigneeId: DEMO_OWNER,
    assigneeIds: [DEMO_OWNER],
    createdAt: '2026-09-17T11:00:00.000Z',
    movedToColumnAt: '2026-09-17T11:00:00.000Z',
    subtasks: [
      { id: 'st-13', text: 'Cast location scouts for coastal shoot', completed: false },
      { id: 'st-14', text: 'Assemble wardrobe color swatches', completed: false },
    ],
    definitionOfReady: [
      { id: 'dr-12', text: 'Budget cap approved by both partners', completed: false },
      { id: 'dr-13', text: 'Location permits secured or mapped', completed: false },
      { id: 'dr-14', text: 'Shot list storyboard drawn', completed: false },
    ],
    referenceLinks: [
      { id: 'rl-6', title: 'Location Scouting Pinboard', url: 'https://pinterest.com/studio/lookbook', type: 'moodboard' },
    ],
    notes: 'Must satisfy all 3 Definition of Ready criteria before advancing to Ready to Start!',
  },
  {
    id: 'card-7',
    title: '3D Spatial Exhibition Walkthrough — Awaiting GLTF Shader Fix',
    columnId: 'blocked',
    order: 0,
    coverImage: 'https://images.unsplash.com/photo-1634017839464-5c339ebe3cb4?auto=format&fit=crop&w=600&q=80',
    categoryTags: ['UI/UX', 'Motion'],
    energy: 'high-voltage',
    assigneeId: SAMPLE_TEAMMATE_ID,
    assigneeIds: [SAMPLE_TEAMMATE_ID],
    // Bottleneck example: moved 7 days ago! (2026-09-14)
    createdAt: '2026-09-12T09:00:00.000Z',
    movedToColumnAt: '2026-09-14T08:00:00.000Z',
    subtasks: [
      { id: 'st-15', text: 'Compile list of missing texture normal maps', completed: true },
      { id: 'st-16', text: 'Awaiting updated geometry export from external modeler', completed: false },
    ],
    definitionOfReady: [
      { id: 'dr-15', text: 'WebGL frame budget benchmark set at 60fps', completed: true },
    ],
    referenceLinks: [
      { id: 'rl-7', title: 'ThreeJS Staging URL', url: 'https://staging.studio3d.app', type: 'general' },
    ],
    notes: '⚠️ Bottleneck Alert: Stuck for >5 days waiting for freelance 3D artist revision. Sent ping message on Slack.',
  },
  {
    id: 'card-8',
    title: 'Interactive Audio Visualizer Web Toy',
    columnId: 'idea',
    order: 0,
    coverImage: '',
    categoryTags: ['Personal', 'Sound Design'],
    energy: 'high-voltage',
    assigneeIds: [],
    createdAt: '2026-09-20T14:00:00.000Z',
    movedToColumnAt: '2026-09-20T14:00:00.000Z',
    subtasks: [],
    definitionOfReady: [
      { id: 'dr-16', text: 'Core concept sketch written', completed: false },
      { id: 'dr-17', text: 'Audio WebAPI prototype tested', completed: false },
    ],
    referenceLinks: [],
    notes: 'Raw thought: Web Audio API FFT analyser node feeding Canvas particles that react to mic input or uploaded MP3.',
  },
  {
    id: 'card-9',
    title: 'Clean up Studio Asset Cloud Storage Folders',
    columnId: 'idea',
    order: 1,
    coverImage: '',
    categoryTags: ['Admin'],
    energy: 'snack',
    assigneeIds: [],
    createdAt: '2026-09-21T02:00:00.000Z',
    movedToColumnAt: '2026-09-21T02:00:00.000Z',
    subtasks: [
      { id: 'st-17', text: 'Archive 2025 raw footage to cold storage', completed: false },
    ],
    definitionOfReady: [],
    referenceLinks: [],
    notes: 'Organize into /RAW, /EXPORTS, /FONTS. Quick 15 min tidy-up.',
  },
  {
    id: 'card-10',
    title: 'Brand Guidelines PDF for Nordic Coffee Roasters',
    columnId: 'review',
    order: 0,
    coverImage: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=600&q=80',
    categoryTags: ['Brand', 'Editorial'],
    energy: 'coffee',
    assigneeId: DEMO_OWNER,
    assigneeIds: [DEMO_OWNER, SAMPLE_TEAMMATE_ID],
    createdAt: '2026-09-15T09:00:00.000Z',
    movedToColumnAt: '2026-09-20T18:00:00.000Z',
    subtasks: [
      { id: 'st-18', text: 'Proofread font license disclaimers', completed: true },
      { id: 'st-19', text: 'Verify color hex values & CMYK equivalents match', completed: true },
      { id: 'st-20', text: 'Partner second-pair-of-eyes check', completed: false },
    ],
    definitionOfReady: [
      { id: 'dr-18', text: 'All design deliverables collected', completed: true },
    ],
    referenceLinks: [
      { id: 'rl-8', title: 'Figma Brand Guide v2.4', url: 'https://figma.com/@nordic/guide', type: 'figma' },
    ],
    notes: 'In final review. Waiting on Alex’s comments before shipping the final PDF.',
  },
  {
    id: 'card-11',
    title: 'New Studio Portfolio Website (2026 Edition)',
    columnId: 'done',
    order: 0,
    coverImage: 'https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=600&q=80',
    categoryTags: ['Brand', 'UI/UX', 'Content'],
    energy: 'high-voltage',
    assigneeId: DEMO_OWNER,
    assigneeIds: [DEMO_OWNER],
    createdAt: '2026-09-02T10:00:00.000Z',
    movedToColumnAt: '2026-09-19T17:00:00.000Z',
    subtasks: [
      { id: 'st-21', text: 'Build responsive grid with smooth transitions', completed: true },
      { id: 'st-22', text: 'SEO and OpenGraph image tags', completed: true },
      { id: 'st-23', text: 'Deploy to Cloud Run production CDN', completed: true },
    ],
    definitionOfReady: [
      { id: 'dr-19', text: 'Lighthouse score > 95', completed: true },
    ],
    referenceLinks: [
      { id: 'rl-9', title: 'Live Production URL', url: 'https://studio-creative.com', type: 'general' },
    ],
    notes: 'Successfully launched! 2,400 unique visitors in first 48 hours.',
  },
];

export interface DeadlineStatus {
  isOverdue: boolean;
  isToday: boolean;
  isSoon: boolean;
  label: string;
  badgeClass: string;
  formattedDate: string;
}

export function formatDeadlineStatus(dueDate?: string, dueTime?: string): DeadlineStatus | null {
  if (!dueDate || !dueDate.trim() || dueDate === 'null' || dueDate === 'undefined' || dueDate === 'none') return null;

  try {
    const dueTimePart = dueTime || '23:59';
    const dueDateTime = new Date(`${dueDate}T${dueTimePart}:00`);
    const now = new Date();

    // Zero out time components for day diff
    const todayZero = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const dueZero = new Date(dueDateTime.getFullYear(), dueDateTime.getMonth(), dueDateTime.getDate());

    const diffDays = Math.round((dueZero.getTime() - todayZero.getTime()) / (1000 * 60 * 60 * 24));

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const formattedDate = `${monthNames[dueDateTime.getMonth()]} ${dueDateTime.getDate()}`;

    if (diffDays < 0) {
      const daysOverdue = Math.abs(diffDays);
      return {
        isOverdue: true,
        isToday: false,
        isSoon: false,
        label: daysOverdue === 1 ? '1d Overdue' : `${daysOverdue}d Overdue`,
        badgeClass: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800 font-bold',
        formattedDate,
      };
    } else if (diffDays === 0) {
      return {
        isOverdue: false,
        isToday: true,
        isSoon: true,
        label: dueTime ? `Due Today at ${dueTime}` : 'Due Today',
        badgeClass: 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-700 font-bold',
        formattedDate,
      };
    } else if (diffDays === 1) {
      return {
        isOverdue: false,
        isToday: false,
        isSoon: true,
        label: 'Due Tomorrow',
        badgeClass: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800 font-medium',
        formattedDate,
      };
    } else if (diffDays <= 3) {
      return {
        isOverdue: false,
        isToday: false,
        isSoon: true,
        label: `Due in ${diffDays}d (${formattedDate})`,
        badgeClass: 'bg-orange-50 dark:bg-orange-950/40 text-orange-800 dark:text-orange-300 border-orange-200 dark:border-orange-800 font-medium',
        formattedDate,
      };
    } else {
      return {
        isOverdue: false,
        isToday: false,
        isSoon: false,
        label: formattedDate,
        badgeClass: 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700 font-medium',
        formattedDate,
      };
    }
  } catch {
    return null;
  }
}

