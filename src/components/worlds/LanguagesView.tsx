import React, { useEffect, useMemo, useState } from 'react';
import { Languages, MoreHorizontal, Pencil, Plus, Search, Trash2, Type, Upload, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { CrmDialog, DialogButtons, FormField, TextInput } from '../crm/forms';
import { confirmAction } from '../../lib/confirm';
import { usePeople } from '../../lib/people';
import * as D from '../../lib/worlds/dictionary';
import { mapId } from '../../lib/worlds/maps';
import { openLanguage, openView } from '../../lib/worlds/nav';
import { changeLanguage, deleteLanguage, putWorldFile, removeWorldFile, saveLanguage, worldFileUrl } from '../../lib/worlds/store';
import type { OpenWorld } from '../../lib/worlds/useWorld';

/**
 * A world's languages: dictionaries of its own words, each with its meaning, how it's said and what kind of
 * word it is, written in the language's own script when it has one: a font the author uploads, or letters mapped to
 * other signs. Their words are pointed out where they're written (the card editor shows the meaning on hover).
 */

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The language's font, loaded once per page as its own family. */
export function useScriptFont(worldId: string, language: Pick<D.Language, 'id' | 'script'> | undefined): string | undefined {
  const [family, setFamily] = useState<string | undefined>();
  const fileId = language?.script?.fontFileId;
  useEffect(() => {
    setFamily(undefined);
    if (!fileId || !language) return;
    let live = true;
    const name = `liferos-script-${language.id}`;
    void worldFileUrl(worldId, fileId).then(async (url) => {
      if (!url || !live) return;
      try {
        if (![...document.fonts].some((f) => f.family === name)) {
          const face = new FontFace(name, `url("${url}")`);
          await face.load();
          document.fonts.add(face);
        }
        if (live) setFamily(name);
      } catch {
        // a font the browser can't read: the words show in letters instead
      }
    });
    return () => {
      live = false;
    };
  }, [worldId, fileId, language?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return family;
}

/** A word as the language writes it: its letters mapped, in its font. */
export const ScriptWord: React.FC<{ language: D.Language; family?: string; text: string; className?: string }> = ({ language, family, text, className }) => {
  const mapped = D.inLetters(language.script, text);
  if (!family && mapped === text) return null;
  return (
    <span className={`world-script${className ? ` ${className}` : ''}`} style={family ? { fontFamily: `"${family}", serif` } : undefined} lang="und">
      {mapped}
    </span>
  );
};

export const LanguagesView: React.FC<{ ow: OpenWorld }> = ({ ow }) => {
  const [making, setMaking] = useState(false);
  return (
    <div className="world-pad">
      {!ow.languages.length ? (
        <section className="world-firststeps">
          <h2 className="world-section__title">Languages</h2>
          <div className="world-emptymap surface-card">
            <Languages size={22} aria-hidden="true" />
            <strong>Start a language</strong>
            <span className="t-subheadline">A dictionary of the world’s own words: what each means, how it’s said, what kind of word it is. Give it a script of its own (a font, or letters written as other signs), and its words show their meaning wherever you write them.</span>
            <button type="button" className="btn-modern-primary" disabled={!ow.canEdit} onClick={() => setMaking(true)}>
              <Plus size={14} /> New language
            </button>
          </div>
        </section>
      ) : (
        <div className="world-maps">
          {ow.languages.map((l) => (
            <button key={l.id} type="button" className="world-mapcard surface-card world-historycard" onClick={() => openLanguage(l.id)}>
              <span className="world-historycard__icon" aria-hidden="true">
                <Languages size={18} />
              </span>
              <span className="world-mapcard__text">
                <strong>{l.name}</strong>
                <span className="t-footnote">
                  {l.words.length} {l.words.length === 1 ? 'word' : 'words'}
                  {l.script?.fontFileId ? ' · its own font' : l.script?.letters ? ' · its own letters' : ''}
                </span>
              </span>
            </button>
          ))}
          {ow.canEdit && (
            <button type="button" className="world-mapcard world-mapcard--new" onClick={() => setMaking(true)}>
              <Plus size={18} /> New language
            </button>
          )}
        </div>
      )}
      <NewLanguageDialog open={making} onOpenChange={setMaking} ow={ow} />
    </div>
  );
};

const NewLanguageDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld }> = ({ open, onOpenChange, ow }) => {
  const { me } = usePeople();
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (open) {
      setName('');
      setProblem('');
    }
  }, [open]);
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New language"
      width={440}
      onSubmit={async () => {
        if (!name.trim()) return;
        try {
          const l = D.newLanguage({ id: mapId('language'), worldId: ow.world.id, name: name.trim(), by: me.id, at: new Date().toISOString() });
          await saveLanguage(l);
          onOpenChange(false);
          openLanguage(l.id);
        } catch (e) {
          setProblem(errorText(e));
        }
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Make it" disabled={!name.trim()} />}
    >
      <FormField label="Its name" wide>
        <TextInput autoFocus value={name} maxLength={D.LANGUAGE_LIMITS.name} placeholder="Old Coastal" onChange={(e) => setName(e.target.value)} />
      </FormField>
      {problem && <p className="world-problem">{problem}</p>}
    </CrmDialog>
  );
};

export const LanguageStage: React.FC<{ ow: OpenWorld; language: D.Language; ask?: { find?: string; add?: string } }> = ({ ow, language }) => {
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<D.WordEntry | 'new' | null>(null);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [problem, setProblem] = useState('');
  const family = useScriptFont(ow.world.id, language);
  const words = useMemo(() => D.searchWords(language, q), [language, q]);
  // Asked from a card's text: find or add a word.
  useEffect(() => {
    const asked = sessionStorage.getItem('liferos.worlds.word-ask');
    if (!asked) return;
    sessionStorage.removeItem('liferos.worlds.word-ask');
    try {
      const a = JSON.parse(asked) as { language: string; find?: string; add?: string };
      if (a.language !== language.id) return;
      if (a.add) setEditing({ id: '', word: a.add, meaning: '' });
      else if (a.find) setQ(a.find);
    } catch {
      // nothing asked
    }
  }, [language.id]);
  return (
    <div className="world-pad world-language">
      <div className="world-history__head">
        <div>
          <h2 className="world-section__title" style={{ margin: 0 }}>
            {language.name} <span className="t-footnote">{language.words.length} words</span>
          </h2>
          {language.about && <p className="t-footnote" style={{ margin: '0.2rem 0 0' }}>{language.about}</p>}
        </div>
        <span style={{ flex: 1 }} />
        {ow.canEdit && (
          <>
            <button type="button" className="btn-modern-secondary" onClick={() => setScriptOpen(true)}>
              <Type size={13} /> Its script…
            </button>
            <button type="button" className="btn-modern-primary" onClick={() => setEditing('new')}>
              <Plus size={13} /> A word
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className="icon-btn" aria-label="More for this language" />}>
                <MoreHorizontal size={14} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={async () => {
                    if (!(await confirmAction({ title: `Delete ${language.name}?`, description: `Its ${language.words.length} words go, for everyone in this world. Text written with them stays as it is.`, confirmLabel: 'Delete language' }))) return;
                    await deleteLanguage(language.id).catch((e) => setProblem(errorText(e)));
                    openView('languages');
                  }}
                >
                  <Trash2 size={13} /> Delete language…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </div>
      <label className="search-field world-language__search">
        <Search size={13} aria-hidden="true" />
        <input type="search" aria-label={`Search ${language.name}`} placeholder="A word, or what it means" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {problem && <p className="world-problem">{problem}</p>}
      {!language.words.length ? (
        <p className="t-callout muted">No words yet. Add them here, or select a word in a card’s text and choose Dictionary.</p>
      ) : !words.length ? (
        <p className="t-callout muted">Nothing in {language.name} matches “{q}”.</p>
      ) : (
        <ul className="world-words">
          {words.map((w) => (
            <li key={w.id} className="world-word">
              <div className="world-word__head">
                <strong>{w.word}</strong>
                <ScriptWord language={language} family={family} text={w.word} />
                {w.pronunciation && <span className="t-footnote">/{w.pronunciation}/</span>}
                {w.kind && <span className="crm-chip">{D.KIND_NAMES[w.kind]}</span>}
                <span style={{ flex: 1 }} />
                {ow.canEdit && (
                  <button type="button" className="icon-btn" aria-label={`Change ${w.word}`} onClick={() => setEditing(w)}>
                    <Pencil size={12} />
                  </button>
                )}
              </div>
              <span>{w.meaning}</span>
              {w.notes && <span className="t-footnote">{w.notes}</span>}
            </li>
          ))}
        </ul>
      )}
      <WordDialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        language={language}
        word={editing === 'new' ? null : editing}
        onSave={async (w) => {
          await changeLanguage(language.id, (l) => {
            const id = w.id || mapId('word');
            const exists = l.words.some((x) => x.id === w.id);
            return { ...l, words: exists ? l.words.map((x) => (x.id === w.id ? { ...w, id } : x)) : [...l.words, { ...w, id }] };
          }).catch((e) => setProblem(errorText(e)));
        }}
        onRemove={async (id) => {
          await changeLanguage(language.id, (l) => ({ ...l, words: l.words.filter((x) => x.id !== id) })).catch((e) => setProblem(errorText(e)));
        }}
      />
      <ScriptDialog open={scriptOpen} onOpenChange={setScriptOpen} ow={ow} language={language} family={family} />
    </div>
  );
};

const WordDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; language: D.Language; word: D.WordEntry | null; onSave: (w: D.WordEntry) => Promise<void>; onRemove: (id: string) => Promise<void> }> = ({ open, onOpenChange, language, word, onSave, onRemove }) => {
  const [draft, setDraft] = useState<D.WordEntry>({ id: '', word: '', meaning: '' });
  useEffect(() => {
    if (open) setDraft(word ?? { id: '', word: '', meaning: '' });
  }, [open, word]);
  const twin = language.words.find((w) => w.id !== draft.id && w.word.toLowerCase() === draft.word.trim().toLowerCase());
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={word?.id ? `Change “${word.word}”` : `A word in ${language.name}`}
      width={520}
      onSubmit={async () => {
        if (!draft.word.trim()) return;
        const clean = D.cleanWord({ ...draft, id: draft.id || 'new' });
        if (!clean) return;
        await onSave({ ...clean, id: draft.id });
        onOpenChange(false);
      }}
      footer={
        <div className="world-map__row" style={{ justifyContent: 'flex-end' }}>
          {word?.id && (
            <button
              type="button"
              className="btn-modern-ghost"
              onClick={async () => {
                await onRemove(word.id);
                onOpenChange(false);
              }}
            >
              <Trash2 size={13} /> Remove the word
            </button>
          )}
          <DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Save" disabled={!draft.word.trim()} />
        </div>
      }
    >
      <FormField label="The word" wide hint={twin ? `${language.name} already has “${twin.word}”: ${twin.meaning}` : undefined}>
        <TextInput autoFocus value={draft.word} maxLength={D.LANGUAGE_LIMITS.word} onChange={(e) => setDraft({ ...draft, word: e.target.value })} />
      </FormField>
      <FormField label="What it means" wide>
        <TextInput value={draft.meaning} maxLength={D.LANGUAGE_LIMITS.meaning} onChange={(e) => setDraft({ ...draft, meaning: e.target.value })} />
      </FormField>
      <FormField label="How it’s said">
        <TextInput value={draft.pronunciation ?? ''} maxLength={120} placeholder="KAH-rin" onChange={(e) => setDraft({ ...draft, pronunciation: e.target.value })} />
      </FormField>
      <FormField label="Kind of word">
        <select className="world-plain-select" value={draft.kind ?? ''} onChange={(e) => setDraft({ ...draft, kind: (e.target.value || undefined) as D.WordKind | undefined })}>
          <option value="">—</option>
          {D.WORD_KINDS.map((k) => (
            <option key={k} value={k}>
              {D.KIND_NAMES[k]}
            </option>
          ))}
        </select>
      </FormField>
      <FormField label="Notes" wide>
        <TextInput value={draft.notes ?? ''} maxLength={D.LANGUAGE_LIMITS.notes} placeholder="Where it comes from, how it’s used" onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
      </FormField>
    </CrmDialog>
  );
};

const ScriptDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld; language: D.Language; family?: string }> = ({ open, onOpenChange, ow, language, family }) => {
  const [rows, setRows] = useState<[string, string][]>([]);
  const [about, setAbout] = useState('');
  const [problem, setProblem] = useState('');
  const [sample, setSample] = useState('');
  useEffect(() => {
    if (!open) return;
    setRows(Object.entries(language.script?.letters ?? {}));
    setAbout(language.about ?? '');
    setSample(language.words[0]?.word ?? language.name);
    setProblem('');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const letters = Object.fromEntries(rows.filter(([k, v]) => k.trim() && v.trim()).map(([k, v]) => [k.trim().toLowerCase(), v.trim()]));
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`${language.name}’s script`}
      description="How the language is written: in a font of your own (a .ttf, .otf or .woff file, which should be yours to use), or with letters written as other signs (“th” as ᚦ). Words show this way beside their spelling."
      width={600}
      onSubmit={async () => {
        try {
          await changeLanguage(language.id, (l) => ({ ...l, about: about.trim() || undefined, script: { ...(l.script ?? {}), letters: Object.keys(letters).length ? letters : undefined } }));
          onOpenChange(false);
        } catch (e) {
          setProblem(errorText(e));
        }
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Save" />}
    >
      <FormField label="About the language" wide>
        <TextInput value={about} maxLength={D.LANGUAGE_LIMITS.about} placeholder="Spoken on the coast; borrowed from the old trade tongue" onChange={(e) => setAbout(e.target.value)} />
      </FormField>
      <div className="world-site__field world-site__field--wide" data-wide="">
        <span>A font</span>
        <div className="world-map__row">
          <label className="btn-modern-secondary">
            <Upload size={13} /> {language.script?.fontFileId ? `Another font (now ${language.script.fontName ?? 'yours'})…` : 'Upload a font…'}
            <input
              type="file"
              accept=".ttf,.otf,.woff,.woff2,font/*"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                if (file.size > 4 * 1024 * 1024) return setProblem('That font is too big (4 MB at most).');
                try {
                  const fileId = await putWorldFile(ow.world.id, new Blob([await file.arrayBuffer()], { type: file.type || 'font/ttf' }));
                  const was = language.script?.fontFileId;
                  await changeLanguage(language.id, (l) => ({ ...l, script: { ...(l.script ?? {}), fontFileId: fileId, fontName: file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 80) } }));
                  if (was) await removeWorldFile(ow.world.id, was).catch(() => {});
                } catch (err) {
                  setProblem(errorText(err));
                }
              }}
            />
          </label>
          {language.script?.fontFileId && (
            <button
              type="button"
              className="btn-modern-ghost"
              onClick={async () => {
                const was = language.script!.fontFileId!;
                await changeLanguage(language.id, (l) => ({ ...l, script: { ...(l.script ?? {}), fontFileId: undefined, fontName: undefined } }));
                await removeWorldFile(ow.world.id, was).catch(() => {});
              }}
            >
              <X size={12} /> No font
            </button>
          )}
        </div>
      </div>
      <div className="world-site__field world-site__field--wide" data-wide="">
        <span>Letters written as other signs</span>
        <div className="world-letters">
          {rows.map(([k, v], i) => (
            <span key={i} className="world-letters__pair">
              <input className="crm-input" aria-label="Letters" value={k} maxLength={6} onChange={(e) => setRows(rows.map((r, j) => (j === i ? [e.target.value, r[1]] : r)))} />
              <span aria-hidden="true">→</span>
              <input className="crm-input" aria-label="Written as" value={v} maxLength={8} onChange={(e) => setRows(rows.map((r, j) => (j === i ? [r[0], e.target.value] : r)))} />
              <button type="button" className="icon-btn" aria-label="Remove" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                <X size={11} />
              </button>
            </span>
          ))}
          {rows.length < D.LANGUAGE_LIMITS.letters && (
            <button type="button" className="btn-modern-ghost" onClick={() => setRows([...rows, ['', '']])}>
              <Plus size={12} /> A letter
            </button>
          )}
        </div>
      </div>
      <FormField label="Try it" wide>
        <TextInput value={sample} onChange={(e) => setSample(e.target.value)} />
      </FormField>
      <p className="world-script world-script--big" style={family ? { fontFamily: `"${family}", serif` } : undefined}>
        {D.inLetters({ letters }, sample)}
      </p>
      {problem && <p className="world-problem">{problem}</p>}
    </CrmDialog>
  );
};
