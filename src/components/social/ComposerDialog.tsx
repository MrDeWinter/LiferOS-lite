import React, { useMemo, useRef, useState } from 'react';
import { Braces, CalendarClock, ChartNoAxesColumn, FileText, Hash, ImagePlus, Images, LayoutTemplate, Plus, Send, X } from 'lucide-react';
import type { PersonId } from '../../types';
import { confirmAction } from '../../lib/confirm';
import { insertAtCursor } from '../../lib/emoji';
import { PROVIDERS } from '../../lib/social/providers';
import { DOCUMENT_ACCEPT, documentProblem, documentTypeOf } from '../../lib/social/documents';
import { describePicture, isPictureType, pictureProblem } from '../../lib/social/pictures';
import { publishPost } from '../../lib/social/publisher';
import { POLL_DAYS, POLL_OPTIONS, POLL_OPTION_MAX, POLL_QUESTION_MAX, emptyPoll, emptyVersion, hashtagLine, isEditable, keepDone, lengthOn, limitsOf, momentOf, nextFreeSlot, partsOfMoment, problemsWith, resolveVersionFor, tidy } from '../../lib/social/rules';
import { BUILTIN_NAMES, contextFor, resolveText } from '../../lib/social/variables';
import { newMediaId, newPostId, newTagId, saveMedia, saveMediaMeta, savePost, saveTag, useSocialData, useSocialDevice } from '../../lib/social/store';
import type { PostVersion, SocialPost } from '../../lib/social/types';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { EmojiButton } from '../emoji/EmojiPicker';
import { AccountChip, Thumb, whenText } from './parts';
import { TagDot, nextTagColor } from './TagsDialog';
import { TemplateDialog } from './LibraryView';
import { PostPreview } from './PostPreview';

/**
 * Social's composer: one post for several accounts, with a version for any account that should say it differently,
 * a thread, pictures, tags and a time. Nothing is posted until the person says so (Schedule or Post now), and what
 * can't go out is said in words before they can.
 */

export interface ComposerStart {
  /** An existing post to change. */
  post?: SocialPost;
  /** A new post: on this day (YYYY-MM-DD), at this time, for these accounts. */
  day?: string;
  time?: string;
  accountIds?: string[];
}

interface Draft {
  accountIds: string[];
  original: PostVersion;
  versions: Record<string, PostVersion>;
  tagIds: string[];
  day: string;
  time: string;
  note: string;
}

const zone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return '';
  }
};

function initialDraft(start: ComposerStart, defaults: string[], existing: string[]): Draft {
  const post = start.post;
  if (post) {
    const when = post.scheduledAt ? partsOfMoment(post.scheduledAt) : { day: '', time: '' };
    return { accountIds: [...post.accountIds], original: JSON.parse(JSON.stringify(post.original)), versions: JSON.parse(JSON.stringify(post.versions)), tagIds: [...post.tagIds], day: when.day, time: when.time, note: post.note ?? '' };
  }
  const chosen = (start.accountIds ?? defaults).filter((id) => existing.includes(id));
  return { accountIds: chosen.length ? chosen : existing.length === 1 ? existing : [], original: emptyVersion(), versions: {}, tagIds: [], day: start.day ?? '', time: start.time ?? (start.day ? '09:00' : ''), note: '' };
}

export const ComposerDialog: React.FC<{ personId: PersonId; start: ComposerStart; onClose: () => void }> = ({ personId, start, onClose }) => {
  const device = useSocialDevice(personId);
  const { tags, media, posts, templates, groups } = useSocialData(personId);
  const accounts = device.accounts;
  const existing = start.post;
  const [draft, setDraft] = useState<Draft>(() => initialDraft(start, device.prefs.defaultAccountIds, accounts.map((a) => a.id)));
  const initial = useRef(JSON.stringify(draft));
  const [tab, setTab] = useState<'all' | string>('all');
  const [busy, setBusy] = useState(false);
  const [saveProblem, setSaveProblem] = useState<string | null>(null);
  const [library, setLibrary] = useState<number | null>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [slotNote, setSlotNote] = useState<string | null>(null);
  const [newTag, setNewTag] = useState('');
  const boxes = useRef<Record<number, HTMLTextAreaElement | null>>({});
  const lastBox = useRef(0);
  const files = useRef<HTMLInputElement>(null);
  const filesFor = useRef(0);
  const documents = useRef<HTMLInputElement>(null);

  const mediaById = useMemo(() => new Map(media.map((m) => [m.id, m])), [media]);
  /** The library's pictures: documents are kept beside them but are never shown among them. */
  const pictures = useMemo(() => media.filter((m) => isPictureType(m.type)), [media]);
  const selected = accounts.filter((a) => draft.accountIds.includes(a.id));
  const moment = draft.day && draft.time ? momentOf(draft.day, draft.time) : undefined;
  const variableContext = useMemo(() => contextFor(device.prefs.variables, moment), [device.prefs.variables, moment]);
  const problems = useMemo(() => problemsWith({ accountIds: draft.accountIds, original: draft.original, versions: draft.versions }, accounts, mediaById, variableContext), [draft, accounts, mediaById, variableContext]);
  const alreadyOut = existing ? existing.accountIds.filter((id) => existing.results[id]?.state === 'done' && draft.accountIds.includes(id)) : [];

  const tabAccount = tab === 'all' ? null : accounts.find((a) => a.id === tab) ?? null;
  const version: PostVersion = tabAccount ? draft.versions[tabAccount.id] ?? draft.original : draft.original;
  const usesOwn = tabAccount ? Boolean(draft.versions[tabAccount.id]) : false;
  /** The accounts this text goes to: with its own version, that account; on the main one, everyone who has none of their own. */
  const speaksFor = tabAccount ? [tabAccount] : selected.filter((a) => !draft.versions[a.id]);

  const setVersion = (next: PostVersion) =>
    setDraft((d) => (tabAccount ? { ...d, versions: { ...d.versions, [tabAccount.id]: next } } : { ...d, original: next }));
  const setPart = (i: number, patch: Partial<PostVersion['parts'][number]>) => setVersion({ parts: version.parts.map((p, j) => (j === i ? { ...p, ...patch } : p)) });

  /** A poll or a document can go on the first message of an account that takes one. */
  const polls = (speaksFor.length ? speaksFor : selected.length ? selected : accounts).some((a) => PROVIDERS[a.provider].polls);
  const documentsOk = (speaksFor.length ? speaksFor : selected.length ? selected : accounts).some((a) => PROVIDERS[a.provider].documents);

  const maxPictures = Math.min(...(speaksFor.length ? speaksFor : selected.length ? selected : accounts).map((a) => limitsOf(a).maxImages), 4);

  const toggleAccount = (id: string) =>
    setDraft((d) => {
      const on = d.accountIds.includes(id);
      if (on && tab === id) setTab('all');
      return { ...d, accountIds: on ? d.accountIds.filter((x) => x !== id) : [...d.accountIds, id] };
    });

  const addPictures = async (partIndex: number, list: FileList | File[] | null) => {
    const chosen = [...(list ?? [])];
    if (!chosen.length) return;
    const room = maxPictures - (version.parts[partIndex]?.mediaIds.length ?? 0);
    const noPictures = (speaksFor.length ? speaksFor : selected).find((a) => PROVIDERS[a.provider].maxImages === 0);
    if (noPictures) return setSaveProblem(`${PROVIDERS[noPictures.provider].noPictures ?? `${PROVIDERS[noPictures.provider].name} takes no pictures`}. Write that account its own version (the tab with its name) to add pictures for the others.`);
    if (room <= 0) return setSaveProblem(`That message already has ${maxPictures} pictures, the most these accounts take.`);
    const ids: string[] = [];
    for (const file of chosen.slice(0, room)) {
      const bad = pictureProblem(file);
      if (bad) {
        setSaveProblem(bad);
        continue;
      }
      const id = newMediaId();
      await saveMedia(personId, { id, name: file.name, type: file.type, size: file.size, createdAt: new Date().toISOString(), ...(await describePicture(file)) }, file);
      ids.push(id);
    }
    if (ids.length) {
      setSaveProblem(null);
      setPart(partIndex, { mediaIds: [...(version.parts[partIndex]?.mediaIds ?? []), ...ids] });
    }
  };

  const addDocument = async (partIndex: number, file: File | undefined) => {
    if (!file) return;
    const bad = documentProblem(file);
    if (bad) return setSaveProblem(bad);
    const id = newMediaId();
    await saveMedia(personId, { id, name: file.name, type: documentTypeOf(file)!, size: file.size, createdAt: new Date().toISOString() }, file);
    setSaveProblem(null);
    setPart(partIndex, { documentId: id });
  };

  const addEmoji = (emoji: string) => {
    const i = lastBox.current;
    const box = boxes.current[i] ?? null;
    const next = insertAtCursor(box, version.parts[i]?.text ?? '', emoji);
    setPart(i, { text: next.value });
    requestAnimationFrame(() => box?.setSelectionRange(next.caret, next.caret));
  };

  /** Puts text where the cursor is in the message being written (or at its end). */
  const insertText = (text: string) => {
    const i = lastBox.current;
    const box = boxes.current[i] ?? null;
    const current = version.parts[i]?.text ?? '';
    const spaced = (before: string) => (before && !/\s$/.test(before) ? ' ' : '') + text;
    const start = box?.selectionStart ?? current.length;
    const end = box?.selectionEnd ?? start;
    const added = spaced(current.slice(0, start));
    setPart(i, { text: current.slice(0, start) + added + current.slice(end) });
    requestAnimationFrame(() => box?.setSelectionRange(start + added.length, start + added.length));
  };

  const applyTemplate = async (template: (typeof templates)[number]) => {
    const written = draft.original.parts.some((p) => p.text.trim() || p.mediaIds.length);
    if (written && !(await confirmAction({ title: 'Start from this template?', description: 'What you have written in the main text is replaced. Each account’s own version stays as it is.', confirmLabel: 'Use template', destructive: false }))) return;
    setDraft((d) => ({ ...d, original: { parts: template.parts.map((p) => ({ text: p.text, mediaIds: [] })) }, tagIds: [...new Set([...d.tagIds, ...template.tagIds.filter((id) => tags.some((t) => t.id === id))])] }));
    setTab('all');
  };

  const nextSlot = () => {
    if (!device.prefs.slots.length) return setSlotNote('There are no posting slots yet. Add them in Calendar → Slots.');
    const found = nextFreeSlot(device.prefs.slots, posts.filter((p) => p.id !== existing?.id), draft.accountIds, Date.now());
    if (!found) return setSlotNote('Every slot in the next months already has a post for these accounts.');
    const parts = partsOfMoment(found);
    setDraft((d) => ({ ...d, day: parts.day, time: parts.time }));
    setSlotNote(null);
  };

  const makeTag = () => {
    const name = newTag.trim().slice(0, 40);
    if (!name) return;
    const same = tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
    const tag = same ?? { id: newTagId(), name, color: nextTagColor(tags) };
    if (!same) void saveTag(personId, tag);
    setDraft((d) => ({ ...d, tagIds: d.tagIds.includes(tag.id) ? d.tagIds : [...d.tagIds, tag.id] }));
    setNewTag('');
  };

  const inThePast = moment !== undefined && Date.parse(moment) <= Date.now();
  const dirty = JSON.stringify(draft) !== initial.current;

  const build = (status: SocialPost['status']): SocialPost => {
    const now = new Date().toISOString();
    const accountIds = draft.accountIds;
    const versions: Record<string, PostVersion> = {};
    for (const id of accountIds) if (draft.versions[id]) versions[id] = tidy(draft.versions[id]!);
    const base = existing ?? { id: newPostId(), createdAt: now, results: {}, status: 'draft' as const };
    return {
      ...base,
      id: base.id,
      status,
      createdAt: base.createdAt,
      updatedAt: now,
      accountIds,
      original: tidy(draft.original),
      versions,
      tagIds: draft.tagIds,
      results: keepDone(base.results ?? {}, accountIds),
      ...(moment ? { scheduledAt: moment } : { scheduledAt: undefined }),
      publishedAt: existing?.publishedAt,
      note: draft.note.trim() || undefined,
      request: undefined,
      lease: undefined,
    };
  };

  const finish = async (how: 'draft' | 'schedule' | 'now') => {
    setBusy(true);
    setSaveProblem(null);
    try {
      if (how === 'now') {
        const ok = await confirmAction({
          title: `Post this now to ${selected.length} account${selected.length === 1 ? '' : 's'}?`,
          description: `It goes out right away, publicly, on ${selected.map((a) => `${PROVIDERS[a.provider].name} (${a.handle})`).join(', ')}.`,
          confirmLabel: 'Post now',
          destructive: false,
        });
        if (!ok) return setBusy(false);
        const saved = build('draft');
        await savePost(personId, { ...saved, scheduledAt: undefined });
        onClose();
        await publishPost(personId, saved.id, { manual: true });
        return;
      }
      const saved = build(how === 'schedule' ? 'scheduled' : 'draft');
      await savePost(personId, saved);
      onClose();
    } catch (error) {
      setSaveProblem(error instanceof Error ? error.message : String(error));
      setBusy(false);
    }
  };

  const close = async () => {
    if (dirty && !(await confirmAction({ title: 'Close without saving?', description: 'What you wrote here is lost.', confirmLabel: 'Close without saving' }))) return;
    onClose();
  };

  const noAccounts = accounts.length === 0;
  const readOnly = existing ? !isEditable(existing) : false;
  const canSend = problems.length === 0 && !busy && !readOnly;

  return (
    <Dialog open onOpenChange={(open) => !open && void close()}>
      <DialogContent className="crm-dialog social-composer" style={{ maxWidth: 'min(820px, calc(100% - 2rem))' }} showCloseButton={false}>
        <div style={{ display: 'contents' }}>
          <DialogHeader>
            <div className="social-composer__title">
              <DialogTitle>{existing ? 'Edit post' : 'New post'}</DialogTitle>
              {!readOnly && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <button type="button" className="btn-modern-ghost">
                        <LayoutTemplate size={13} /> Templates
                      </button>
                    }
                  />
                  <DropdownMenuContent align="end">
                    <DropdownMenuGroup>
                    {templates.length > 0 && <DropdownMenuLabel>Start from</DropdownMenuLabel>}
                    {templates.map((t) => (
                      <DropdownMenuItem key={t.id} onClick={() => void applyTemplate(t)}>
                        {t.name}
                      </DropdownMenuItem>
                    ))}
                    {templates.length > 0 && <DropdownMenuSeparator />}
                    <DropdownMenuItem onClick={() => setSavingTemplate(true)} disabled={!draft.original.parts.some((p) => p.text.trim())}>
                      <Plus size={14} /> Save this as a template…
                    </DropdownMenuItem>
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </DialogHeader>
          <div className="social-composer__body">
            {noAccounts ? (
              <p className="crm-banner" data-tone="info">
                Add an account in Accounts first: that’s where this post goes.
              </p>
            ) : (
              <section aria-label="Accounts">
                <h3 className="social-composer__label">Post to</h3>
                <div className="social-chips">
                  {accounts.map((a) => (
                    <AccountChip key={a.id} account={a} selected={draft.accountIds.includes(a.id)} onClick={() => toggleAccount(a.id)} />
                  ))}
                </div>
              </section>
            )}

            {readOnly && (
              <p className="crm-banner" data-tone="info">
                This post {existing?.status === 'publishing' ? 'is going out right now' : 'has gone out'}, so it can’t be changed. To say it again, duplicate it from Posts.
              </p>
            )}

            {alreadyOut.length > 0 && !readOnly && (
              <p className="crm-banner" data-tone="info">
                Already posted to {alreadyOut.map((id) => accounts.find((a) => a.id === id)?.name ?? 'an account').join(', ')}. Changes here only reach the others; what’s out there stays as it is.
              </p>
            )}

            {selected.length > 1 && (
              <div className="social-tabs" role="tablist" aria-label="Which version">
                <button type="button" role="tab" aria-selected={tab === 'all'} data-active={tab === 'all' ? '' : undefined} onClick={() => setTab('all')}>
                  Everyone
                </button>
                {selected.map((a) => (
                  <button key={a.id} type="button" role="tab" aria-selected={tab === a.id} data-active={tab === a.id ? '' : undefined} onClick={() => setTab(a.id)}>
                    {a.name} · {PROVIDERS[a.provider].name}
                    {draft.versions[a.id] && <span className="social-tabs__dot" title="Says it differently" />}
                  </button>
                ))}
              </div>
            )}

            {tabAccount && (
              <p className="social-note">
                {usesOwn ? (
                  <>
                    This is only what {tabAccount.name} says.{' '}
                    <button type="button" className="social-link" onClick={() => setDraft((d) => ({ ...d, versions: Object.fromEntries(Object.entries(d.versions).filter(([k]) => k !== tabAccount.id)) }))}>
                      Use the main text again
                    </button>
                  </>
                ) : (
                  <>
                    {tabAccount.name} says what everyone says.{' '}
                    <button type="button" className="social-link" onClick={() => setDraft((d) => ({ ...d, versions: { ...d.versions, [tabAccount.id]: JSON.parse(JSON.stringify(d.original)) } }))}>
                      Write something different for {tabAccount.name}
                    </button>
                  </>
                )}
              </p>
            )}

            {version.parts.map((part, i) => {
              const readOnlyHere = tabAccount && !usesOwn;
              return (
                <section key={i} className="social-part" aria-label={version.parts.length > 1 ? `Message ${i + 1}` : 'Message'}>
                  {version.parts.length > 1 && (
                    <div className="social-part__head">
                      <span>Message {i + 1}</span>
                      <button type="button" className="crm-icon-btn" onClick={() => setVersion({ parts: version.parts.filter((_, j) => j !== i) })} aria-label={`Remove message ${i + 1}`}>
                        <X size={13} />
                      </button>
                    </div>
                  )}
                  <textarea
                    ref={(el) => void (boxes.current[i] = el)}
                    className="crm-input crm-textarea social-text"
                    rows={i === 0 ? 5 : 3}
                    value={part.text}
                    onFocus={() => (lastBox.current = i)}
                    onChange={(e) => setPart(i, { text: e.target.value })}
                    placeholder={i === 0 ? 'What do you want to say?' : 'Carry on the thread…'}
                    aria-label={i === 0 ? 'What to say' : `Message ${i + 1}`}
                    disabled={Boolean(readOnlyHere) || readOnly}
                  />
                  {part.mediaIds.length > 0 && (
                    <ul className="social-pictures">
                      {part.mediaIds.map((id) => (
                        <li key={id}>
                          <Thumb personId={personId} id={id} alt={mediaById.get(id)?.alt} />
                          <input
                            className="crm-input"
                            placeholder="Describe it (for screen readers)"
                            aria-label="Describe the picture"
                            defaultValue={mediaById.get(id)?.alt ?? ''}
                            maxLength={1500}
                            onBlur={(e) => {
                              const meta = mediaById.get(id);
                              if (meta && (meta.alt ?? '') !== e.target.value.trim()) void saveMediaMeta(personId, { ...meta, alt: e.target.value.trim() || undefined });
                            }}
                          />
                          <button type="button" className="crm-icon-btn" onClick={() => setPart(i, { mediaIds: part.mediaIds.filter((m) => m !== id) })} aria-label="Take the picture off this message">
                            <X size={13} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {part.poll && (
                    <fieldset className="social-poll" disabled={Boolean(readOnlyHere) || readOnly}>
                      <legend>Poll</legend>
                      <input className="crm-input" value={part.poll.question} maxLength={POLL_QUESTION_MAX * 2} onChange={(e) => setPart(i, { poll: { ...part.poll!, question: e.target.value } })} placeholder="Ask your question" aria-label="Poll question" />
                      <span className="social-poll__count" data-over={[...part.poll.question].length > POLL_QUESTION_MAX ? '' : undefined}>
                        {[...part.poll.question].length}/{POLL_QUESTION_MAX}
                      </span>
                      {part.poll.options.map((option, k) => (
                        <div key={k} className="social-poll__option">
                          <input
                            className="crm-input"
                            value={option}
                            maxLength={POLL_OPTION_MAX * 2}
                            onChange={(e) => setPart(i, { poll: { ...part.poll!, options: part.poll!.options.map((o, j) => (j === k ? e.target.value : o)) } })}
                            placeholder={`Answer ${k + 1}`}
                            aria-label={`Poll answer ${k + 1}`}
                          />
                          <span className="social-poll__count" data-over={[...option].length > POLL_OPTION_MAX ? '' : undefined}>
                            {[...option].length}/{POLL_OPTION_MAX}
                          </span>
                          {part.poll!.options.length > POLL_OPTIONS.min && (
                            <button type="button" className="crm-icon-btn" onClick={() => setPart(i, { poll: { ...part.poll!, options: part.poll!.options.filter((_, j) => j !== k) } })} aria-label={`Take answer ${k + 1} away`}>
                              <X size={13} />
                            </button>
                          )}
                        </div>
                      ))}
                      <div className="social-poll__foot">
                        {part.poll.options.length < POLL_OPTIONS.max && (
                          <button type="button" className="social-link" onClick={() => setPart(i, { poll: { ...part.poll!, options: [...part.poll!.options, ''] } })}>
                            <Plus size={13} /> Add an answer
                          </button>
                        )}
                        <label className="social-poll__days">
                          Open for
                          <select className="crm-input" value={part.poll.days} onChange={(e) => setPart(i, { poll: { ...part.poll!, days: Number(e.target.value) } })}>
                            {POLL_DAYS.map((d) => (
                              <option key={d} value={d}>
                                {d === 1 ? '1 day' : `${d} days`}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button type="button" className="social-link" onClick={() => setPart(i, { poll: undefined })}>
                          Take the poll off
                        </button>
                      </div>
                      <p className="social-note">Written to go with your words above. Polls can’t be changed once they’re up, and people can’t vote twice.</p>
                    </fieldset>
                  )}
                  {part.documentId && (
                    <div className="social-document">
                      <FileText size={22} aria-hidden="true" />
                      <div className="social-document__who">
                        <strong>{mediaById.get(part.documentId)?.name ?? 'A document that is no longer in the library'}</strong>
                        <span>{mediaById.get(part.documentId) ? `${(mediaById.get(part.documentId)!.size / 1024 / 1024).toFixed(1)} MB` : ''}</span>
                        {mediaById.get(part.documentId) && (
                          <input
                            className="crm-input"
                            placeholder="Title people see (the file name if empty)"
                            aria-label="Document title"
                            defaultValue={mediaById.get(part.documentId)?.alt ?? ''}
                            maxLength={200}
                            onBlur={(e) => {
                              const meta = mediaById.get(part.documentId!);
                              if (meta && (meta.alt ?? '') !== e.target.value.trim()) void saveMediaMeta(personId, { ...meta, alt: e.target.value.trim() || undefined });
                            }}
                          />
                        )}
                      </div>
                      <button type="button" className="crm-icon-btn" onClick={() => setPart(i, { documentId: undefined })} disabled={Boolean(readOnlyHere) || readOnly} aria-label="Take the document off this message">
                        <X size={13} />
                      </button>
                    </div>
                  )}
                  <div className="social-part__tools">
                    <EmojiButton onPick={addEmoji} returnFocus={{ current: boxes.current[i] ?? null }} disabled={Boolean(readOnlyHere) || readOnly} />
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <button type="button" className="crm-icon-btn" aria-label="Add a hashtag group" title="Add a hashtag group" disabled={Boolean(readOnlyHere) || readOnly}>
                            <Hash size={15} />
                          </button>
                        }
                      />
                      <DropdownMenuContent align="start">
                        <DropdownMenuGroup>
                        {groups.length === 0 && <DropdownMenuLabel>No hashtag groups yet (Social → Library)</DropdownMenuLabel>}
                        {groups.map((g) => (
                          <DropdownMenuItem key={g.id} onClick={() => insertText(hashtagLine(g.tags))}>
                            <span className="social-menu-item">
                              <strong>{g.name}</strong>
                              <small>{hashtagLine(g.tags).slice(0, 50)}</small>
                            </span>
                          </DropdownMenuItem>
                        ))}
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <button type="button" className="crm-icon-btn" aria-label="Add a variable" title="Add a variable" disabled={Boolean(readOnlyHere) || readOnly}>
                            <Braces size={15} />
                          </button>
                        }
                      />
                      <DropdownMenuContent align="start">
                        <DropdownMenuGroup>
                        <DropdownMenuLabel>Filled in when the post goes out</DropdownMenuLabel>
                        {[...BUILTIN_NAMES, ...device.prefs.variables.map((v) => v.name)].map((name) => (
                          <DropdownMenuItem key={name} onClick={() => insertText('{{' + name + '}}')}>
                            {'{{' + name + '}}'}
                          </DropdownMenuItem>
                        ))}
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    {i === 0 && polls && (
                      <button
                        type="button"
                        className="crm-icon-btn"
                        onClick={() => setPart(i, { poll: part.poll ? undefined : emptyPoll() })}
                        disabled={Boolean(readOnlyHere) || readOnly || part.mediaIds.length > 0 || Boolean(part.documentId)}
                        aria-label="Add a poll"
                        aria-pressed={Boolean(part.poll)}
                        title={part.mediaIds.length || part.documentId ? 'A message has pictures, a poll or a document, not two of them' : 'Add a poll'}
                      >
                        <ChartNoAxesColumn size={15} />
                      </button>
                    )}
                    {i === 0 && documentsOk && (
                      <button
                        type="button"
                        className="crm-icon-btn"
                        onClick={() => documents.current?.click()}
                        disabled={Boolean(readOnlyHere) || readOnly || part.mediaIds.length > 0 || Boolean(part.poll) || Boolean(part.documentId)}
                        aria-label="Add a document"
                        title={part.mediaIds.length || part.poll ? 'A message has pictures, a poll or a document, not two of them' : 'Add a document (PDF, Word or PowerPoint)'}
                      >
                        <FileText size={15} />
                      </button>
                    )}
                    <button type="button" className="crm-icon-btn" onClick={() => ((filesFor.current = i), files.current?.click())} disabled={Boolean(readOnlyHere) || readOnly || part.mediaIds.length >= maxPictures || Boolean(part.poll) || Boolean(part.documentId)} aria-label="Add pictures" title={maxPictures === 0 ? 'One of these accounts takes no pictures: write each account its own version' : 'Add pictures'}>
                      <ImagePlus size={15} />
                    </button>
                    <button type="button" className="crm-icon-btn" onClick={() => setLibrary(library === i ? null : i)} disabled={Boolean(readOnlyHere) || readOnly || pictures.length === 0 || Boolean(part.poll) || Boolean(part.documentId)} aria-label="Pictures you’ve already added" title="Pictures you’ve already added" aria-pressed={library === i}>
                      <Images size={15} />
                    </button>
                    <span className="social-counts" aria-live="polite">
                      {speaksFor.map((a) => {
                        const used = lengthOn(a.provider, resolveText(part.text, a, variableContext));
                        const max = limitsOf(a).maxChars;
                        return (
                          <span key={a.id} data-over={used > max ? '' : undefined} title={`${PROVIDERS[a.provider].name} allows ${max} characters`}>
                            {PROVIDERS[a.provider].name} {used}/{max}
                          </span>
                        );
                      })}
                    </span>
                  </div>
                  {library === i && (
                    <ul className="social-library" aria-label="Your pictures">
                      {pictures.map((m) => (
                        <li key={m.id}>
                          <button
                            type="button"
                            onClick={() => {
                              if (!part.mediaIds.includes(m.id) && part.mediaIds.length < maxPictures) setPart(i, { mediaIds: [...part.mediaIds, m.id] });
                              setLibrary(null);
                            }}
                            title={m.name}
                          >
                            <Thumb personId={personId} id={m.id} alt={m.alt ?? m.name} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
            <input
              ref={files}
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp"
              multiple
              hidden
              onChange={(e) => {
                void addPictures(filesFor.current, e.target.files);
                e.target.value = '';
              }}
            />

            <input
              ref={documents}
              type="file"
              accept={DOCUMENT_ACCEPT}
              hidden
              onChange={(e) => {
                void addDocument(0, e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            {(!tabAccount || usesOwn) && !readOnly && (
              <button type="button" className="social-link social-addpart" onClick={() => setVersion({ parts: [...version.parts, { text: '', mediaIds: [] }] })}>
                <Plus size={13} /> Add a message to the thread
              </button>
            )}

            <section aria-label="Tags">
              <h3 className="social-composer__label">Tags</h3>
              <div className="social-chips">
                {tags.map((t) => (
                  <button key={t.id} type="button" className="social-chip social-chip--tag" aria-pressed={draft.tagIds.includes(t.id)} data-selected={draft.tagIds.includes(t.id) ? '' : undefined} onClick={() => setDraft((d) => ({ ...d, tagIds: d.tagIds.includes(t.id) ? d.tagIds.filter((x) => x !== t.id) : [...d.tagIds, t.id] }))}>
                    <TagDot color={t.color} /> {t.name}
                  </button>
                ))}
                <span className="social-newtag">
                  <input
                    className="crm-input"
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        makeTag();
                      }
                    }}
                    placeholder="New tag"
                    aria-label="New tag"
                    maxLength={40}
                  />
                </span>
              </div>
            </section>

            <details className="social-preview-box">
              <summary>Preview</summary>
              <div className="social-previews">
                {selected.length === 0 && <p className="social-note">Pick an account to see how the post will look.</p>}
                {selected.slice(0, 4).map((a) => (
                  <PostPreview key={a.id} personId={personId} account={a} version={resolveVersionFor({ original: draft.original, versions: draft.versions }, a.id)} context={variableContext} />
                ))}
              </div>
            </details>

            <section aria-label="When" className="social-when">
              <h3 className="social-composer__label">When</h3>
              <div className="social-when__row">
                <input type="date" className="crm-input" value={draft.day} onChange={(e) => setDraft((d) => ({ ...d, day: e.target.value, time: d.time || '09:00' }))} aria-label="Day" disabled={readOnly} />
                <input type="time" className="crm-input" value={draft.time} onChange={(e) => setDraft((d) => ({ ...d, time: e.target.value }))} aria-label="Time" disabled={readOnly} />
                <button type="button" className="btn-modern-ghost" onClick={nextSlot} disabled={readOnly || draft.accountIds.length === 0} title="Puts it in the next posting slot nobody has used">
                  <CalendarClock size={13} /> Next free slot
                </button>
                {(draft.day || draft.time) && (
                  <button type="button" className="social-link" onClick={() => setDraft((d) => ({ ...d, day: '', time: '' }))}>
                    Clear
                  </button>
                )}
              </div>
              {slotNote && <p className="social-note" role="status">{slotNote}</p>}
              <p className="social-note">
                {moment ? (inThePast ? 'That time has passed: pick a later one, or use Post now.' : `Goes out ${whenText(moment, true)}${zone() ? ` (${zone()})` : ''}, while LiferOS is open on this computer.`) : 'No time yet: save it as a draft, or pick a day and time to schedule it.'}
              </p>
            </section>

            {problems.length > 0 && (
              <ul className="social-problems" role="alert">
                {problems.map((p, i) => (
                  <li key={i}>{p.message}</li>
                ))}
              </ul>
            )}
            {saveProblem && (
              <p className="crm-banner" data-tone="error" role="alert">
                {saveProblem}
              </p>
            )}
            {posts.length === 0 && !existing && accounts.length > 0 && <p className="social-note">Nothing is posted until you press Schedule or Post now.</p>}
          </div>
          <DialogFooter>
            <button type="button" className="btn-modern-secondary" onClick={() => void close()}>
              Cancel
            </button>
            <button type="button" className="btn-modern-secondary" disabled={busy || readOnly || noAccounts} onClick={() => void finish('draft')}>
              Save draft
            </button>
            <button type="button" className="btn-modern-secondary" disabled={!canSend || selected.length === 0} onClick={() => void finish('now')}>
              <Send size={13} /> Post now
            </button>
            <button type="button" className="btn-modern-primary" disabled={!canSend || selected.length === 0 || !moment || inThePast} onClick={() => void finish('schedule')}>
              Schedule
            </button>
          </DialogFooter>
        </div>
      </DialogContent>
      {savingTemplate && <TemplateDialog personId={personId} start={draft.original.parts} startTags={draft.tagIds} onClose={() => setSavingTemplate(false)} />}
    </Dialog>
  );
};
