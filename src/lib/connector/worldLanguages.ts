import type { PersonId } from '../../types/crm';
import { cleanWord, inLetters, KIND_NAMES, newLanguage, searchWords, WORD_KINDS, type Language, type WordEntry, type WordKind } from '../worlds/dictionary';
import { canEditWorld, newId } from '../worlds/model';
import { changeLanguage, languageById, languagesOf, saveLanguage, worldById, worldsState } from '../worlds/store';
import { Refused, clean } from './shared';

/**
 * A world's languages for AI apps (area `worlds`, part `languages`; tools in tools/worlds.mjs, Stage 8): its
 * dictionaries, read and searched, a new language, and words added or changed by the word itself. Taking words out,
 * a language's script (its font or letters) and deleting a language stay the person's.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

export const LANGUAGE_TOOLS = new Set(['worlds_list_languages', 'worlds_get_language', 'worlds_create_language', 'worlds_save_words']);

function ready(): void {
  if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
}

function languageOf(id: unknown): Language {
  ready();
  const l = languageById(clean(id, 80));
  if (!l) throw new Refused('There’s no language with that id here. worlds_list_languages lists a world’s.');
  return l;
}

const wordOut = (l: Language, w: WordEntry) => ({
  word: w.word,
  meaning: w.meaning,
  ...(w.pronunciation ? { said: w.pronunciation } : {}),
  ...(w.kind ? { kind: KIND_NAMES[w.kind] } : {}),
  ...(w.notes ? { notes: w.notes } : {}),
  ...(inLetters(l.script, w.word) !== w.word ? { written: inLetters(l.script, w.word) } : {}),
});

export async function runLanguageTool(personId: PersonId, tool: string, args: Args, by: string): Promise<Answer> {
  ready();
  switch (tool) {
    case 'worlds_list_languages': {
      const world = worldById(clean(args.worldId, 80));
      if (!world) throw new Refused('There’s no world with that id here. worlds_list lists them.');
      const list = languagesOf(world.id).map((l) => ({ id: l.id, name: l.name, ...(l.about ? { about: l.about } : {}), words: l.words.length, script: l.script?.fontFileId ? 'its own font' : l.script?.letters ? 'its own letters' : 'the alphabet' }));
      return { result: { languages: list }, summary: `Listed ${list.length} language${list.length === 1 ? '' : 's'} of ${world.name}` };
    }
    case 'worlds_get_language': {
      const l = languageOf(args.languageId);
      const q = clean(args.search, 120);
      const words = (q ? searchWords(l, q) : [...l.words].sort((a, b) => a.word.localeCompare(b.word))).slice(0, Math.min(500, Math.max(1, Number(args.limit) || 200)));
      return { result: { id: l.id, name: l.name, ...(l.about ? { about: l.about } : {}), ...(l.script?.letters ? { letters: l.script.letters } : {}), words: words.map((w) => wordOut(l, w)), total: l.words.length }, summary: `Read ${l.name}${q ? ` for “${q}”` : ''}` };
    }
    case 'worlds_create_language': {
      const world = worldById(clean(args.worldId, 80));
      if (!world) throw new Refused('There’s no world with that id here. worlds_list lists them.');
      if (!canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only, so it can’t be changed.`);
      const name = clean(args.name, 80);
      if (!name) throw new Refused('A language needs a name.');
      if (languagesOf(world.id).some((l) => l.name.toLowerCase() === name.toLowerCase())) throw new Refused(`${world.name} already has a language called ${name}.`);
      const now = new Date().toISOString();
      const made = await saveLanguage({ ...newLanguage({ id: newId('language'), worldId: world.id, name, by: personId, at: now }), ...(clean(args.about, 2000) ? { about: clean(args.about, 2000) } : {}) }, { by });
      return { result: { id: made.id, name: made.name }, summary: `Made the language ${made.name} in ${world.name}` };
    }
    case 'worlds_save_words': {
      const l = languageOf(args.languageId);
      const world = worldById(l.worldId);
      if (!world || !canEditWorld(world, personId)) throw new Refused(`${world?.name ?? 'That world'} is shared with the person to view only, so it can’t be changed.`);
      const given = Array.isArray(args.words) ? args.words.slice(0, 200) : [];
      if (!given.length) throw new Refused('words: at least one, like {"word": "thalor", "meaning": "the sea"}.');
      let added = 0;
      let changed = 0;
      await changeLanguage(
        l.id,
        (now) => {
          const words = [...now.words];
          for (const g of given) {
            const r = g as Record<string, unknown>;
            const kindName = clean(r.kind, 20).toLowerCase();
            const kind = (WORD_KINDS as readonly string[]).includes(kindName) ? (kindName as WordKind) : undefined;
            const at = words.findIndex((w) => w.word.toLowerCase() === clean(r.word, 80).toLowerCase());
            const base = at >= 0 ? words[at]! : { id: newId('word'), word: '', meaning: '' };
            const next = cleanWord({ ...base, word: at >= 0 ? base.word : clean(r.word, 80), ...(r.meaning !== undefined ? { meaning: clean(r.meaning, 600) } : {}), ...(r.said !== undefined ? { pronunciation: clean(r.said, 120) } : {}), ...(kind ? { kind } : {}), ...(r.notes !== undefined ? { notes: clean(r.notes, 1200) } : {}) });
            if (!next) continue;
            if (at >= 0) {
              words[at] = next;
              changed += 1;
            } else {
              words.push(next);
              added += 1;
            }
          }
          return { ...now, words };
        },
        { by },
      );
      return { result: { added, changed }, summary: `${added ? `Added ${added}` : ''}${added && changed ? ' and ' : ''}${changed ? `changed ${changed}` : ''}${added || changed ? ' words' : 'Nothing changed'} in ${l.name}` };
    }
    default:
      throw new Refused(`LiferOS doesn’t know ${tool}.`);
  }
}
