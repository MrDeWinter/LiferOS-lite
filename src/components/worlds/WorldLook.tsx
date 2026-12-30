import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, Clock3, ImagePlus, Palette, Plus, Trash2, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { CrmDialog, DialogButtons, FormField, TextInput } from '../crm/forms';
import { confirmAction } from '../../lib/confirm';
import { FONTSHARE_FONTS } from '../../data/fontshareFonts';
import { fontStack, loadFont } from '../../lib/fonts';
import { coverPicture } from '../../lib/images';
import { dateName, parseDate } from '../../lib/worlds/calendar';
import { mapId } from '../../lib/worlds/maps';
import { cleanTheme, type World, type WorldEra, type WorldTheme } from '../../lib/worlds/model';
import { openEra } from '../../lib/worlds/nav';
import { cardsOf, putWorldFile, saveCard, saveWorld, worldFileUrl } from '../../lib/worlds/store';
import type { OpenWorld } from '../../lib/worlds/useWorld';

/**
 * Stage 8's eras and looks: which era of the world is open (the header's era menu), the eras themselves, and a world's
 * (or an era's) look: its colour, a picture behind the frame, heading and text fonts, a fine grain. Looks can be kept
 * and reused (per person on this device) and LiferOS starts with a few of its own by genre.
 */

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface Look {
  name: string;
  hue: number;
  theme: WorldTheme;
  genre?: string;
}

/** LiferOS's own starting looks (its names, its choices of Fontshare fonts). */
export const STARTER_LOOKS: Look[] = [
  { name: 'Parchment and ink', genre: 'fantasy', hue: 32, theme: { headingFont: 'gambetta', bodyFont: 'literata', grain: true } },
  { name: 'Cold iron', genre: 'fantasy', hue: 210, theme: { headingFont: 'zodiak', bodyFont: 'crimson-pro', grain: true } },
  { name: 'Station lights', genre: 'science fiction', hue: 186, theme: { headingFont: 'clash-display', bodyFont: 'satoshi' } },
  { name: 'Red sands', genre: 'science fiction', hue: 14, theme: { headingFont: 'panchang', bodyFont: 'general-sans', grain: true } },
  { name: 'Gaslight', genre: 'mystery', hue: 45, theme: { headingFont: 'boska', bodyFont: 'lora', grain: true } },
  { name: 'Night city', genre: 'thriller', hue: 280, theme: { headingFont: 'clash-grotesk', bodyFont: 'switzer' } },
  { name: 'Hearth', genre: 'romance', hue: 345, theme: { headingFont: 'gambarino', bodyFont: 'erode' } },
  { name: 'Field notes', genre: 'any', hue: 150, theme: { headingFont: 'bespoke-slab', bodyFont: 'public-sans' } },
];

const KEPT = (personId: string) => `liferos.worlds.looks.v1.${personId}`;
export function keptLooks(personId: string): Look[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEPT(personId)) ?? '[]') as Look[];
    return Array.isArray(raw) ? raw.filter((l) => l && typeof l.name === 'string' && typeof l.hue === 'number').map((l) => ({ name: l.name.slice(0, 60), hue: l.hue, theme: cleanTheme(l.theme) ?? {} })).slice(0, 30) : [];
  } catch {
    return [];
  }
}
function keepLook(personId: string, look: Look): void {
  try {
    localStorage.setItem(KEPT(personId), JSON.stringify([look, ...keptLooks(personId).filter((l) => l.name !== look.name)].slice(0, 30)));
  } catch {
    // full storage: not kept
  }
}

/** The look the open world (in its era) has, for its frame. */
export function useWorldLook(ow: OpenWorld | null): { style: React.CSSProperties; className: string } {
  const hue = ow?.era?.hue ?? ow?.world.hue ?? 200;
  const theme: WorldTheme = { ...(ow?.world.theme ?? {}), ...(ow?.era?.theme ?? {}) };
  const [bg, setBg] = useState<string | null>(null);
  useEffect(() => {
    setBg(null);
    if (!ow || !theme.background) return;
    let live = true;
    void worldFileUrl(ow.world.id, theme.background).then((u) => live && setBg(u));
    return () => {
      live = false;
    };
  }, [ow?.world.id, theme.background]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    loadFont(theme.headingFont);
    loadFont(theme.bodyFont);
  }, [theme.headingFont, theme.bodyFont]);
  const style = {
    ['--world-hue' as string]: String(hue),
    ...(fontStack(theme.headingFont) ? { ['--world-heading-font' as string]: fontStack(theme.headingFont) } : {}),
    ...(fontStack(theme.bodyFont) ? { ['--world-body-font' as string]: fontStack(theme.bodyFont) } : {}),
    ...(bg ? { ['--world-bg' as string]: `url("${bg}")`, ['--world-dim' as string]: String(theme.dim ?? 0.75) } : {}),
  } as React.CSSProperties;
  const className = [ow?.world.theme || ow?.era ? 'world-frame--themed' : '', bg ? 'world-frame--pictured' : '', theme.grain ? 'world-frame--grain' : '', theme.headingFont ? 'world-frame--headings' : '', theme.bodyFont ? 'world-frame--body' : ''].filter(Boolean).join(' ');
  return { style, className };
}

// ---- The era menu in the header ----------------------------------------------------------------------------------------

export const EraMenu: React.FC<{ ow: OpenWorld; onEras: () => void }> = ({ ow, onEras }) => {
  const eras = ow.world.eras ?? [];
  if (!eras.length && !ow.canEdit) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" className="btn-modern-ghost world-era-btn" aria-label="Which era of the world" data-era={ow.era ? '' : undefined} />}>
        <Clock3 size={13} /> {ow.era ? ow.era.name : 'As it always is'} <ChevronDown size={12} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuGroup>
          <DropdownMenuLabel>See the world…</DropdownMenuLabel>
          <DropdownMenuItem onClick={() => openEra(ow.world.id, null)}>
            <span style={{ flex: 1 }}>As it always is</span> {!ow.era && <Check size={13} />}
          </DropdownMenuItem>
          {eras.map((e) => (
            <DropdownMenuItem key={e.id} onClick={() => openEra(ow.world.id, e.id)}>
              <span className="world-era-dot" style={{ ['--world-hue' as string]: String(e.hue ?? ow.world.hue) }} aria-hidden="true" />
              <span style={{ flex: 1 }}>{e.name}</span> {ow.era?.id === e.id && <Check size={13} />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        {ow.canEdit && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onEras}>
              <Plus size={13} /> {eras.length ? 'Eras…' : 'Add an era…'}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

/** Said under the header while an era is open. */
export const EraBanner: React.FC<{ ow: OpenWorld }> = ({ ow }) => {
  if (!ow.era) return null;
  const versions = [...ow.baseById.values()].filter((c) => c.eras?.[ow.era!.id] && !c.eras[ow.era!.id]!.gone).length;
  const gone = [...ow.baseById.values()].filter((c) => c.eras?.[ow.era!.id]?.gone).length;
  return (
    <div className="world-banner world-era-banner" style={{ ['--world-hue' as string]: String(ow.era.hue ?? ow.world.hue) }}>
      <Clock3 size={14} aria-hidden="true" />
      <span>
        Seeing {ow.world.name} in <strong>{ow.era.name}</strong>
        {ow.era.start ? ` (from ${dateName(ow.calendar, ow.era.start)})` : ''}: {versions} {versions === 1 ? 'card has its own version' : 'cards have their own versions'} here
        {gone ? `, ${gone} ${gone === 1 ? 'isn’t' : 'aren’t'} there` : ''}; the rest are as they always are.
      </span>
      <button type="button" className="btn-modern-ghost" onClick={() => openEra(ow.world.id, null)}>
        <X size={12} /> Back to the world as it always is
      </button>
    </div>
  );
};

// ---- Eras ------------------------------------------------------------------------------------------------------------

export const ErasDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld; personId: string }> = ({ open, onOpenChange, ow, personId }) => {
  const [eras, setEras] = useState<WorldEra[]>([]);
  const [dates, setDates] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const [look, setLook] = useState<WorldEra | null>(null);
  useEffect(() => {
    if (!open) return;
    setEras(ow.world.eras ?? []);
    setDates(Object.fromEntries((ow.world.eras ?? []).map((e) => [e.id, e.start ? dateName(ow.calendar, e.start) : ''])));
    setProblem('');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    const out: WorldEra[] = [];
    for (const e of eras) {
      const name = e.name.trim();
      if (!name) continue;
      const when = (dates[e.id] ?? '').trim();
      const start = when ? parseDate(ow.calendar, when) : null;
      if (when && !start) return setProblem(`“${when}” isn’t a date in ${ow.world.name}’s calendar (${e.name}).`);
      out.push({ ...e, name, ...(start ? { start } : {}) });
      if (!start) delete out[out.length - 1]!.start;
    }
    const removed = (ow.world.eras ?? []).filter((e) => !out.some((x) => x.id === e.id));
    for (const e of removed) {
      const versions = cardsOf(ow.world.id).filter((c) => c.eras?.[e.id]);
      if (versions.length && !(await confirmAction({ title: `Delete the era ${e.name}?`, description: `${versions.length} ${versions.length === 1 ? 'card has its own version' : 'cards have their own versions'} there; those versions go. The cards as they always are stay.`, confirmLabel: 'Delete era' }))) return;
      for (const c of versions) {
        const { [e.id]: _gone, ...rest } = c.eras!;
        const { eras: _all, ...plain } = c;
        await saveCard(Object.keys(rest).length ? { ...plain, eras: rest } : plain).catch(() => {});
      }
      if (ow.era?.id === e.id) openEra(ow.world.id, null);
    }
    try {
      await saveWorld({ ...ow.world, eras: out });
      onOpenChange(false);
    } catch (err) {
      setProblem(errorText(err));
    }
  };
  return (
    <>
      <CrmDialog
        open={open && !look}
        onOpenChange={onOpenChange}
        title={`${ow.world.name}’s eras`}
        description="Another age of the world: long before the story, a war, a hundred years after. Open one from the header and every card can have its own version there (its name, picture, facts and text), or not be there at all."
        width={620}
        onSubmit={save}
        footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Save" />}
      >
        <div className="world-eras" data-wide="">
          {eras.map((e, i) => (
            <div key={e.id} className="world-map__row world-eras__row">
              <span className="world-era-dot" style={{ ['--world-hue' as string]: String(e.hue ?? ow.world.hue) }} aria-hidden="true" />
              <input className="crm-input" aria-label="The era’s name" value={e.name} maxLength={60} placeholder="The Second Age" onChange={(ev) => setEras(eras.map((x, j) => (j === i ? { ...x, name: ev.target.value } : x)))} style={{ flex: 1, minWidth: 140 }} />
              <input className="crm-input" aria-label="When it begins" value={dates[e.id] ?? ''} placeholder={`Begins (e.g. ${dateName(ow.calendar, { y: 400 })})`} onChange={(ev) => setDates({ ...dates, [e.id]: ev.target.value })} style={{ width: 170 }} />
              <button type="button" className="icon-btn" aria-label={`The look of ${e.name || 'this era'}`} title="Its own look" onClick={() => setLook(e)}>
                <Palette size={13} />
              </button>
              <button type="button" className="icon-btn" aria-label={`Remove ${e.name || 'this era'}`} onClick={() => setEras(eras.filter((_, j) => j !== i))}>
                <Trash2 size={13} />
              </button>
            </div>
          ))}
          {eras.length < 12 && (
            <button type="button" className="btn-modern-ghost" onClick={() => setEras([...eras, { id: mapId('era'), name: '' }])}>
              <Plus size={13} /> An era
            </button>
          )}
        </div>
        {problem && <p className="world-problem">{problem}</p>}
      </CrmDialog>
      {look && (
        <LookDialog
          open
          onOpenChange={() => setLook(null)}
          ow={ow}
          personId={personId}
          title={`The look of ${look.name || 'the era'}`}
          initial={{ hue: look.hue ?? ow.world.hue, theme: look.theme ?? ow.world.theme ?? {} }}
          onSave={(l) => {
            setEras(eras.map((x) => (x.id === look.id ? { ...x, hue: l.hue, theme: l.theme } : x)));
            setLook(null);
          }}
        />
      )}
    </>
  );
};

// ---- A look ----------------------------------------------------------------------------------------------------------

export const LookDialog: React.FC<{
  open: boolean;
  onOpenChange: (o: boolean) => void;
  ow: OpenWorld;
  personId: string;
  title?: string;
  initial?: { hue: number; theme: WorldTheme };
  /** Where it goes (an era's look); by default the world's own. */
  onSave?: (look: { hue: number; theme: WorldTheme }) => void;
}> = ({ open, onOpenChange, ow, personId, title, initial, onSave }) => {
  const [hue, setHue] = useState(ow.world.hue);
  const [theme, setTheme] = useState<WorldTheme>({});
  const [problem, setProblem] = useState('');
  const [keepAs, setKeepAs] = useState('');
  const [kept, setKept] = useState<Look[]>([]);
  const [bg, setBg] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setHue(initial?.hue ?? ow.world.hue);
    setTheme(initial?.theme ?? ow.world.theme ?? {});
    setKept(keptLooks(personId));
    setProblem('');
    setKeepAs('');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setBg(null);
    if (!theme.background) return;
    void worldFileUrl(ow.world.id, theme.background).then(setBg);
    loadFont(theme.headingFont);
    loadFont(theme.bodyFont);
  }, [theme.background, theme.headingFont, theme.bodyFont, ow.world.id]);
  useEffect(() => {
    loadFont(theme.headingFont);
    loadFont(theme.bodyFont);
  }, [theme.headingFont, theme.bodyFont]);
  const pick = (l: Look) => {
    setHue(l.hue);
    setTheme({ ...l.theme, ...(theme.background ? { background: theme.background, dim: theme.dim } : {}) });
  };
  const fonts = (group: 'heading' | 'body') => FONTSHARE_FONTS.filter((f) => (group === 'heading' ? true : f.group === 'Sans' || f.group === 'Serif' || f.group === 'Mono'));
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title ?? `The look of ${ow.world.name}`}
      description="How the world looks while you work in it: its colour, a picture behind it, its fonts. Readers of a published site get the site’s own look."
      width={680}
      onSubmit={async () => {
        const look = { hue, theme: cleanTheme(theme) ?? {} };
        if (keepAs.trim()) keepLook(personId, { name: keepAs.trim(), ...look });
        if (onSave) return onSave(look);
        try {
          const { theme: _was, ...rest } = ow.world;
          await saveWorld({ ...rest, hue, ...(Object.keys(look.theme).length ? { theme: look.theme } : {}) });
          onOpenChange(false);
        } catch (e) {
          setProblem(errorText(e));
        }
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Use this look" />}
    >
      <div className="world-look" data-wide="">
        <div className="world-look__preview" style={{ ['--world-hue' as string]: String(hue), ...(bg ? { backgroundImage: `linear-gradient(rgba(0,0,0,${theme.dim ?? 0.75}), rgba(0,0,0,${theme.dim ?? 0.75})), url("${bg}")` } : {}) }} data-grain={theme.grain ? '' : undefined}>
          <strong style={{ fontFamily: fontStack(theme.headingFont) }}>{ow.world.name}</strong>
          <span style={{ fontFamily: fontStack(theme.bodyFont) }}>{ow.world.description || 'Its people, places and stories.'}</span>
        </div>
        <div className="world-look__starters">
          {[...kept.map((l) => ({ ...l, mine: true })), ...STARTER_LOOKS.map((l) => ({ ...l, mine: false }))].map((l) => (
            <button key={`${l.mine}-${l.name}`} type="button" className="world-look__starter" onClick={() => pick(l)} style={{ ['--world-hue' as string]: String(l.hue) }} title={l.genre ? `For ${l.genre}` : 'Yours'}>
              <span className="world-era-dot" aria-hidden="true" />
              <span style={{ fontFamily: fontStack(l.theme.headingFont) }}>{l.name}</span>
            </button>
          ))}
        </div>
        <label className="world-site__field">
          <span>Colour</span>
          <input type="range" min={0} max={359} value={hue} aria-label="The world’s colour" style={{ flex: 1, accentColor: `hsl(${hue} 60% 50%)` }} onChange={(e) => setHue(Number(e.target.value))} />
        </label>
        <label className="world-site__field">
          <span>Headings</span>
          <select className="world-plain-select" value={theme.headingFont ?? ''} onChange={(e) => setTheme({ ...theme, headingFont: e.target.value })}>
            <option value="">LiferOS’s own</option>
            {fonts('heading').map((f) => (
              <option key={f.slug} value={f.slug}>
                {f.name} · {f.feel}
              </option>
            ))}
          </select>
        </label>
        <label className="world-site__field">
          <span>Text</span>
          <select className="world-plain-select" value={theme.bodyFont ?? ''} onChange={(e) => setTheme({ ...theme, bodyFont: e.target.value })}>
            <option value="">LiferOS’s own</option>
            {fonts('body').map((f) => (
              <option key={f.slug} value={f.slug}>
                {f.name} · {f.feel}
              </option>
            ))}
          </select>
        </label>
        <div className="world-site__field">
          <span>Picture</span>
          <label className="btn-modern-secondary">
            <ImagePlus size={13} /> {theme.background ? 'Another picture…' : 'A picture behind it…'}
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  const dataUrl = await coverPicture(file, 900_000);
                  const blob = await (await fetch(dataUrl)).blob();
                  setTheme({ ...theme, background: await putWorldFile(ow.world.id, blob), dim: theme.dim ?? 0.75 });
                } catch (err) {
                  setProblem(errorText(err));
                }
              }}
            />
          </label>
          {theme.background && (
            <button type="button" className="btn-modern-ghost" onClick={() => setTheme({ ...theme, background: undefined, dim: undefined })}>
              <X size={12} /> No picture
            </button>
          )}
        </div>
        {theme.background && (
          <label className="world-site__field">
            <span>Dimmed</span>
            <input type="range" min={30} max={95} value={Math.round((theme.dim ?? 0.75) * 100)} aria-label="How dim the picture is" style={{ flex: 1 }} onChange={(e) => setTheme({ ...theme, dim: Number(e.target.value) / 100 })} />
          </label>
        )}
        <label className="world-site__check">
          <input type="checkbox" checked={!!theme.grain} onChange={() => setTheme({ ...theme, grain: !theme.grain || undefined })} /> A fine grain over the glass
        </label>
        <FormField label="Keep it as a look of your own" wide hint="To use again on another world or era.">
          <TextInput value={keepAs} maxLength={60} placeholder="(leave empty not to keep it)" onChange={(e) => setKeepAs(e.target.value)} />
        </FormField>
      </div>
      {problem && <p className="world-problem">{problem}</p>}
    </CrmDialog>
  );
};

export type { World };
