/**
 * A curated selection from Fontshare (fontshare.com, by the Indian Type
 * Foundry). Every font here is free for personal and commercial use under the
 * ITF Free Font License or the SIL Open Font License, and is loaded from
 * Fontshare's own font API (src/lib/fonts.ts) only when a page uses it.
 *
 * Generated from api.fontshare.com/v2/fonts, then hand-picked for documents:
 * readable text faces, characterful headline faces, a few scripts and monos.
 */
export type FontGroup = 'Sans' | 'Serif' | 'Display' | 'Script' | 'Mono';

export interface FontshareFont {
  slug: string;
  name: string;
  group: FontGroup;
  /** One file covers every weight (loaded as @1 / @2 for italics). */
  variable: boolean;
  italic: boolean;
  /** Static weights, when the font isn't variable. */
  weights: number[];
  /** In plain words, what it feels like. */
  feel: string;
  license: 'ITF Free Font License' | 'SIL OFL';
  designer: string;
}

const f = (
  slug: string,
  name: string,
  group: FontGroup,
  feel: string,
  designer: string,
  opts: { variable?: boolean; italic?: boolean; weights?: number[]; ofl?: boolean } = {},
): FontshareFont => ({
  slug,
  name,
  group,
  feel,
  designer,
  variable: opts.variable ?? true,
  italic: opts.italic ?? false,
  weights: opts.weights ?? [],
  license: opts.ofl ? 'SIL OFL' : 'ITF Free Font License',
});

export const FONTSHARE_FONTS: FontshareFont[] = [
  // Sans — clean and easy to read
  f('satoshi', 'Satoshi', 'Sans', 'Clean, modern and friendly', 'Deni Anggara', { italic: true }),
  f('general-sans', 'General Sans', 'Sans', 'Neutral and crisp', 'Frode Helland', { italic: true }),
  f('switzer', 'Switzer', 'Sans', 'Swiss-style, calm and precise', 'Jérémie Hornus', { italic: true }),
  f('supreme', 'Supreme', 'Sans', 'Geometric with a bit of edge', 'Jérémie Hornus, Ilya Naumoff', { italic: true }),
  f('author', 'Author', 'Sans', 'Warm, bookish sans', 'Satya Rajpurohit', { italic: true }),
  f('cabinet-grotesk', 'Cabinet Grotesk', 'Sans', 'Bold and quirky grotesk', 'ITF'),
  f('ranade', 'Ranade', 'Sans', 'Soft and elegant', 'Easha Ranade', { italic: true }),
  f('plus-jakarta-sans', 'Plus Jakarta Sans', 'Sans', 'Modern and open', 'Tokotype', { italic: true, ofl: true }),
  f('manrope', 'Manrope', 'Sans', 'Technical but warm', 'Mikhail Sharanda', { ofl: true }),
  f('outfit', 'Outfit', 'Sans', 'Round, geometric and playful', 'Rodrigo Fuenzalida', { ofl: true }),
  f('epilogue', 'Epilogue', 'Sans', 'Editorial grotesk', 'Etcetera Type Co', { italic: true, ofl: true }),
  f('space-grotesk', 'Space Grotesk', 'Sans', 'Techy with personality', 'Florian Karsten', { ofl: true }),
  f('work-sans', 'Work Sans', 'Sans', 'Plain and hard-working', 'Wei Huang', { italic: true, ofl: true }),
  f('public-sans', 'Public Sans', 'Sans', 'Neutral, very readable', 'Pablo Impallari', { italic: true, ofl: true }),
  f('sora', 'Sora', 'Sans', 'Wide and futuristic', 'Jonathan Barnbrook', { italic: true, ofl: true }),
  f('pally', 'Pally', 'Sans', 'Chunky and cheerful', 'Indian Type Foundry'),
  f('pramukh-rounded', 'Pramukh Rounded', 'Sans', 'Soft rounded corners', 'Aarya Purohit', { italic: true }),

  // Serif — for reading and a classic feel
  f('zodiak', 'Zodiak', 'Serif', 'Sharp, high-contrast serif', 'Jérémie Hornus, Gaetan Baehr', { italic: true }),
  f('sentient', 'Sentient', 'Serif', 'Gentle and readable', 'Noopur Choksi', { italic: true }),
  f('gambetta', 'Gambetta', 'Serif', 'Literary and warm', 'Paul Troppmar', { italic: true }),
  f('erode', 'Erode', 'Serif', 'Sturdy, slightly retro', 'Nikhil Ranganathan', { italic: true }),
  f('bespoke-serif', 'Bespoke Serif', 'Serif', 'Refined and contemporary', 'Jérémie Hornus, Théo Guillard', { italic: true }),
  f('recia', 'Recia', 'Serif', 'Crisp editorial serif', 'Carlos de Toro', { italic: true }),
  f('rowan', 'Rowan', 'Serif', 'Calm, bookish', 'Inga Plönnigs', { italic: true }),
  f('neco', 'Neco', 'Serif', 'Playful serif with soft edges', 'Jitka Janečková', { italic: true }),
  f('literata', 'Literata', 'Serif', 'Made for long reading', 'TypeTogether', { italic: true, ofl: true }),
  f('lora', 'Lora', 'Serif', 'Classic with brushed curves', 'Cyreal', { italic: true, ofl: true }),
  f('crimson-pro', 'Crimson Pro', 'Serif', 'Traditional book face', 'Jacques Le Bailly', { italic: true, ofl: true }),
  f('bespoke-slab', 'Bespoke Slab', 'Serif', 'Slab serif, confident', 'Jérémie Hornus, Théo Guillard', { italic: true }),
  f('hoover', 'Hoover', 'Serif', 'Friendly slab serif', 'Gaetan Baehr'),

  // Display — headlines with character
  f('clash-display', 'Clash Display', 'Display', 'Striking, tight headlines', 'Indian Type Foundry'),
  f('clash-grotesk', 'Clash Grotesk', 'Display', 'Bold grotesk headlines', 'Indian Type Foundry'),
  f('chillax', 'Chillax', 'Display', 'Relaxed and rounded', 'Manushi Parikh'),
  f('boska', 'Boska', 'Display', 'Elegant, fashion-magazine serif', 'Barbara Bigosinska', { italic: true }),
  f('panchang', 'Panchang', 'Display', 'Extra wide and loud', 'Barbara Bigosinska, Hitesh Malaviya'),
  f('melodrama', 'Melodrama', 'Display', 'Dramatic condensed serif', 'Shaily Patel'),
  f('tanker', 'Tanker', 'Display', 'Heavy, poster-style', 'Ruosi Huang', { variable: false, weights: [400] }),
  f('stardom', 'Stardom', 'Display', 'Glamorous and theatrical', 'Indian Type Foundry', { variable: false, weights: [400] }),
  f('nippo', 'Nippo', 'Display', 'Blocky and geometric', 'Manushi Parikh'),
  f('bespoke-stencil', 'Bespoke Stencil', 'Display', 'Stencil cut, industrial', 'Jérémie Hornus, Théo Guillard', { italic: true }),
  f('gambarino', 'Gambarino', 'Display', 'Quirky vintage serif', 'Théo Guillard', { variable: false, weights: [400] }),
  f('excon', 'Excon', 'Display', 'Mechanical, sci-fi', 'Alisa Nowak'),

  // Script — handwritten feel
  f('telma', 'Telma', 'Script', 'Bouncy brush script', 'Jitka Janečková'),
  f('britney', 'Britney', 'Script', 'Retro, bubbly', 'Diana Ovezea, Sabina Chipară'),
  f('comico', 'Comico', 'Script', 'Comic-book hand lettering', 'Frode Helland', { variable: false, weights: [400] }),
  f('kalam', 'Kalam', 'Script', 'Casual handwriting', 'Indian Type Foundry', { ofl: true }),
  f('dancing-script', 'Dancing Script', 'Script', 'Lively cursive', 'Impallari Type', { ofl: true }),

  // Mono — code and data
  f('jet-brains-mono', 'JetBrains Mono', 'Mono', 'Code, clear and even', 'JetBrains', { italic: true, ofl: true }),
  f('azeret-mono', 'Azeret Mono', 'Mono', 'Stylish monospace', 'Displaay, Martin Vácha', { italic: true, ofl: true }),
];

export const FONT_GROUPS: FontGroup[] = ['Sans', 'Serif', 'Display', 'Script', 'Mono'];

/** Ready-made heading + text pairings for a page. */
export interface FontPairing {
  id: string;
  name: string;
  heading: string;
  body: string;
}

export const FONT_PAIRINGS: FontPairing[] = [
  { id: 'modern', name: 'Modern', heading: 'clash-display', body: 'general-sans' },
  { id: 'editorial', name: 'Editorial', heading: 'boska', body: 'satoshi' },
  { id: 'classic', name: 'Classic', heading: 'zodiak', body: 'sentient' },
  { id: 'bookish', name: 'Bookish', heading: 'gambetta', body: 'literata' },
  { id: 'swiss', name: 'Swiss', heading: 'switzer', body: 'switzer' },
  { id: 'friendly', name: 'Friendly', heading: 'chillax', body: 'outfit' },
  { id: 'magazine', name: 'Magazine', heading: 'melodrama', body: 'author' },
  { id: 'tech', name: 'Tech', heading: 'space-grotesk', body: 'manrope' },
  { id: 'bold', name: 'Bold statement', heading: 'panchang', body: 'supreme' },
  { id: 'playful', name: 'Playful', heading: 'pally', body: 'pramukh-rounded' },
];

export const FONT_BY_SLUG = new Map(FONTSHARE_FONTS.map((font) => [font.slug, font]));
