/**
 * Guided cards: on an empty card, a few questions for its kind (a character, a place, a group…), answered by
 * typing or speaking. Their answers are sorted into the card's sections by the person's Worldbuilding helper in The
 * Business (it never adds anything; skills/liferos-business/world-helper/AGENTS.md), or put in as they are without
 * one. Pure: the questions, the brief, reading the answer, and the card's text.
 */

export interface GuideQuestion {
  id: string;
  ask: string;
  /** The section its answer goes in (without a helper). */
  section: string;
  hint?: string;
}

export interface Guide {
  kind: 'character' | 'place' | 'group' | 'thing' | 'event' | 'any';
  /** The sections the card is sorted into, in order. */
  sections: string[];
  questions: GuideQuestion[];
}

const q = (id: string, ask: string, section: string, hint?: string): GuideQuestion => ({ id, ask, section, ...(hint ? { hint } : {}) });

export const GUIDES: Guide[] = [
  {
    kind: 'character',
    sections: ['Who they are', 'How they look', 'What they want', 'Their past', 'The people around them', 'More'],
    questions: [
      q('who', 'Who are they, in a sentence or two?', 'Who they are', 'What they do, where they stand in the world'),
      q('look', 'What would someone notice first about them?', 'How they look'),
      q('want', 'What do they want more than anything, and what stands in the way?', 'What they want'),
      q('fear', 'What are they afraid of, or ashamed of?', 'What they want'),
      q('past', 'What happened to them before the story that still shapes them?', 'Their past'),
      q('people', 'Who matters to them, for better or worse?', 'The people around them'),
      q('free', 'Anything else? Say whatever comes.', 'More'),
    ],
  },
  {
    kind: 'place',
    sections: ['What it is', 'What it’s like', 'Who lives there', 'Its history', 'Secrets', 'More'],
    questions: [
      q('what', 'What is this place, and where is it?', 'What it is'),
      q('senses', 'Walking in: what do you see, hear and smell?', 'What it’s like'),
      q('people', 'Who lives or works there, and who’s in charge?', 'Who lives there'),
      q('history', 'What happened here that people still talk about?', 'Its history'),
      q('secret', 'What does almost nobody know about it?', 'Secrets'),
      q('free', 'Anything else? Say whatever comes.', 'More'),
    ],
  },
  {
    kind: 'group',
    sections: ['What they are', 'What they want', 'How they work', 'Friends and enemies', 'More'],
    questions: [
      q('what', 'Who are they, and how would an outsider describe them?', 'What they are'),
      q('want', 'What are they after?', 'What they want'),
      q('how', 'How do they work: who leads, how do you join, what are their rules?', 'How they work'),
      q('others', 'Who are their friends and their enemies?', 'Friends and enemies'),
      q('free', 'Anything else? Say whatever comes.', 'More'),
    ],
  },
  {
    kind: 'thing',
    sections: ['What it is', 'What it does', 'Where it came from', 'Where it is now', 'More'],
    questions: [
      q('what', 'What is it, and what does it look like?', 'What it is'),
      q('does', 'What does it do, or what is it for?', 'What it does'),
      q('origin', 'Who made it, and how did it come to be?', 'Where it came from'),
      q('now', 'Where is it now, and who has it?', 'Where it is now'),
      q('free', 'Anything else? Say whatever comes.', 'More'),
    ],
  },
  {
    kind: 'event',
    sections: ['What happened', 'Who was there', 'Why it happened', 'What came of it', 'More'],
    questions: [
      q('what', 'What happened, and when?', 'What happened'),
      q('who', 'Who was there, and who was to blame?', 'Who was there'),
      q('why', 'Why did it happen?', 'Why it happened'),
      q('after', 'What changed because of it?', 'What came of it'),
      q('free', 'Anything else? Say whatever comes.', 'More'),
    ],
  },
  {
    kind: 'any',
    sections: ['What it is', 'Its story', 'How it fits in', 'More'],
    questions: [
      q('what', 'What is it, in a sentence or two?', 'What it is'),
      q('story', 'What’s its story so far?', 'Its story'),
      q('fits', 'How does it touch the rest of the world: its people, places, history?', 'How it fits in'),
      q('free', 'Anything else? Say whatever comes.', 'More'),
    ],
  },
];

/** The questions for a card of this type (by its name, or its top type's). */
export function guideFor(typeNames: string[]): Guide {
  const n = typeNames.join(' ').toLowerCase();
  const kind: Guide['kind'] = /charac|person|people|npc|hero|villain/.test(n) ? 'character' : /place|location|settle|region|city|town|kingdom|planet/.test(n) ? 'place' : /group|faction|organi|guild|house|nation|clan|order/.test(n) ? 'group' : /thing|item|artifact|relic|object|weapon|tech/.test(n) ? 'thing' : /event|battle|war|history/.test(n) ? 'event' : 'any';
  return GUIDES.find((g) => g.kind === kind)!;
}

/** Whether a card's text is empty (or still its type's template, untouched). */
export function isEmptyCard(html: string, template?: string): boolean {
  const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  return !text(html) || (!!template && text(html) === text(template));
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const paragraphs = (text: string) =>
  text
    .split(/\n{2,}|\r\n\r\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('');

/** The card's text from sections (headings with paragraphs). */
export function sectionsHtml(sections: { heading: string; text: string }[]): string {
  return sections
    .filter((s) => s.text.trim())
    .map((s) => `<h2>${esc(s.heading.trim())}</h2>${paragraphs(s.text)}`)
    .join('');
}

/** Without a helper: each answer under its question's section, as written. */
export function answersAsSections(guide: Guide, answers: Record<string, string>): { heading: string; text: string }[] {
  return guide.sections
    .map((heading) => ({ heading, text: guide.questions.filter((x) => x.section === heading && answers[x.id]?.trim()).map((x) => answers[x.id]!.trim()).join('\n\n') }))
    .filter((s) => s.text);
}

/** The task for the helper: the card, the sections, the person's answers, and the rules again. */
export function guidedBrief(input: { card: string; type: string; world: string; guide: Guide; answers: Record<string, string> }): { title: string; description: string } {
  const said = input.guide.questions.filter((x) => input.answers[x.id]?.trim()).map((x) => `Asked: ${x.ask}\nThey said: ${input.answers[x.id]!.trim().slice(0, 4000)}`);
  return {
    title: `Sort the answers about ${input.card}`,
    description: [
      `A card of the story world “${input.world}”: ${input.card}, a ${input.type.toLowerCase()}. Sort the person’s own words below into these sections, in this order: ${input.guide.sections.join(', ')}.`,
      // Said with every task, so any agent the person picks follows the same rules.
      'Use only what they said: never add a fact, name, detail or feeling. Keep their words, only tidying what speaking leaves behind. Something that fits no section goes under “More”. Leave out a section nothing was said for. Answer with the liferos-result block only: {"sections":[{"heading":"…","text":"…"}]}.',
      said.join('\n\n'),
    ].join('\n\n'),
  };
}

/** The helper's answer as sections (only headings and text; nothing else it might have said). */
export function sectionsFrom(data: Record<string, unknown>): { heading: string; text: string }[] {
  const list = Array.isArray(data.sections) ? data.sections : [];
  return list
    .map((s) => s as Record<string, unknown>)
    .map((s) => ({ heading: typeof s.heading === 'string' ? s.heading.trim().slice(0, 80) : '', text: typeof s.text === 'string' ? s.text.trim().slice(0, 20_000) : '' }))
    .filter((s) => s.heading && s.text)
    .slice(0, 12);
}
