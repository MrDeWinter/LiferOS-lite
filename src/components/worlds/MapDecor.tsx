import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowDownToLine,
  ArrowUpToLine,
  Copy,
  FlipHorizontal2,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CrmDialog, DialogButtons } from '../crm/forms';
import { SegmentedControl } from '../ui/SegmentedControl';
import { ASSET_GROUPS, ASSET_SETS, ASSETS_BY_ID, assetById, assetSvg, DEFAULT_INK, findAssets, isOwnAssetId, ownHref, setOfGenre, type AssetGroup, type AssetSet, type OwnAsset } from '../../lib/worlds/mapAssets';
import * as M from '../../lib/worlds/maps';
import * as N from '../../lib/worlds/nations';
import * as F from '../../lib/worlds/floor';
import type { LegendItem } from '../../lib/worlds/mapOverlay';
import { importOwnAssets, OWN_ASSET_FILES, ownAssetUse, removeOwnAsset, renameOwnAsset } from '../../lib/worlds/ownAssets';
import { confirmAction } from '../../lib/confirm';

/**
 * Decorating a map: LiferOS's own assets to stamp or scatter, the
 * decorations chosen (one or several: size, turn, flip, colours, see-through, layer, order, copy, align), and the map
 * maker's furniture (style, frame, title, compass, scale bar, legend, grid). The map stage (MapStage.tsx) holds the
 * state and draws them; these are its panels.
 */

export interface StampSettings {
  asset: string;
  /** Its width on the screen when it's put down, in screen pixels. */
  size: number;
  rotation: number;
  ink?: string;
  fill?: string;
  scatter: boolean;
  /** Screen pixels between scattered ones. */
  spacing: number;
  /** 0 to 1: how much scattered ones vary in size and turn. */
  vary: number;
}

export const DEFAULT_STAMP: StampSettings = { asset: 'pine', size: 48, rotation: 0, scatter: false, spacing: 34, vary: 0.5 };

const tileCache = new Map<string, string>();
/** An asset as a small picture (a data URL, kept). */
export function assetTile(id: string, colors: { ink?: string; fill?: string } = {}, px = 44): string {
  // An own asset is its own picture, once it's been read.
  if (isOwnAssetId(id)) return ownHref(id) ?? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(assetSvg('question', {}, px))}`;
  const key = `${id}|${colors.ink ?? ''}|${colors.fill ?? ''}|${px}`;
  let url = tileCache.get(key);
  if (!url) {
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(assetSvg(id, colors, px))}`;
    tileCache.set(key, url);
  }
  return url;
}

const stop = (e: React.PointerEvent | React.MouseEvent) => e.stopPropagation();

/** A slider that's saved when it's let go (each save is a step to undo), showing its value while it moves. */
const Slide: React.FC<{ min: number; max: number; value: number; label: string; onDone: (n: number) => void; show?: (n: number) => string }> = ({ min, max, value, label, onDone, show }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const done = () => draft !== value && onDone(draft);
  return (
    <>
      <input type="range" min={min} max={max} value={draft} aria-label={label} onChange={(e) => setDraft(Number(e.target.value))} onPointerUp={done} onKeyUp={done} onBlur={done} />
      {show && <output>{show(draft)}</output>}
    </>
  );
};


/** A colour picker saved once its picker closes (the browser's "change"), not at every step while choosing. */
const Colour: React.FC<{ value: string; label: string; title?: string; onDone: (c: string) => void }> = ({ value, label, title, onDone }) => {
  const ref = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const changed = () => done.current(el.value);
    el.addEventListener('change', changed);
    return () => el.removeEventListener('change', changed);
  }, []);
  return <input ref={ref} type="color" value={draft} aria-label={label} title={title} onChange={(e) => setDraft(e.target.value)} />;
};

/** A text box that's saved when the person leaves it or presses Enter. */
const Words: React.FC<{ value: string; placeholder?: string; label: string; max: number; onDone: (v: string) => void }> = ({ value, placeholder, label, max, onDone }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return <input className="crm-input" value={draft} placeholder={placeholder} aria-label={label} maxLength={max} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== value && onDone(draft)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />;
};


// ---- The asset picker and the stamp ----

/** Which genre's assets are shown: the world's own first in the list. */
export const GenreSelect: React.FC<{ value: AssetSet | 'all'; genre?: string; onChange: (v: AssetSet | 'all') => void }> = ({ value, genre, onChange }) => {
  const own = setOfGenre(genre);
  const sets = [...ASSET_SETS].sort((a, b) => (a.id === own ? -1 : b.id === own ? 1 : 0));
  return (
    <select className="world-plain-select world-decor__genre" aria-label="Assets for" value={value} onChange={(e) => onChange(e.target.value as AssetSet | 'all')}>
      {sets.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
          {s.id === own ? ' (this world)' : ''}
        </option>
      ))}
      <option value="all">Every genre</option>
    </select>
  );
};

/** The world's own assets, for the Assets panel. */
export interface OwnAssetsProps {
  worldId: string;
  canEdit: boolean;
  assets: OwnAsset[];
  maps: M.WorldMap[];
  /** Changes when an own asset has been read. */
  version: number;
}

export const AssetPanel: React.FC<{ stamp: StampSettings; onStamp: (s: StampSettings) => void; onClose: () => void; genre?: string; own?: OwnAssetsProps }> = ({ stamp, onStamp, onClose, genre, own }) => {
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<AssetGroup | null>(null);
  // The world's genre to start with; any genre, or all of them, by the filter.
  const [set, setSet] = useState<AssetSet | 'all'>(() => setOfGenre(genre) ?? 'all');
  const ownIds = useMemo(() => new Set((own?.assets ?? []).map((a) => a.id)), [own?.assets]);
  // Own assets of this world only (others read earlier in this window stay out).
  const [room, setRoom] = useState('');
  const [cls, setCls] = useState('');
  const found = useMemo(
    () => findAssets(q, group, set === 'all' ? null : set, set !== 'all').filter((a) => (!a.own || ownIds.has(a.id)) && (group !== 'indoors' || ((!room || a.indoor?.rooms.includes(room)) && (!cls || a.indoor?.classes.includes(cls as 'poor'))))),
    [q, group, set, ownIds, own?.version, room, cls], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const chosen = assetById(stamp.asset);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const bringIn = async (files: File[]) => {
    if (!own || !files.length) return;
    setBusy(true);
    setSaid('');
    try {
      const { added, refused } = await importOwnAssets(own.worldId, files);
      if (added[0]) onStamp({ ...stamp, asset: added[0].id, ink: undefined, fill: undefined });
      // What came in shows at once, whatever was being searched for.
      setQ('');
      setGroup('own');
      setSaid([added.length ? `Brought in ${added.length === 1 ? added[0]!.name : `${added.length} assets`}.` : '', ...refused].filter(Boolean).join(' '));
    } catch (e) {
      setSaid((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const chosenOwn = own?.assets.find((a) => a.id === stamp.asset);
  return (
    <div className="world-decor hud-panel" role="group" aria-label="Assets" onPointerDown={stop}>
      <div className="world-map__inspector-head">
        <strong>Assets</strong>
        <span style={{ flex: 1 }} />
        <button type="button" className="icon-btn" aria-label="Close the assets" onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      <label className="search-field world-decor__search">
        <Search size={13} aria-hidden="true" />
        <input type="search" placeholder="Castle, pine, ship, planet…" aria-label="Find an asset" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <GenreSelect value={set} genre={genre} onChange={setSet} />
      <div className="world-decor__groups" role="radiogroup" aria-label="Kind of asset">
        <button type="button" role="radio" aria-checked={!group} data-on={!group ? '' : undefined} onClick={() => setGroup(null)}>
          All
        </button>
        {ASSET_GROUPS.map((g) => (
          <button key={g.id} type="button" role="radio" aria-checked={group === g.id} data-on={group === g.id ? '' : undefined} onClick={() => setGroup(g.id)}>
            {g.name}
          </button>
        ))}
      </div>
      {group === 'indoors' && (
        <div className="world-map__row world-decor__indoor">
          <select className="world-plain-select" aria-label="For the room" value={room} onChange={(e) => setRoom(e.target.value)}>
            <option value="">Any room</option>
            {F.ROOM_KINDS.filter((r) => r.id !== 'corridor').map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <select className="world-plain-select" aria-label="Who lives there" value={cls} onChange={(e) => setCls(e.target.value)}>
            <option value="">Anyone</option>
            {F.SOCIAL_CLASSES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {group === 'own' && own && (
        <div className="world-decor__own">
          {own.canEdit && (
            <>
              <input ref={fileRef} type="file" accept={OWN_ASSET_FILES} multiple hidden aria-label="Asset files to bring in" onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; void bringIn(files); }} />
              <button type="button" className="btn-modern-secondary" disabled={busy} onClick={() => fileRef.current?.click()}>
                <Upload size={13} /> {busy ? 'Bringing them in…' : 'Bring in your own…'}
              </button>
            </>
          )}
          <p className="t-footnote" style={{ margin: 0 }} aria-live="polite">
            {said || (own.assets.length ? 'Placed on a map, each can be given a tint (its colour over the picture).' : 'SVG, PNG, WebP or JPEG: a tree, a building, a crest, a ship. They’re kept with the world, so everyone it’s shared with has them, and published sites show them.')}
          </p>
        </div>
      )}
      <div className="world-decor__grid" role="radiogroup" aria-label="Asset">
        {found.map((a) => (
          <button key={a.id} type="button" role="radio" aria-checked={stamp.asset === a.id} data-on={stamp.asset === a.id ? '' : undefined} className="world-decor__tile" title={a.name} onClick={() => onStamp({ ...stamp, asset: a.id })}>
            <img src={assetTile(a.id, { ink: stamp.ink, fill: stamp.fill })} alt="" width={40} height={40} draggable={false} />
            <span>{a.name}</span>
          </button>
        ))}
        {!found.length && <p className="t-footnote">{group === 'own' ? 'None of your own yet.' : 'No asset is called that.'}</p>}
      </div>
      <div className="world-decor__settings">
        <div className="world-map__field">
          <span>Size</span>
          <input type="range" min={12} max={240} value={stamp.size} aria-label="The stamp’s size" onChange={(e) => onStamp({ ...stamp, size: Number(e.target.value) })} />
        </div>
        <div className="world-map__field">
          <span>Turn</span>
          <input type="range" min={-180} max={180} value={stamp.rotation} aria-label="The stamp’s turn" onChange={(e) => onStamp({ ...stamp, rotation: Number(e.target.value) })} />
        </div>
        {chosenOwn && own ? (
          <div className="world-map__field">
            <span>Its name</span>
            <Words value={chosenOwn.name} label="Your asset’s name" max={60} onDone={(name) => name.trim() && void renameOwnAsset(own.worldId, chosenOwn.id, name)} />
            {own.canEdit && (
              <button
                type="button"
                className="icon-btn"
                aria-label={`Take ${chosenOwn.name} away`}
                title="Take it away"
                onClick={async () => {
                  const used = ownAssetUse(own.maps, chosenOwn.id);
                  const ok = await confirmAction({ title: `Take “${chosenOwn.name}” away?`, description: used ? `It’s on the world’s maps ${used === 1 ? 'once' : `${used} times`}: those come off too (a pin keeps its place, with its own face). Undo can’t bring the picture back.` : 'Its picture goes from the world. Undo can’t bring it back.', confirmLabel: 'Take it away' });
                  if (!ok) return;
                  await removeOwnAsset(own.worldId, chosenOwn.id);
                  onStamp({ ...stamp, asset: DEFAULT_STAMP.asset });
                }}
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        ) : (
          <ColourPair ink={stamp.ink} fill={stamp.fill} fillDefault={chosen?.fill ?? '#999999'} onChange={(c) => onStamp({ ...stamp, ...c })} />
        )}
        <SegmentedControl ariaLabel="How it’s put down" size="small" value={stamp.scatter ? 'scatter' : 'one'} onChange={(v) => onStamp({ ...stamp, scatter: v === 'scatter' })} options={[{ value: 'one', label: 'One at a time' }, { value: 'scatter', label: 'Scatter' }]} />
        {stamp.scatter && (
          <>
            <div className="world-map__field">
              <span>Spacing</span>
              <input type="range" min={10} max={160} value={stamp.spacing} aria-label="Spacing between scattered ones" onChange={(e) => onStamp({ ...stamp, spacing: Number(e.target.value) })} />
            </div>
            <div className="world-map__field">
              <span>Variety</span>
              <input type="range" min={0} max={100} value={Math.round(stamp.vary * 100)} aria-label="How much they vary" onChange={(e) => onStamp({ ...stamp, vary: Number(e.target.value) / 100 })} />
            </div>
          </>
        )}
        <p className="t-footnote" style={{ margin: 0 }}>{stamp.scatter ? 'Drag across the map to scatter them.' : 'Click the map to put one down.'} The picked one: {chosen?.name}.</p>
      </div>
    </div>
  );
};

const ColourPair: React.FC<{ ink?: string; fill?: string; fillDefault: string; onChange: (c: { ink?: string; fill?: string }) => void }> = ({ ink, fill, fillDefault, onChange }) => (
  <div className="world-map__field">
    <span>Colours</span>
    <div className="world-decor__colours">
      <label title="Its lines">
        <Colour value={ink ?? DEFAULT_INK} label="Its ink" onDone={(c) => onChange({ ink: c })} />
        Ink
      </label>
      <label title="Its main colour">
        <Colour value={fill ?? fillDefault} label="Its main colour" onDone={(c) => onChange({ fill: c })} />
        Colour
      </label>
      {(ink || fill) && (
        <button type="button" className="btn-modern-ghost" onClick={() => onChange({ ink: undefined, fill: undefined })}>
          Its own
        </button>
      )}
    </div>
  </div>
);

// ---- Decorations chosen ----

type Align = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom' | 'across' | 'down';

/** Decorations lined up or spread out evenly (by their middles). */
export function alignDecorations(list: M.MapDecoration[], how: Align): M.MapDecoration[] {
  if (list.length < 2) return list;
  const xs = list.map((d) => d.x);
  const ys = list.map((d) => d.y);
  if (how === 'across' || how === 'down') {
    const key = how === 'across' ? 'x' : 'y';
    const sorted = [...list].sort((a, b) => a[key] - b[key]);
    const lo = sorted[0]![key];
    const step = (sorted[sorted.length - 1]![key] - lo) / (sorted.length - 1);
    const at = new Map(sorted.map((d, i) => [d.id, lo + step * i]));
    return list.map((d) => ({ ...d, [key]: Math.round(at.get(d.id)! * 100) / 100 }));
  }
  const left = Math.min(...list.map((d) => d.x - d.size / 2));
  const right = Math.max(...list.map((d) => d.x + d.size / 2));
  const top = Math.min(...list.map((d) => d.y - d.size / 2));
  const bottom = Math.max(...list.map((d) => d.y + d.size / 2));
  return list.map((d) => {
    if (how === 'left') return { ...d, x: left + d.size / 2 };
    if (how === 'right') return { ...d, x: right - d.size / 2 };
    if (how === 'centre') return { ...d, x: (Math.min(...xs) + Math.max(...xs)) / 2 };
    if (how === 'top') return { ...d, y: top + d.size / 2 };
    if (how === 'bottom') return { ...d, y: bottom - d.size / 2 };
    return { ...d, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  });
}

/** Decorations brought to the front or sent to the back of the map's decorations. */
export function reorderDecorations(map: M.WorldMap, ids: Set<string>, where: 'front' | 'back'): M.WorldMap {
  const list = map.decorations ?? [];
  const moved = list.filter((d) => ids.has(d.id));
  const rest = list.filter((d) => !ids.has(d.id));
  return { ...map, decorations: where === 'front' ? [...rest, ...moved] : [...moved, ...rest] };
}

/** Copies of decorations, a little way off, with new ids. */
export const copiesOf = (list: M.MapDecoration[], dx: number, dy: number): M.MapDecoration[] => list.map((d) => ({ ...d, id: M.mapId('deco'), x: Math.round((d.x + dx) * 100) / 100, y: Math.round((d.y + dy) * 100) / 100 }));

export const DecorationInspector: React.FC<{
  map: M.WorldMap;
  ids: string[];
  commit: (c: (m: M.WorldMap) => M.WorldMap) => void;
  onClose: () => void;
  onSelect: (ids: string[]) => void;
  /** Copies go this far off (a little, in the picture's pixels at this zoom). */
  nudge: number;
  /** Its name, card and the map it leads into, when one is chosen (Stage 18; drawn by the stage, which knows the world). */
  links?: React.ReactNode;
}> = ({ map, ids, commit, onClose, onSelect, nudge, links }) => {
  const set = new Set(ids);
  const chosen = (map.decorations ?? []).filter((d) => set.has(d.id));
  if (!chosen.length) return null;
  const first = chosen[0]!;
  const asset = assetById(first.asset);
  const change = (patch: (d: M.MapDecoration) => M.MapDecoration) => commit((m) => ({ ...m, decorations: (m.decorations ?? []).map((d) => (set.has(d.id) ? patch(d) : d)) }));
  const many = chosen.length > 1;
  const align = (how: Align) =>
    commit((m) => {
      const lined = new Map(alignDecorations((m.decorations ?? []).filter((d) => set.has(d.id)), how).map((d) => [d.id, d]));
      return { ...m, decorations: (m.decorations ?? []).map((d) => lined.get(d.id) ?? d) };
    });
  return (
    <div className="world-map__inspector hud-panel" role="group" aria-label={many ? `${chosen.length} decorations` : asset?.name ?? 'Decoration'} onPointerDown={stop}>
      <div className="world-map__inspector-head">
        {!many && <img src={assetTile(first.asset, { ink: first.ink, fill: first.fill }, 28)} alt="" width={24} height={24} />}
        <strong>{many ? `${chosen.length} decorations` : asset?.name ?? 'Decoration'}</strong>
        <span style={{ flex: 1 }} />
        <button
          type="button"
          className="icon-btn"
          aria-label="Duplicate"
          title="Duplicate (Ctrl+D)"
          onClick={() => {
            const copies = copiesOf(chosen, nudge, nudge);
            commit((m) => ({ ...m, decorations: [...(m.decorations ?? []), ...copies] }));
            onSelect(copies.map((d) => d.id));
          }}
        >
          <Copy size={13} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Remove"
          title="Remove (Delete)"
          onClick={() => {
            commit((m) => ({ ...m, decorations: (m.decorations ?? []).filter((d) => !set.has(d.id)) }));
            onClose();
          }}
        >
          <Trash2 size={13} />
        </button>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      {!many && links}
      <div className="world-map__field">
        <span>Size</span>
        <Slide min={4} max={Math.round(Math.max(map.picture.width, map.picture.height) / 3)} value={Math.round(first.size)} label="Size" show={(n) => String(n)} onDone={(to) => {
          const k = to / first.size;
          change((d) => ({ ...d, size: Math.max(4, Math.round(d.size * k * 100) / 100) }));
        }} />
      </div>
      <div className="world-map__field">
        <span>Turn</span>
        <Slide min={-180} max={180} value={first.rotation} label="Turn" show={(n) => `${n}°`} onDone={(rotation) => change((d) => ({ ...d, rotation }))} />
      </div>
      <div className="world-map__field">
        <span>See-through</span>
        <Slide min={10} max={100} value={Math.round(first.opacity * 100)} label="How solid" onDone={(n) => change((d) => ({ ...d, opacity: n / 100 }))} />
      </div>
      {!asset?.own && <ColourPair ink={first.ink} fill={first.fill} fillDefault={asset?.fill ?? '#999999'} onChange={(c) => change((d) => {
        const next: M.MapDecoration = { ...d };
        if ('ink' in c) {
          if (c.ink) next.ink = c.ink;
          else delete next.ink;
        }
        if ('fill' in c) {
          if (c.fill) next.fill = c.fill;
          else delete next.fill;
        }
        return next;
      })} />}
      {asset?.own && (
        <div className="world-map__field">
          <span>Tint</span>
          <Colour value={first.fill ?? '#c8a060'} label="Its tint" title="A colour laid over its picture" onDone={(fill) => change((d) => ({ ...d, fill }))} />
          {first.fill && (
            <button type="button" className="btn-modern-ghost" onClick={() => change((d) => { const { fill: _f, ...rest } = d; return rest as M.MapDecoration; })}>
              No tint
            </button>
          )}
        </div>
      )}
      <div className="world-map__row">
        <button type="button" className="btn-modern-ghost" onClick={() => change((d) => ({ ...d, flip: !d.flip || undefined }))}>
          <FlipHorizontal2 size={13} /> Flip
        </button>
        <button type="button" className="btn-modern-ghost" onClick={() => commit((m) => reorderDecorations(m, set, 'front'))}>
          <ArrowUpToLine size={13} /> To the front
        </button>
        <button type="button" className="btn-modern-ghost" onClick={() => commit((m) => reorderDecorations(m, set, 'back'))}>
          <ArrowDownToLine size={13} /> To the back
        </button>
      </div>
      {map.layers.length > 1 && (
        <label className="world-map__field">
          <span>Layer</span>
          <select className="world-plain-select" value={first.layerId} aria-label="Layer" onChange={(e) => change((d) => ({ ...d, layerId: e.target.value }))}>
            {map.layers.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {many && (
        <div className="world-map__field world-map__field--wrap">
          <span>Line up</span>
          <div className="world-decor__align" role="group" aria-label="Line them up">
            {([
              ['left', 'Left edges', AlignStartVertical],
              ['centre', 'Middles, up and down', AlignCenterVertical],
              ['right', 'Right edges', AlignEndVertical],
              ['top', 'Top edges', AlignStartHorizontal],
              ['middle', 'Middles, across', AlignCenterHorizontal],
              ['bottom', 'Bottom edges', AlignEndHorizontal],
              ['across', 'Spread out evenly across', AlignHorizontalSpaceAround],
              ['down', 'Spread out evenly down', AlignVerticalSpaceAround],
            ] as const).map(([how, label, Icon]) => (
              <button key={how} type="button" className="icon-btn" aria-label={label} title={label} disabled={(how === 'across' || how === 'down') && chosen.length < 3} onClick={() => align(how)}>
                <Icon size={14} />
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="t-footnote" style={{ margin: 0 }}>Shift-click adds to the choice; Shift-drag on the map chooses everything in a box. Ctrl+C and Ctrl+V copy them.</p>
    </div>
  );
};

// ---- The map maker's furniture ----

const SPOT_NAMES: Record<M.Spot, string> = { 'top-left': 'Top left', top: 'Top', 'top-right': 'Top right', left: 'Left', right: 'Right', 'bottom-left': 'Bottom left', bottom: 'Bottom', 'bottom-right': 'Bottom right' };
/** A spot along the edges; once a piece was dragged by hand, that first, and a spot puts it back. */
const SpotPick: React.FC<{ value: M.Spot; onChange: (s: M.Spot) => void; label: string; dragged?: boolean }> = ({ value, onChange, label, dragged }) => (
  <select className="world-plain-select" value={dragged ? '' : value} aria-label={label} title={dragged ? 'Dragged on the map. Pick a spot to put it back along the edges.' : 'Or drag it on the map to put it anywhere'} onChange={(e) => e.target.value && onChange(e.target.value as M.Spot)}>
    {dragged && <option value="">Where it was dragged</option>}
    {M.SPOTS.map((s) => (
      <option key={s} value={s}>
        {SPOT_NAMES[s]}
      </option>
    ))}
  </select>
);

/** What the legend lists: what it finds by itself, each left in or out, and lines written by hand. */
const LegendLines: React.FC<{ legend: NonNullable<M.MapCartography['legend']>; found: LegendItem[]; onChange: (l: NonNullable<M.MapCartography['legend']>) => void }> = ({ legend, found, onChange }) => {
  const hide = new Set(legend.hide ?? []);
  const own = legend.own ?? [];
  const setOwn = (next: M.LegendLine[]) => onChange({ ...legend, own: next });
  return (
    <div className="world-carto__legend">
      {found.length > 0 && (
        <div className="world-carto__found" role="group" aria-label="What the legend finds by itself">
          <span className="t-footnote">It finds these by itself:</span>
          {found.map((it) => (
            <label key={it.label} className="world-site__check">
              <input
                type="checkbox"
                checked={!hide.has(it.label)}
                onChange={() => {
                  const next = new Set(hide);
                  if (next.has(it.label)) next.delete(it.label);
                  else next.add(it.label);
                  onChange({ ...legend, hide: [...next] });
                }}
              />{' '}
              {it.label}
            </label>
          ))}
        </div>
      )}
      <div className="world-carto__own" role="group" aria-label="Lines of your own">
        <span className="t-footnote">Lines of your own:</span>
        {own.map((l, i) => (
          <div key={i} className="world-map__field">
            <Words value={l.label} label={`Line ${i + 1}’s words`} max={60} onDone={(label) => (label ? setOwn(own.map((x, j) => (j === i ? { ...x, label } : x))) : setOwn(own.filter((_, j) => j !== i)))} />
            <select className="world-plain-select" aria-label={`Line ${i + 1}’s mark`} value={l.shape} onChange={(e) => setOwn(own.map((x, j) => (j === i ? { ...x, shape: e.target.value as M.LegendShape } : x)))}>
              {M.LEGEND_SHAPES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <Colour value={l.color} label={`Line ${i + 1}’s colour`} onDone={(color) => setOwn(own.map((x, j) => (j === i ? { ...x, color } : x)))} />
            <button type="button" className="btn-modern-secondary world-map__btn" aria-label={`Take line ${i + 1} out`} onClick={() => setOwn(own.filter((_, j) => j !== i))}>
              ×
            </button>
          </div>
        ))}
        {own.length < 12 && (
          <button type="button" className="btn-modern-secondary world-map__btn" onClick={() => setOwn([...own, { label: 'A line of my own', shape: 'area', color: '#7A5C3E' }])}>
            + Add a line
          </button>
        )}
      </div>
    </div>
  );
};

const COMPASSES = ['compass-simple', 'compass-star', 'compass-ornate', 'compass-modern', 'compass-scifi'];

export const CartographyPanel: React.FC<{ map: M.WorldMap; editable: boolean; commit: (c: (m: M.WorldMap) => M.WorldMap) => void; onClose: () => void; found?: LegendItem[] }> = ({ map, editable, commit, onClose, found = [] }) => {
  const c: M.MapCartography = map.carto ?? { style: 'plain', frame: 'none' };
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as Element).closest?.('.world-map__topright')) onClose();
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [onClose]);
  const set = (patch: Partial<M.MapCartography>) => commit((m) => {
    const next = M.cleanCarto({ ...(m.carto ?? { style: 'plain', frame: 'none' }), ...patch });
    const { carto: _was, ...rest } = m;
    return next ? { ...rest, carto: next } : (rest as M.WorldMap);
  });
  const off = (key: 'title' | 'compass' | 'scaleBar' | 'legend' | 'grid' | 'political') => commit((m) => {
    if (!m.carto) return m;
    const { [key]: _gone, ...rest } = m.carto;
    const next = M.cleanCarto(rest);
    const { carto: _was, ...without } = m;
    return next ? { ...without, carto: next } : (without as M.WorldMap);
  });
  const unit = map.scale ? map.scale.unit : 'px';
  return (
    <div ref={ref} className="menu-surface world-map__layers world-carto" role="group" aria-label="The map maker’s" onPointerDown={stop}>
      <fieldset disabled={!editable} className="world-carto__set">
        <div className="menu-label">The whole map</div>
        <label className="world-map__field">
          <span>Style</span>
          <select className="world-plain-select" value={c.style} aria-label="The map’s style" onChange={(e) => set({ style: e.target.value as M.CartoStyle })}>
            {M.CARTO_STYLES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="world-map__field">
          <span>Frame</span>
          <select className="world-plain-select" value={c.frame} aria-label="The map’s frame" onChange={(e) => set({ frame: e.target.value as M.FrameStyle })}>
            {M.FRAME_STYLES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <Colour value={c.frameColor ?? DEFAULT_INK} label="The ink of the frame and the furniture" title="The ink of the frame and the furniture" onDone={(frameColor) => set({ frameColor })} />
        </label>

        <div className="menu-label">
          <label className="world-site__check">
            <input type="checkbox" checked={!!c.title} onChange={() => (c.title ? off('title') : set({ title: { spot: 'top', look: 'banner', size: 1 } }))} /> Title
          </label>
        </div>
        {c.title && (
          <>
            <label className="world-map__field">
              <span>Words</span>
              <Words value={c.title.text ?? ''} placeholder={map.name} label="The title’s words" max={120} onDone={(text) => set({ title: { ...c.title!, text } })} />
            </label>
            <div className="world-map__field">
              <span>Look</span>
              <select className="world-plain-select" value={c.title.look} aria-label="The title’s look" onChange={(e) => set({ title: { ...c.title!, look: e.target.value as M.TitleLook } })}>
                {M.TITLE_LOOKS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <SpotPick label="Where the title is" value={c.title.spot} dragged={!!c.title.at} onChange={(spot) => set({ title: { ...c.title!, spot, at: undefined } })} />
            </div>
            <div className="world-map__field">
              <span>Size</span>
              <Slide min={40} max={300} value={Math.round(c.title.size * 100)} label="The title’s size" onDone={(n) => set({ title: { ...c.title!, size: n / 100 } })} />
            </div>
          </>
        )}

        <div className="menu-label">
          <label className="world-site__check">
            <input type="checkbox" checked={!!c.compass} onChange={() => (c.compass ? off('compass') : set({ compass: { asset: 'compass-star', spot: 'top-right', size: 1 } }))} /> Compass
          </label>
        </div>
        {c.compass && (
          <>
            <div className="world-decor__compasses" role="radiogroup" aria-label="The compass">
              {COMPASSES.map((id) => (
                <button key={id} type="button" role="radio" aria-checked={c.compass!.asset === id} data-on={c.compass!.asset === id ? '' : undefined} title={ASSETS_BY_ID.get(id)?.name} onClick={() => set({ compass: { ...c.compass!, asset: id } })}>
                  <img src={assetTile(id, { ink: c.frameColor }, 36)} alt={ASSETS_BY_ID.get(id)?.name} width={32} height={32} />
                </button>
              ))}
            </div>
            <div className="world-map__field">
              <span>Where</span>
              <SpotPick label="Where the compass is" value={c.compass.spot} dragged={!!c.compass.at} onChange={(spot) => set({ compass: { ...c.compass!, spot, at: undefined } })} />
              <Slide min={40} max={300} value={Math.round(c.compass.size * 100)} label="The compass’s size" onDone={(n) => set({ compass: { ...c.compass!, size: n / 100 } })} />
            </div>
          </>
        )}

        <div className="menu-label">
          <label className="world-site__check">
            <input type="checkbox" checked={!!c.scaleBar} onChange={() => (c.scaleBar ? off('scaleBar') : set({ scaleBar: { spot: 'bottom-left' } }))} /> Scale bar
          </label>
        </div>
        {c.scaleBar && (
          <div className="world-map__field">
            <span>Where</span>
            <SpotPick label="Where the scale bar is" value={c.scaleBar.spot} dragged={!!c.scaleBar.at} onChange={(spot) => set({ scaleBar: { spot } })} />
            {!map.scale && <span className="t-footnote">It shows once the map has a scale (⋯ → Scale and travel speeds).</span>}
          </div>
        )}

        <div className="menu-label">
          <label className="world-site__check">
            <input type="checkbox" checked={!!c.legend} onChange={() => (c.legend ? off('legend') : set({ legend: { spot: 'bottom-right' } }))} /> Legend
          </label>
        </div>
        {c.legend && (
          <>
            <div className="world-map__field">
              <span>Where</span>
              <SpotPick label="Where the legend is" value={c.legend.spot} dragged={!!c.legend.at} onChange={(spot) => set({ legend: { ...c.legend!, spot, at: undefined } })} />
              <Words value={c.legend.heading ?? ''} placeholder="Legend" label="The legend’s heading" max={60} onDone={(heading) => set({ legend: { ...c.legend!, heading } })} />
            </div>
            <LegendLines legend={c.legend} found={found} onChange={(legend) => set({ legend })} />
          </>
        )}

        <div className="menu-label">
          <label className="world-site__check" title="Nations coloured so that no two neighbours share a colour, provinces in shades of their nation’s">
            <input type="checkbox" checked={!!c.political} onChange={() => (c.political ? off('political') : set({ political: { palette: 'atlas' } }))} /> Political colours
          </label>
        </div>
        {c.political && (
          <div className="world-map__field">
            <span>Colours</span>
            <SegmentedControl ariaLabel="The political colours" size="small" value={c.political.palette} onChange={(palette) => set({ political: { palette } })} options={N.POLITICAL_PALETTES.map((p) => ({ value: p.id, label: p.name }))} />
            {!map.regions.some((g) => g.realm) && <span className="t-footnote">Make a region a nation (select it, then What it is) and it takes a colour here.</span>}
          </div>
        )}

        <div className="menu-label">
          <label className="world-site__check">
            <input type="checkbox" checked={!!c.grid} onChange={() => (c.grid ? off('grid') : set({ grid: { kind: 'square', size: map.scale ? M.niceGrid(map) : 100, color: '#3b3428', opacity: 0.35 } }))} /> Grid
          </label>
        </div>
        {c.grid && (
          <>
            <div className="world-map__field">
              <SegmentedControl ariaLabel="The grid’s shape" size="small" value={c.grid.kind} onChange={(kind) => set({ grid: { ...c.grid!, kind, ...(kind === 'latlong' ? { size: 30 } : c.grid!.kind === 'latlong' ? { size: map.scale ? M.niceGrid(map) : 100 } : {}) } })} options={[{ value: 'square', label: 'Squares' }, { value: 'hex', label: 'Hexes' }, { value: 'latlong', label: 'Latitude and longitude' }]} />
            </div>
            <label className="world-map__field">
              <span>{c.grid.kind === 'latlong' ? 'Every' : 'Cell'}</span>
              <Words value={String(c.grid.size)} label={c.grid.kind === 'latlong' ? 'Lines every so many degrees' : `A cell across, in ${unit}`} max={12} onDone={(v) => Number(v.replace(',', '.')) > 0 && set({ grid: { ...c.grid!, size: Number(v.replace(',', '.')) } })} />
              <span className="t-footnote" title={c.grid.kind === 'latlong' ? 'The picture is taken as the whole planet: 360° across, 180° from pole to pole.' : undefined}>{c.grid.kind === 'latlong' ? 'degrees' : unit === 'px' ? 'pixels (the map has no scale)' : unit}</span>
            </label>
            <div className="world-map__field">
              <span>Ink</span>
              <Colour value={c.grid.color} label="The grid’s colour" onDone={(color) => set({ grid: { ...c.grid!, color } })} />
              <Slide min={5} max={100} value={Math.round(c.grid.opacity * 100)} label="How strong the grid is" onDone={(n) => set({ grid: { ...c.grid!, opacity: n / 100 } })} />
            </div>
          </>
        )}
      </fieldset>
    </div>
  );
};

// ---- Saving a picture at print size ----

export const PrintDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; map: M.WorldMap; onSave: (scale: number, options: { journeys: boolean }) => Promise<void>; hasJourneys?: boolean }> = ({ open, onOpenChange, map, onSave, hasJourneys }) => {
  const [scale, setScale] = useState('1');
  const [journeys, setJourneys] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (open) {
      setBusy(false);
      setProblem('');
    }
  }, [open]);
  const k = Number(scale);
  const w = Math.round(map.picture.width * k);
  const h = Math.round(map.picture.height * k);
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      title="Save the map as a picture"
      description="A PNG with everything on it: the picture, regions, decorations, labels, pins and the map maker’s furniture. Bigger is for printing: lines, letters and decorations stay sharp; the picture itself is enlarged."
      width={480}
      onSubmit={async () => {
        setBusy(true);
        try {
          await onSave(k, { journeys });
          onOpenChange(false);
        } catch (e) {
          setProblem(e instanceof Error ? e.message : String(e));
        } finally {
          setBusy(false);
        }
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel={busy ? 'Drawing it…' : 'Save the picture'} disabled={busy} />}
    >
      <div data-wide="" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <SegmentedControl ariaLabel="Size" size="small" value={scale} onChange={setScale} options={[{ value: '1', label: 'As it is' }, { value: '2', label: 'Twice' }, { value: '3', label: 'Three times' }, { value: '4', label: 'Four times' }]} />
        <p className="t-footnote" style={{ margin: 0 }}>
          {w.toLocaleString()} × {h.toLocaleString()} pixels: about {Math.round((w / 300) * 2.54)} × {Math.round((h / 300) * 2.54)} cm printed at 300 dots an inch.
        </p>
        {hasJourneys && (
          <label className="world-site__check">
            <input type="checkbox" checked={journeys} onChange={() => setJourneys(!journeys)} /> With the journeys on it
          </label>
        )}
        {problem && <p className="world-problem">{problem}</p>}
      </div>
    </CrmDialog>
  );
};
