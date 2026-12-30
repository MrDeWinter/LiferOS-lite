import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Check, Copy, ExternalLink, Globe2, Laptop, Lock, MoreHorizontal, Plus, Smartphone, Tablet, Trash2, Undo2, Unlock, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { SegmentedControl } from '../ui/SegmentedControl';
import { CrmDialog, DialogButtons, FormField, TextInput } from '../crm/forms';
import { confirmAction } from '../../lib/confirm';
import { usePeople } from '../../lib/people';
import { mapId } from '../../lib/worlds/maps';
import { openSite, openView } from '../../lib/worlds/nav';
import * as S from '../../lib/worlds/sites';
import { previewSnapshot, publishSite, removeSiteOnline, rollBackSite, servePreview, setSitePassword, siteLink, siteStatus, unpublishSite, type SiteStatus } from '../../lib/worlds/sitePublish';
import { changeSite, deleteWorldItem, saveSite, siteById, useWorlds, worldsClient } from '../../lib/worlds/store';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { typeOf } from '../../lib/worlds/model';
import { CardFace, TypeGlyph } from './WorldIcon';

/**
 * Publishing: the world's sites (each its own address, look, contents and, for a group, a password), set
 * up here with a live preview, and published as a snapshot readers open at <website>/w/<address>. Only the world's
 * owner and the people they let share it publish; a site's settings sync with the world like everything else.
 */

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

function useStatus(siteId: string | null): { status: SiteStatus | null | undefined; problem: string; reload: () => void } {
  const online = useWorlds((s) => s.online && !s.onlineMissing);
  const [status, setStatus] = useState<SiteStatus | null | undefined>(undefined);
  const [problem, setProblem] = useState('');
  const [n, setN] = useState(0);
  useEffect(() => {
    const c = worldsClient();
    if (!siteId || !online || !c) {
      setStatus(null);
      return;
    }
    let live = true;
    siteStatus(c, siteId).then(
      (s) => live && (setStatus(s), setProblem('')),
      (e) => live && (setStatus(null), setProblem(errorText(e))),
    );
    return () => {
      live = false;
    };
  }, [siteId, online, n]);
  return { status, problem, reload: useCallback(() => setN((x) => x + 1), []) };
}

/** Whether anything the site carries changed after it was published. */
function changedSince(ow: OpenWorld, site: S.WorldSite, publishedAt: string | null | undefined): boolean {
  if (!publishedAt) return false;
  const after = (iso: string) => iso > publishedAt;
  if (after(site.updatedAt) || after(ow.world.updatedAt)) return true;
  return ow.all.some((c) => after(c.updatedAt)) || ow.maps.some((m) => site.maps.includes(m.id) && after(m.updatedAt)) || ow.timelines.some((t) => site.timelines.includes(t.id) && after(t.updatedAt)) || ow.trees.some((t) => site.trees.includes(t.id) && after(t.updatedAt)) || [...ow.chaptersById.values()].some((c) => site.stories.some((s) => s.storyId === c.storyId) && after(c.updatedAt));
}

const OnlineNote: React.FC = () => {
  const online = useWorlds((s) => s.online);
  const missing = useWorlds((s) => s.onlineMissing);
  if (online && !missing) return null;
  return (
    <div className="world-banner" role="note">
      <AlertCircle size={14} aria-hidden="true" />
      <span>{missing ? 'Publishing needs the latest online setup (Settings → Online setup → Copy the setup). Until then you can set sites up and preview them here.' : 'Publishing needs LiferOS online (Settings → Online setup): sites live on your website. You can set them up and preview them here.'}</span>
    </div>
  );
};

// ---- The world's sites --------------------------------------------------------------------------------------------------

export const SitesView: React.FC<{ ow: OpenWorld }> = ({ ow }) => {
  const [making, setMaking] = useState(false);
  if (!ow.canShare) {
    return (
      <div className="world-pad">
        <p className="t-callout muted">Only {ow.world.name}’s owner, and the people they let share it, publish it.</p>
      </div>
    );
  }
  return (
    <div className="world-pad">
      <OnlineNote />
      {!ow.sites.length ? (
        <section className="world-firststeps">
          <h2 className="world-section__title">Publish</h2>
          <div className="world-emptymap surface-card">
            <Globe2 size={22} aria-hidden="true" />
            <strong>Publish {ow.world.name}</strong>
            <span className="t-subheadline">A read-only site of the world for people outside LiferOS: its cards as pages, its maps to click through, its timelines, families and the chapters you choose. It’s a copy made when you publish; nothing you write after reaches readers until you publish again. Spoilers you mark stay blurred or hidden, and anything can be left out.</span>
            <button type="button" className="btn-modern-primary" onClick={() => setMaking(true)}>
              <Plus size={14} /> Set up a site
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="world-history__head">
            <span className="t-subheadline">Each site has its own address, look and contents: one for everyone with the link, and one for a group with its own password, for instance.</span>
            <button type="button" className="btn-modern-secondary" onClick={() => setMaking(true)}>
              <Plus size={14} /> Another site
            </button>
          </div>
          <div className="world-sites">
            {ow.sites.map((s) => (
              <SiteRow key={s.id} ow={ow} site={s} />
            ))}
          </div>
        </>
      )}
      <NewSiteDialog open={making} onOpenChange={setMaking} ow={ow} />
    </div>
  );
};

const SiteRow: React.FC<{ ow: OpenWorld; site: S.WorldSite }> = ({ ow, site }) => {
  const { status } = useStatus(site.id);
  const link = siteLink(site.address);
  const published = !!status?.publishedAt;
  const changed = changedSince(ow, site, status?.publishedAt);
  return (
    <button type="button" className="world-mapcard surface-card world-siterow" onClick={() => openSite(site.id)} style={{ ['--site-hue' as string]: String(site.hue) }}>
      <span className="world-siterow__swatch" aria-hidden="true">
        <Globe2 size={18} />
      </span>
      <span className="world-mapcard__text">
        <strong>
          {site.name} {status?.hasPassword && <Lock size={12} aria-label="With a password" />}
        </strong>
        <span className="t-footnote">{link ?? `/w/${site.address}`}</span>
        <span className="t-footnote">
          {status === undefined ? 'Looking…' : published ? `Published ${when(status!.publishedAt)}${changed ? ' · changed since' : ''}` : 'Not published yet'} · {S.LAYOUT_NAMES[site.layout].name}
        </span>
      </span>
    </button>
  );
};

const NewSiteDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld }> = ({ open, onOpenChange, ow }) => {
  const { me } = usePeople();
  const [forGroup, setForGroup] = useState('');
  const [kind, setKind] = useState<'everyone' | 'group'>('everyone');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (open) {
      setKind(ow.sites.length ? 'group' : 'everyone');
      setForGroup('');
      setProblem('');
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="A site of this world"
      width={500}
      onSubmit={async () => {
        try {
          const base = S.newSite({ id: mapId('site'), world: ow.world, maps: ow.maps.map((m) => m.id), timelines: ow.timelines.map((t) => t.id), trees: ow.trees.map((t) => t.id), by: me.id, at: new Date().toISOString(), forGroup: kind === 'group' ? forGroup.trim() || 'a group' : undefined });
          // An address nobody else in this world uses.
          let address = base.address;
          for (let i = 2; ow.sites.some((s) => s.address === address); i += 1) address = `${base.address}-${i}`;
          const site = await saveSite({ ...base, address });
          onOpenChange(false);
          openSite(site.id);
        } catch (e) {
          setProblem(errorText(e));
        }
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Set it up" />}
    >
      <FormField label="Who it’s for" wide>
        <SegmentedControl ariaLabel="Who it’s for" size="small" value={kind} onChange={setKind} options={[{ value: 'everyone', label: 'Anyone with the link' }, { value: 'group', label: 'A group, with a password' }]} />
      </FormField>
      {kind === 'group' && (
        <FormField label="The group" wide hint="Its name goes in the site’s title; you set its password before publishing.">
          <TextInput autoFocus value={forGroup} maxLength={60} placeholder="my players, my beta readers" onChange={(e) => setForGroup(e.target.value)} />
        </FormField>
      )}
      <p className="t-footnote" style={{ margin: 0 }}>
        It starts with every card, map, timeline and family; stories you add yourself. Nothing goes out until you publish.
      </p>
      {problem && <p className="world-problem">{problem}</p>}
    </CrmDialog>
  );
};

// ---- One site -----------------------------------------------------------------------------------------------------------

type Device = 'phone' | 'tablet' | 'computer';
const DEVICE_WIDTH: Record<Device, number | null> = { phone: 390, tablet: 820, computer: null };

export const SiteEditor: React.FC<{ ow: OpenWorld; site: S.WorldSite }> = ({ ow, site }) => {
  const { status, problem: statusProblem, reload } = useStatus(site.id);
  const [draft, setDraft] = useState(site);
  const [problem, setProblem] = useState('');
  const [device, setDevice] = useState<Device>('computer');
  const [publishing, setPublishing] = useState(false);
  const [password, setPassword] = useState<{ open: boolean }>({ open: false });
  const online = useWorlds((s) => s.online && !s.onlineMissing);
  const saveTimer = useRef<number | undefined>(undefined);
  const key = useMemo(() => `${site.id}.${Math.random().toString(36).slice(2, 10)}`, [site.id]);
  const snap = useRef<S.SiteSnapshot | null>(null);
  const preview = useRef<{ send: () => void; stop: () => void } | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);

  // Another window's change, when this one isn't waiting to save its own.
  useEffect(() => {
    if (!saveTimer.current) setDraft(site);
  }, [site]);

  const pending = useRef<Partial<S.WorldSite>>({});
  const change = (patch: Partial<S.WorldSite>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = undefined;
      changeSite(site.id, (s) => ({ ...s, ...patch, ...pending.current })).catch((e) => setProblem(errorText(e)));
      pending.current = {};
    }, 500);
    pending.current = { ...pending.current, ...patch };
  };
  useEffect(
    () => () => {
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        void changeSite(site.id, (s) => ({ ...s, ...pending.current })).catch(() => {});
      }
    },
    [site.id],
  );

  // The preview: rebuilt a moment after each change, and handed to the frame (and any preview tab).
  useEffect(() => {
    preview.current = servePreview(key, () => snap.current);
    return () => preview.current?.stop();
  }, [key]);
  useEffect(() => {
    const t = window.setTimeout(async () => {
      const r = await previewSnapshot(draft).catch(() => null);
      if (!r) return;
      snap.current = r.snapshot;
      preview.current?.send();
    }, 250);
    return () => window.clearTimeout(t);
  }, [draft, ow]);

  const address = S.cleanAddress(draft.address);
  const link = siteLink(address);
  const published = !!status?.publishedAt;
  const changed = changedSince(ow, draft, status?.publishedAt);
  const tops = ow.world.types.filter((t) => !t.parentId);
  const included = S.siteCards(draft, ow.world, ow.cards);
  const secret = ow.cards.filter((c) => c.secret).length;

  const run = async (what: () => Promise<unknown>) => {
    setProblem('');
    try {
      await what();
      reload();
    } catch (e) {
      setProblem(errorText(e));
    }
  };

  return (
    <div className="world-site">
      <div className="world-site__bar">
        <button type="button" className="btn-modern-ghost" onClick={() => openView('sites')}>
          <ArrowLeft size={14} /> Sites
        </button>
        <strong className="world-site__title">{draft.name}</strong>
        <span className="t-footnote world-site__state">
          {status === undefined ? '' : published ? `Published ${when(status!.publishedAt)}${changed ? ' · there are changes to publish' : ''}` : 'Not published yet'}
          {status?.hasPassword && (
            <>
              {' · '}
              <Lock size={11} /> password
            </>
          )}
        </span>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn-modern-secondary" onClick={() => window.open(`/world.html?preview=${encodeURIComponent(key)}`, '_blank', 'noopener')}>
          <ExternalLink size={13} /> Preview in a tab
        </button>
        <button type="button" className="btn-modern-primary" onClick={() => setPublishing(true)}>
          <Globe2 size={14} /> {published ? 'Publish the changes' : 'Publish'}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger render={<button type="button" className="icon-btn" aria-label="More for this site" />}>
            <MoreHorizontal size={14} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuLabel>{draft.name}</DropdownMenuLabel>
              {link && published && (
                <DropdownMenuItem onClick={() => void navigator.clipboard?.writeText(link)}>
                  <Copy size={13} /> Copy the link
                </DropdownMenuItem>
              )}
              {online && status?.previousAt && (
                <DropdownMenuItem
                  onClick={async () => {
                    if (!(await confirmAction({ title: 'Go back to the version before?', description: `Readers get the site as it was published ${when(status.previousAt)}. The version up now is kept, so going back again brings it back.`, confirmLabel: 'Go back' }))) return;
                    const c = worldsClient();
                    if (c) await run(() => rollBackSite(c, site.id));
                  }}
                >
                  <Undo2 size={13} /> Go back to the version before
                </DropdownMenuItem>
              )}
              {online && published && (
                <DropdownMenuItem
                  onClick={async () => {
                    if (!(await confirmAction({ title: `Take ${draft.name} down?`, description: 'Readers find nothing at its address until you publish again. Its address stays yours.', confirmLabel: 'Take it down' }))) return;
                    const c = worldsClient();
                    if (c) await run(() => unpublishSite(c, site.id));
                  }}
                >
                  <X size={13} /> Take it down
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={async () => {
                if (!(await confirmAction({ title: `Delete the site ${draft.name}?`, description: published ? 'It comes off the web, its address is freed, and its settings go. The world stays as it is.' : 'Its settings go. The world stays as it is.', confirmLabel: 'Delete site' }))) return;
                const c = worldsClient();
                try {
                  if (c && status) await removeSiteOnline(c, site.id);
                  await deleteWorldItem(site.id);
                  openView('sites');
                } catch (e) {
                  setProblem(errorText(e));
                }
              }}
            >
              <Trash2 size={13} /> Delete site…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {(problem || statusProblem) && (
        <div className="world-banner" role="alert">
          <AlertCircle size={14} aria-hidden="true" />
          <span>{problem || statusProblem}</span>
        </div>
      )}
      <OnlineNote />

      <div className="world-site__body">
        <div className="world-site__settings">
          <section className="world-site__group">
            <h3 className="world-section__title">Name and address</h3>
            <label className="world-site__field">
              <span>Name</span>
              <input className="crm-input" aria-label="The site’s name" value={draft.name} maxLength={S.SITE_LIMITS.name} onChange={(e) => change({ name: e.target.value })} onBlur={() => !draft.name.trim() && change({ name: site.name })} />
            </label>
            <label className="world-site__field">
              <span>Address</span>
              <span className="world-site__address">
                <span className="t-footnote">/w/</span>
                <input className="crm-input" aria-label="The site’s address" value={draft.address} maxLength={60} onChange={(e) => change({ address: e.target.value.toLowerCase() })} onBlur={() => change({ address: address || site.address })} />
              </span>
            </label>
            <p className="t-footnote world-site__hint">{!S.addressOk(address) ? 'An address is 3 to 48 letters, digits and dashes.' : S.RESERVED_ADDRESSES.has(address) ? 'That address is LiferOS’s own: pick another.' : link ? `Readers open ${link}` : `Readers open /w/${address} on your website. (This computer doesn’t know the website’s address: VITE_LIFEROS_WEBSITE.)`}</p>
          </section>

          <section className="world-site__group">
            <h3 className="world-section__title">Who can read it</h3>
            <p className="t-callout" style={{ margin: 0 }}>
              {status?.hasPassword ? (
                <>
                  <Lock size={13} /> Only people with its password, and {ow.world.name}’s own members.
                </>
              ) : (
                <>
                  <Unlock size={13} /> Anyone with the link. It isn’t listed anywhere or found by search engines.
                </>
              )}
            </p>
            <button type="button" className="btn-modern-secondary" disabled={!online} title={online ? undefined : 'Needs LiferOS online'} onClick={() => setPassword({ open: true })}>
              <Lock size={13} /> {status?.hasPassword ? 'Change or remove the password…' : 'Give it a password…'}
            </button>
          </section>

          <section className="world-site__group">
            <h3 className="world-section__title">Look</h3>
            <div className="world-site__layouts">
              {S.SITE_LAYOUTS.map((l) => (
                <button key={l} type="button" className="world-tree__preset" aria-pressed={draft.layout === l} onClick={() => change({ layout: l })}>
                  <strong>{S.LAYOUT_NAMES[l].name}</strong>
                  <span className="t-footnote">{S.LAYOUT_NAMES[l].says}</span>
                </button>
              ))}
            </div>
            <label className="world-site__field">
              <span>Colour</span>
              <input type="range" min={0} max={359} value={draft.hue} aria-label="The site’s colour" style={{ accentColor: `hsl(${draft.hue} 62% 45%)` }} onChange={(e) => change({ hue: Number(e.target.value) })} />
            </label>
            <div className="world-site__field">
              <span>Type</span>
              <SegmentedControl ariaLabel="Type" size="small" value={draft.font} onChange={(font) => change({ font })} options={[{ value: 'serif', label: 'Serif' }, { value: 'sans', label: 'Sans' }, { value: 'mono', label: 'Mono' }]} />
            </div>
            <div className="world-site__field">
              <span>Light</span>
              <SegmentedControl ariaLabel="Light or dark" size="small" value={draft.scheme} onChange={(scheme) => change({ scheme })} options={[{ value: 'auto', label: 'As the reader’s' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
            </div>
          </section>

          <section className="world-site__group">
            <h3 className="world-section__title">Front page</h3>
            <label className="world-site__field world-site__field--wide">
              <span>A line under the title</span>
              <input className="crm-input" value={draft.tagline} maxLength={S.SITE_LIMITS.tagline} onChange={(e) => change({ tagline: e.target.value })} />
            </label>
            <label className="world-site__field world-site__field--wide">
              <span>Welcome</span>
              <textarea className="crm-input world-site__intro" value={draft.intro} maxLength={S.SITE_LIMITS.intro} placeholder="A few words for readers before they start: where to begin, what kind of world it is." onChange={(e) => change({ intro: e.target.value })} />
            </label>
            {draft.layout === 'atlas' && ow.maps.length > 0 && (
              <label className="world-site__field">
                <span>Opens on</span>
                <select className="world-plain-select" value={draft.atlasMapId ?? ''} onChange={(e) => change({ atlasMapId: e.target.value || undefined })}>
                  <option value="">Its first map</option>
                  {ow.maps
                    .filter((m) => draft.maps.includes(m.id))
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <div className="world-site__field world-site__field--wide">
              <span>Start here (featured)</span>
              <CardList ow={ow} ids={draft.featured.filter((id) => included.some((c) => c.id === id))} from={included} empty="None: readers see every card by type." onChange={(featured) => change({ featured })} />
            </div>
          </section>

          <section className="world-site__group">
            <h3 className="world-section__title">What’s in it</h3>
            <div className="world-site__checks">
              {tops.map((t) => {
                const n = ow.cards.filter((c) => !c.secret && (c.typeId === t.id || ow.world.types.find((x) => x.id === c.typeId)?.parentId === t.id)).length;
                const on = !draft.types || draft.types.includes(t.id);
                return (
                  <label key={t.id} className="world-site__check">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => {
                        const all = tops.map((x) => x.id);
                        const now = draft.types ?? all;
                        const next = on ? now.filter((x) => x !== t.id) : [...now, t.id];
                        change({ types: next.length === all.length ? null : next });
                      }}
                    />
                    <TypeGlyph icon={t.icon} /> {t.plural} <span className="t-footnote">{n}</span>
                  </label>
                );
              })}
            </div>
            <div className="world-site__field world-site__field--wide">
              <span>Cards left out of this site</span>
              <CardList ow={ow} ids={draft.leaveOut} from={ow.cards.filter((c) => !c.secret)} empty="None." onChange={(leaveOut) => change({ leaveOut })} />
            </div>
            {secret > 0 && <p className="t-footnote world-site__hint">{secret === 1 ? '1 card is' : `${secret} cards are`} kept out of every site (on the card itself).</p>}
            {ow.maps.length > 0 && <ItemChecks label="Maps" items={ow.maps} on={draft.maps} onChange={(maps) => change({ maps })} />}
            {ow.journeys.length > 0 && (
              <label className="world-site__check world-site__field--wide" title="Journeys of cards in the site, or of no card, as the maps show them (a journey you hid on the map stays off)">
                <input type="checkbox" checked={!draft.noJourneys} onChange={() => change({ noJourneys: draft.noJourneys ? undefined : true })} /> Journeys on its maps
              </label>
            )}
            {ow.timelines.length > 0 && <ItemChecks label="Timelines" items={ow.timelines} on={draft.timelines} onChange={(timelines) => change({ timelines })} />}
            {ow.trees.length > 0 && <ItemChecks label="Families and groups" items={ow.trees} on={draft.trees} onChange={(trees) => change({ trees })} />}
            {ow.stories.length > 0 && (
              <div className="world-site__field world-site__field--wide">
                <span>Stories</span>
                <div className="world-site__stories">
                  {ow.stories.map((st) => {
                    const choice = draft.stories.find((x) => x.storyId === st.id);
                    const chapters = ow.chaptersOf(st.id);
                    return (
                      <div key={st.id} className="world-site__story">
                        <label className="world-site__check">
                          <input type="checkbox" checked={!!choice} onChange={() => change({ stories: choice ? draft.stories.filter((x) => x.storyId !== st.id) : [...draft.stories, { storyId: st.id, chapters: 'all' }] })} />
                          <strong>{st.name}</strong> <span className="t-footnote">{chapters.length} chapters</span>
                        </label>
                        {choice && (
                          <div className="world-site__chapters">
                            <label className="world-site__check">
                              <input type="checkbox" checked={choice.chapters === 'all'} onChange={() => change({ stories: draft.stories.map((x) => (x.storyId === st.id ? { ...x, chapters: x.chapters === 'all' ? chapters.map((c) => c.id) : 'all' } : x)) })} />
                              Every chapter, as the story grows
                            </label>
                            {choice.chapters !== 'all' &&
                              chapters.map((c) => {
                                const list = choice.chapters as string[];
                                return (
                                  <label key={c.id} className="world-site__check world-site__check--in">
                                    <input type="checkbox" checked={list.includes(c.id)} onChange={() => change({ stories: draft.stories.map((x) => (x.storyId === st.id ? { ...x, chapters: list.includes(c.id) ? list.filter((y) => y !== c.id) : [...list, c.id] } : x)) })} />
                                    {c.label || ''} {c.title}
                                  </label>
                                );
                              })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="world-site__field">
                  <span>Opens as</span>
                  <SegmentedControl ariaLabel="How a chapter opens" size="small" value={draft.reading} onChange={(reading) => change({ reading })} options={[{ value: 'read', label: 'Read' }, { value: 'play', label: 'Play, a passage at a time' }]} />
                </div>
              </div>
            )}
          </section>
        </div>

        <div className="world-site__preview">
          <div className="world-site__devices">
            <SegmentedControl
              ariaLabel="Preview on"
              size="small"
              value={device}
              onChange={setDevice}
              options={[
                { value: 'phone', label: 'Phone', icon: <Smartphone size={13} /> },
                { value: 'tablet', label: 'Tablet', icon: <Tablet size={13} /> },
                { value: 'computer', label: 'Computer', icon: <Laptop size={13} /> },
              ]}
            />
            <span className="t-footnote">{included.length} cards · as readers will see it</span>
          </div>
          <div className="world-site__screen" data-device={device}>
            <iframe ref={frame} title={`${draft.name}, previewed`} src={`/world.html?preview=${encodeURIComponent(key)}`} style={DEVICE_WIDTH[device] ? { width: DEVICE_WIDTH[device]! } : undefined} sandbox="allow-scripts allow-same-origin allow-popups" />
          </div>
        </div>
      </div>

      <PublishDialog open={publishing} onOpenChange={setPublishing} ow={ow} site={draft} status={status} onDone={reload} />
      <PasswordDialog open={password.open} onOpenChange={(o) => setPassword({ open: o })} site={draft} status={status} onDone={reload} />
    </div>
  );
};

const ItemChecks: React.FC<{ label: string; items: { id: string; name: string }[]; on: string[]; onChange: (ids: string[]) => void }> = ({ label, items, on, onChange }) => (
  <div className="world-site__field world-site__field--wide">
    <span>{label}</span>
    <div className="world-site__checks">
      {items.map((m) => (
        <label key={m.id} className="world-site__check">
          <input type="checkbox" checked={on.includes(m.id)} onChange={() => onChange(on.includes(m.id) ? on.filter((x) => x !== m.id) : [...on, m.id])} /> {m.name}
        </label>
      ))}
    </div>
  </div>
);

/** A few cards picked from a list: chips with a remove button, and a search to add one. */
const CardList: React.FC<{ ow: OpenWorld; ids: string[]; from: OpenWorld['cards']; empty: string; onChange: (ids: string[]) => void }> = ({ ow, ids, from, empty, onChange }) => {
  const [q, setQ] = useState('');
  const found = q.trim() ? from.filter((c) => !ids.includes(c.id) && c.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 6) : [];
  return (
    <div className="world-site__cards">
      <div className="world-chiprow">
        {ids.map((id) => {
          const c = ow.byId.get(id);
          if (!c) return null;
          return (
            <span key={id} className="crm-chip">
              <CardFace card={c} type={typeOf(ow.world, c.typeId)} size={16} /> {c.name}
              <button type="button" aria-label={`Take ${c.name} off`} onClick={() => onChange(ids.filter((x) => x !== id))}>
                <X size={11} />
              </button>
            </span>
          );
        })}
        {!ids.length && <span className="t-footnote">{empty}</span>}
      </div>
      <div className="world-site__add">
        <input className="crm-input" placeholder="Add a card…" aria-label="Add a card" value={q} onChange={(e) => setQ(e.target.value)} />
        {found.length > 0 && (
          <div className="menu-surface world-site__found">
            {found.map((c) => (
              <button
                key={c.id}
                type="button"
                className="menu-item"
                onClick={() => {
                  onChange([...ids, c.id]);
                  setQ('');
                }}
              >
                <CardFace card={c} type={typeOf(ow.world, c.typeId)} size={18} /> {c.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// ---- Publishing and passwords -------------------------------------------------------------------------------------------

const PublishDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld; site: S.WorldSite; status: SiteStatus | null | undefined; onDone: () => void }> = ({ open, onOpenChange, ow, site, status, onDone }) => {
  const online = useWorlds((s) => s.online && !s.onlineMissing);
  const [report, setReport] = useState<S.SnapshotResult['report'] | null>(null);
  const [stage, setStage] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!open) return;
    setStage('');
    setDone(null);
    setProblem('');
    void previewSnapshot(site).then((r) => setReport(r?.report ?? null));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const address = S.cleanAddress(site.address);
  const link = siteLink(address);
  const ok = online && S.addressOk(address) && !S.RESERVED_ADDRESSES.has(address);
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !stage && onOpenChange(o)}
      title={done ? `${site.name} is published` : status?.publishedAt ? `Publish the changes to ${site.name}?` : `Publish ${site.name}?`}
      width={520}
      onSubmit={async () => {
        if (done) return onOpenChange(false);
        const c = worldsClient();
        if (!c || !ok) return;
        setProblem('');
        try {
          await publishSite(c, { ...site, address }, { onStage: setStage });
          setStage('');
          setDone(link ?? `/w/${address}`);
          onDone();
        } catch (e) {
          setStage('');
          setProblem(errorText(e));
        }
      }}
      footer={done ? <DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Done" /> : <DialogButtons onCancel={() => onOpenChange(false)} submitLabel={stage || (status?.publishedAt ? 'Publish the changes' : 'Publish')} disabled={!ok || !!stage} />}
    >
      {done ? (
        <div className="world-site__done">
          <Check size={20} aria-hidden="true" />
          <p className="t-callout" style={{ margin: 0 }}>
            Readers open it at <strong>{done}</strong>
            {status?.hasPassword ? ', with its password.' : '.'}
          </p>
          {link && (
            <div className="world-map__row">
              <button type="button" className="btn-modern-secondary" onClick={() => void navigator.clipboard?.writeText(link)}>
                <Copy size={13} /> Copy the link
              </button>
              <a className="btn-modern-ghost" href={link} target="_blank" rel="noreferrer">
                <ExternalLink size={13} /> Open it
              </a>
            </div>
          )}
        </div>
      ) : (
        <>
          <p className="t-callout" style={{ margin: 0 }}>
            {status?.hasPassword ? 'People with its password read this copy of the world.' : 'Anyone with the link reads this copy of the world.'} What you change afterwards reaches them when you publish again.
          </p>
          {report && (
            <ul className="world-site__report">
              <li>
                {report.cards} {report.cards === 1 ? 'card' : 'cards'}
                {report.leftOut ? `, ${report.leftOut} left out` : ''}
                {report.secret ? `, ${report.secret} kept out of every site` : ''}
              </li>
              {report.maps + report.timelines + report.trees > 0 && (
                <li>
                  {report.maps} {report.maps === 1 ? 'map' : 'maps'}, {report.timelines} {report.timelines === 1 ? 'timeline' : 'timelines'}, {report.trees} {report.trees === 1 ? 'family or group' : 'families and groups'}
                </li>
              )}
              {report.chapters > 0 && (
                <li>
                  {report.chapters} {report.chapters === 1 ? 'chapter' : 'chapters'}, {report.words.toLocaleString()} words (the readers’ drafts)
                </li>
              )}
              {report.spoilersBlurred + report.spoilersHidden > 0 && (
                <li>
                  {report.spoilersHidden ? `${report.spoilersHidden} ${report.spoilersHidden === 1 ? 'spoiler' : 'spoilers'} hidden` : ''}
                  {report.spoilersHidden && report.spoilersBlurred ? ', ' : ''}
                  {report.spoilersBlurred ? `${report.spoilersBlurred} blurred until tapped` : ''}
                </li>
              )}
              <li className="t-footnote">Notes, other drafts and who wrote what never go out.</li>
            </ul>
          )}
          {!online && <p className="world-problem">Publishing needs LiferOS online (Settings → Online setup).</p>}
          {online && !ok && <p className="world-problem">The address can’t be used: 3 to 48 letters, digits and dashes, and not one of LiferOS’s own.</p>}
          {problem && <p className="world-problem">{problem}</p>}
        </>
      )}
    </CrmDialog>
  );
};

const PasswordDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; site: S.WorldSite; status: SiteStatus | null | undefined; onDone: () => void }> = ({ open, onOpenChange, site, status, onDone }) => {
  const [pass, setPass] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setPass('');
      setProblem('');
    }
  }, [open]);
  const apply = async (value: string) => {
    const c = worldsClient();
    if (!c) return;
    setBusy(true);
    setProblem('');
    try {
      // The site needs its address first; a published one gets its files under new names at once, so the old
      // picture addresses stop working too.
      if (status?.publishedAt) {
        await setSitePassword(c, site.id, value);
        await publishSite(c, { ...site, address: S.cleanAddress(site.address) });
      } else await publishSiteSetup(c, site, value);
      onDone();
      onOpenChange(false);
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      title={status?.hasPassword ? 'The site’s password' : 'Give the site a password'}
      description="Readers type it once per visit. The world’s own members never need it. A new password locks out the old one at once."
      width={460}
      onSubmit={() => pass.length >= 4 && apply(pass)}
      footer={
        <div className="world-map__row" style={{ justifyContent: 'flex-end' }}>
          {status?.hasPassword && (
            <button type="button" className="btn-modern-ghost" disabled={busy} onClick={() => apply('')}>
              <Unlock size={13} /> Take the password off
            </button>
          )}
          <DialogButtons onCancel={() => onOpenChange(false)} submitLabel={busy ? 'Setting it…' : 'Set the password'} disabled={busy || pass.length < 4} />
        </div>
      }
    >
      <FormField label="Password" wide hint="At least 4 characters. LiferOS keeps only a scrambled copy, so it can’t show it to you again: tell your readers yourself.">
        <TextInput type="password" autoFocus autoComplete="new-password" value={pass} maxLength={200} onChange={(e) => setPass(e.target.value)} />
      </FormField>
      {problem && <p className="world-problem">{problem}</p>}
    </CrmDialog>
  );
};

/** A password for a site that isn't published yet: its address is claimed, then the password set. */
async function publishSiteSetup(client: NonNullable<ReturnType<typeof worldsClient>>, site: S.WorldSite, password: string): Promise<void> {
  const claim = await client.rpc('world_site_claim', { sid: site.id, wid: site.worldId, addr: S.cleanAddress(site.address) });
  if (claim.error) throw new Error(claim.error.message);
  await setSitePassword(client, site.id, password);
}

/** The site named in the address bar, when it's this world's. */
export const siteIn = (ow: OpenWorld, id: string | null) => (id ? ow.sites.find((s) => s.id === id) ?? siteById(id) : undefined);
