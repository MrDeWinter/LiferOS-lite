import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, ExternalLink, EyeOff, ImagePlus, KeyRound, Link2, Mail, Package, ScrollText, StickyNote, Trash2, X } from 'lucide-react';
import { CrmDialog } from '../crm/forms';
import { SegmentedControl } from '../ui/SegmentedControl';
import { mapPicture } from '../../lib/images';
import * as I from '../../lib/worlds/inside';
import type * as M from '../../lib/worlds/maps';
import { putWorldFile, worldFileUrl } from '../../lib/worlds/store';
import type { OpenWorld } from '../../lib/worlds/useWorld';

/**
 * What's inside a placed asset, and links to websites: the inspector's part that fills a chest, a desk or a
 * safe with the story's notes, letters, diaries, things and pictures (each shown, blurred or hidden from a site's
 * readers) and locks it with a word; the reading view a double-click opens; and a link field for anything on a map.
 */

const KIND_ICON: Record<I.InsideKind, React.ReactNode> = {
  note: <StickyNote size={13} aria-hidden="true" />,
  letter: <Mail size={13} aria-hidden="true" />,
  diary: <BookOpen size={13} aria-hidden="true" />,
  object: <Package size={13} aria-hidden="true" />,
  picture: <ImagePlus size={13} aria-hidden="true" />,
};

/** A box saved when it's left (a textarea or an input). */
const Kept: React.FC<{ value: string; label: string; placeholder?: string; area?: boolean; max: number; onSave: (v: string) => void }> = ({ value, label, placeholder, area, max, onSave }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const props = { className: 'crm-input', 'aria-label': label, placeholder, value: draft, maxLength: max, onBlur: () => draft !== value && onSave(draft) };
  return area ? <textarea {...props} rows={5} onChange={(e) => setDraft(e.target.value)} /> : <input {...props} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />;
};

/** A link to a website: kept only when it's one, said in words when it isn't. */
export const LinkField: React.FC<{ url?: string; onChange: (url: string | null) => void }> = ({ url, onChange }) => {
  const [draft, setDraft] = useState(url ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => setDraft(url ?? ''), [url]);
  const done = () => {
    const t = draft.trim();
    if (!t) {
      setProblem(null);
      if (url) onChange(null);
      return;
    }
    const why = I.urlProblem(t);
    setProblem(why);
    if (!why) {
      const clean = I.cleanUrl(t)!;
      setDraft(clean);
      if (clean !== url) onChange(clean);
    }
  };
  return (
    <div className="world-map__field world-map__field--wrap">
      <span>Website</span>
      <div className="world-inside__link">
        <input className="crm-input" aria-label="A link to a website" placeholder="https://…" value={draft} maxLength={I.INSIDE_LIMITS.url} onChange={(e) => setDraft(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
        {url && (
          <a className="btn-modern-ghost" href={url} target="_blank" rel="noopener noreferrer" title={`Opens ${I.urlSite(url)} in a new tab`}>
            <ExternalLink size={13} /> Open
          </a>
        )}
        {problem && <span className="world-problem">{problem}</span>}
      </div>
    </div>
  );
};

/** Opens a website in a new tab that never learns where it came from. */
export const openLink = (url: string) => {
  const clean = I.cleanUrl(url);
  if (clean) window.open(clean, '_blank', 'noopener,noreferrer');
};

/** The inspector's What's inside, for one placed asset. */
export const InsideFields: React.FC<{ ow: OpenWorld; deco: M.MapDecoration; storage: boolean; onChange: (patch: (d: M.MapDecoration) => M.MapDecoration) => void; onOpen: () => void }> = ({ ow, deco, storage, onChange, onOpen }) => {
  const things = deco.inside ?? [];
  const [openId, setOpenId] = useState<string | null>(null);
  const [locking, setLocking] = useState(!!deco.lock);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pictureFor, setPictureFor] = useState<string | null>(null);
  const setThings = (next: I.InsideThing[]) =>
    onChange((d) => {
      const { inside: _i, ...rest } = d;
      return next.length ? { ...rest, inside: next } : rest;
    });
  const setThing = (id: string, patch: Partial<I.InsideThing>) => setThings(things.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const add = (kind: I.InsideKind) => {
    const id = I.insideId();
    setThings([...things, { id, kind, title: I.INSIDE_KINDS.find((k) => k.id === kind)!.name.replace(/^An? /, '').replace(/^./, (c) => c.toUpperCase()), show: 'shown' as const }].slice(0, I.INSIDE_LIMITS.things));
    setOpenId(id);
  };
  const move = (id: string, by: -1 | 1) => {
    const i = things.findIndex((t) => t.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= things.length) return;
    const next = [...things];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setThings(next);
  };
  const setLock = (lock: I.InsideLock | null) =>
    onChange((d) => {
      const { lock: _l, ...rest } = d;
      return lock ? { ...rest, lock } : rest;
    });
  return (
    <section className="world-inside" aria-label="What’s inside">
      <div className="world-inside__head">
        <strong>What’s inside</strong>
        <span className="t-footnote">{things.length ? `${things.length} ${things.length === 1 ? 'thing' : 'things'}` : storage ? 'Nothing yet' : 'Anything can hold things'}</span>
        <span style={{ flex: 1 }} />
        {things.length > 0 && (
          <button type="button" className="btn-modern-ghost" onClick={onOpen} title="As readers see it">
            <BookOpen size={13} /> Open it
          </button>
        )}
      </div>
      {things.map((t, i) => (
        <div key={t.id} className="world-inside__thing" data-open={openId === t.id ? '' : undefined}>
          <button type="button" className="world-inside__title" aria-expanded={openId === t.id} onClick={() => setOpenId(openId === t.id ? null : t.id)}>
            {KIND_ICON[t.kind]} <span>{t.title}</span>
            {t.show === 'hidden' && (
              <span className="world-inside__show" title="Readers never see it">
                <EyeOff size={11} aria-hidden="true" /> hidden
              </span>
            )}
            {t.show === 'blurred' && (
              <span className="world-inside__show" title="Readers see it blurred until they open it">
                blurred
              </span>
            )}
          </button>
          <button type="button" className="icon-btn" aria-label={`Move ${t.title} up`} disabled={i === 0} onClick={() => move(t.id, -1)}>
            <ChevronUp size={12} />
          </button>
          <button type="button" className="icon-btn" aria-label={`Move ${t.title} down`} disabled={i === things.length - 1} onClick={() => move(t.id, 1)}>
            <ChevronDown size={12} />
          </button>
          <button type="button" className="icon-btn" aria-label={`Take ${t.title} out`} onClick={() => setThings(things.filter((x) => x.id !== t.id))}>
            <Trash2 size={12} />
          </button>
          {openId === t.id && (
            <div className="world-inside__edit">
              <Kept value={t.title} label="Its title" max={I.INSIDE_LIMITS.title} onSave={(title) => title.trim() && setThing(t.id, { title: title.trim() })} />
              <select className="world-plain-select" aria-label="What it is" value={t.kind} onChange={(e) => setThing(t.id, { kind: e.target.value as I.InsideKind })}>
                {I.INSIDE_KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </select>
              {t.kind !== 'picture' && <Kept area value={t.text ?? ''} label="Its words" placeholder={t.kind === 'letter' ? 'My dearest…' : t.kind === 'diary' ? 'The 3rd of March. Rain again…' : 'What it says, or what it is'} max={I.INSIDE_LIMITS.text} onSave={(text) => setThing(t.id, { text: text || undefined })} />}
              <select className="world-plain-select" aria-label="Its card" value={t.cardId ?? ''} onChange={(e) => setThing(t.id, { cardId: e.target.value || undefined })}>
                <option value="">{t.kind === 'object' ? 'Which card it is…' : 'A card it’s about (none)'}</option>
                {ow.cards.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="world-map__row">
                <button type="button" className="btn-modern-ghost" onClick={() => { setPictureFor(t.id); fileRef.current?.click(); }}>
                  <ImagePlus size={13} /> {t.picture ? 'Another picture' : 'A picture of it'}
                </button>
                {t.picture && (
                  <button type="button" className="btn-modern-ghost" onClick={() => setThing(t.id, { picture: undefined })}>
                    <X size={13} /> No picture
                  </button>
                )}
              </div>
              <SegmentedControl ariaLabel="Shown to readers" size="small" value={t.show} onChange={(show) => setThing(t.id, { show })} options={I.SHOW_TO_READERS.map((s) => ({ value: s.id, label: s.name }))} />
            </div>
          )}
        </div>
      ))}
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="A picture of it" onChange={async (e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f || !pictureFor) return;
        const pic = await mapPicture(f, 1600, 60_000);
        const fileId = await putWorldFile(ow.world.id, pic.blob);
        setThing(pictureFor, { picture: fileId });
      }} />
      <div className="world-map__row world-inside__add" aria-label="Put something in">
        {I.INSIDE_KINDS.map((k) => (
          <button key={k.id} type="button" className="btn-modern-ghost" disabled={things.length >= I.INSIDE_LIMITS.things} onClick={() => add(k.id)}>
            {KIND_ICON[k.id]} {k.name.replace(/^An? /, '')}
          </button>
        ))}
      </div>
      <label className="world-site__check">
        <input type="checkbox" checked={locking} onChange={() => { if (locking) setLock(null); setLocking(!locking); }} /> <KeyRound size={13} aria-hidden="true" /> Locked
      </label>
      {locking && (
        <div className="world-inside__lock">
          <Kept value={deco.lock?.word ?? ''} label="The word that opens it" placeholder="The word that opens it" max={I.INSIDE_LIMITS.word} onSave={(word) => (word.trim() ? setLock({ ...(deco.lock ?? {}), word: word.trim() }) : setLock(null))} />
          <Kept value={deco.lock?.hint ?? ''} label="A hint for readers" placeholder="A hint for readers (optional)" max={I.INSIDE_LIMITS.hint} onSave={(hint) => deco.lock && setLock({ ...deco.lock, hint: hint.trim() || undefined })} />
          <select className="world-plain-select" aria-label="Its key" value={deco.lock?.keyCardId ?? ''} onChange={(e) => deco.lock && setLock({ ...deco.lock, keyCardId: e.target.value || undefined })}>
            <option value="">Its key in the story (none)</option>
            {ow.cards.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <p className="t-footnote" style={{ margin: 0 }}>On a published site, what’s inside is kept sealed with this word: a reader types it to open it. You and the people the world is shared with always see it.</p>
        </div>
      )}
    </section>
  );
};

/** What's inside, to read (a double-click on it, or Open it). Hidden things are said to be hidden. */
export const InsideDialog: React.FC<{ ow: OpenWorld; deco: M.MapDecoration | null; title: string; onClose: () => void }> = ({ ow, deco, title, onClose }) => {
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [pictures, setPictures] = useState<Record<string, string>>({});
  useEffect(() => {
    setRevealed(new Set());
    let gone = false;
    void (async () => {
      const out: Record<string, string> = {};
      for (const t of deco?.inside ?? []) if (t.picture) out[t.id] = (await worldFileUrl(ow.world.id, t.picture).catch(() => null)) ?? '';
      if (!gone) setPictures(out);
    })();
    return () => {
      gone = true;
    };
  }, [deco?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <CrmDialog open={!!deco} onOpenChange={(o) => !o && onClose()} title={title} description={deco?.lock ? `Locked${deco.lock.hint ? `: “${deco.lock.hint}”` : ''}. Readers of a published site type the word to open it.` : 'What’s kept in it.'} width={560} footer={<div className="world-map__row"><button type="button" className="btn-modern-secondary" onClick={onClose}>Close</button></div>}>
      <div className="world-inside__read">
        {(deco?.inside ?? []).map((t) => {
          const blurred = t.show === 'blurred' && !revealed.has(t.id);
          const card = t.cardId ? ow.byId.get(t.cardId) : undefined;
          return (
            <article key={t.id} className="world-inside__page" data-kind={t.kind}>
              <header>
                {KIND_ICON[t.kind]} <strong>{t.title}</strong>
                {t.show === 'hidden' && <span className="t-footnote"> · hidden from readers</span>}
              </header>
              <div className="world-inside__body" data-blurred={blurred ? '' : undefined}>
                {pictures[t.id] && <img src={pictures[t.id]} alt="" />}
                {t.text && <p>{t.text}</p>}
                {card && <p className="t-footnote">{t.kind === 'object' ? 'It’s' : 'About'} {card.name}.</p>}
              </div>
              {blurred && (
                <button type="button" className="btn-modern-secondary" onClick={() => setRevealed(new Set([...revealed, t.id]))}>
                  <ScrollText size={13} /> Read it
                </button>
              )}
            </article>
          );
        })}
        {deco?.url && (
          <a className="btn-modern-secondary" href={deco.url} target="_blank" rel="noopener noreferrer">
            <Link2 size={13} /> {I.urlSite(deco.url)}
          </a>
        )}
      </div>
    </CrmDialog>
  );
};
