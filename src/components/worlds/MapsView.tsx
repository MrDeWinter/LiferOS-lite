import React, { useEffect, useRef, useState } from 'react';
import { Brush, Building2, Castle, Dices, Home, ImagePlus, Sparkles, Map as MapIcon, MapPin, Pentagon, Plus, ScrollText } from 'lucide-react';
import { AROUNDS, PAINT_SIZES, PLANET_SIZES, type PaintSizeId } from '../../lib/worlds/paint';
import { DEFAULT_LAND, LAND_KINDS, type LandKind } from '../../lib/worlds/paintGen';
import * as F from '../../lib/worlds/floor';
import { newBuilding } from '../../lib/worlds/floorSave';
import { floorNext } from './FloorStage';
import { groupBuildings, storeyLabel } from '../../lib/worlds/buildings';
import { newPaintedMap, paintNext } from './PaintStage';
import { cityNext } from './CityStage';
import * as C from '../../lib/worlds/city';
import { newCityMap } from '../../lib/worlds/citySave';
import * as SP from '../../lib/worlds/space';
import { newSpaceMap } from '../../lib/worlds/spaceSave';
import { skyNext } from './SkyStage';
import { CrmDialog, DialogButtons, FormField, TextInput } from '../crm/forms';
import { SegmentedControl } from '../ui/SegmentedControl';
import { usePeople } from '../../lib/people';
import { blankSheet, mapPicture } from '../../lib/images';
import * as M from '../../lib/worlds/maps';
import { openMap } from '../../lib/worlds/nav';
import { putWorldFile, saveMap } from '../../lib/worlds/store';
import type { OpenWorld } from '../../lib/worlds/useWorld';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The world's maps as a gallery, and the first step when there are none. */
export const MapsView: React.FC<{ ow: OpenWorld }> = ({ ow }) => {
  const [making, setMaking] = useState(false);
  const { maps } = ow;
  if (!maps.length) {
    return (
      <div className="world-pad">
        <section className="world-firststeps">
          <h2 className="world-section__title">Maps</h2>
          <div className="world-emptymap surface-card">
            <MapIcon size={22} aria-hidden="true" />
            <strong>Bring in a map</strong>
            <span className="t-subheadline">A picture of your world (drawn by hand, in an app, or scanned). Put your cards on it as pins, draw regions that share their borders, letter it, and measure how far it is between places.</span>
            <button type="button" className="btn-modern-primary" disabled={!ow.canEdit} onClick={() => setMaking(true)}>
              <ImagePlus size={14} /> New map
            </button>
          </div>
        </section>
        <NewMapDialog open={making} onOpenChange={setMaking} ow={ow} />
      </div>
    );
  }
  return (
    <div className="world-pad">
      <div className="world-maps">
        {groupBuildings(maps).map((e) => {
          if (e.kind === 'building') {
            const up = M.mapsLeadingTo(maps, e.entry.id).find((x) => x.floor?.building !== e.id);
            return (
              <div key={e.id} className="world-mapcard world-mapcard--building surface-card" data-building={e.id}>
                <button type="button" className="world-mapcard__open" onClick={() => openMap(e.entry.id)} aria-label={`${e.name}, opens on ${storeyLabel(e.entry, e.name).toLowerCase()}`}>
                  <span className="world-mapcard__pic" style={e.entry.thumb ? { backgroundImage: `url(${e.entry.thumb})` } : undefined} aria-hidden="true">
                    {!e.entry.thumb && <Building2 size={22} />}
                  </span>
                  <span className="world-mapcard__text">
                    <strong>{e.name}</strong>
                    <span className="t-footnote">
                      <Building2 size={11} /> {e.storeys.length} floors{up ? ` · inside ${up.name}` : ''}
                    </span>
                  </span>
                </button>
                <span className="world-mapcard__floors" role="group" aria-label={`${e.name}’s floors`}>
                  {[...e.storeys].reverse().map((s) => (
                    <button key={s.id} type="button" className="world-mapcard__floor" onClick={() => openMap(s.id)} draggable onDragStart={(ev) => {
                      ev.dataTransfer.setData('application/x-liferos-world-map', s.id);
                      ev.dataTransfer.setData('text/plain', s.name);
                    }}>
                      {storeyLabel(s, e.name)}
                    </button>
                  ))}
                </span>
              </div>
            );
          }
          const m = e.map;
          const up = M.mapsLeadingTo(maps, m.id)[0];
          return (
            <button key={m.id} type="button" className="world-mapcard surface-card" onClick={() => openMap(m.id)} draggable onDragStart={(e) => {
              e.dataTransfer.setData('application/x-liferos-world-map', m.id);
              e.dataTransfer.setData('text/plain', m.name);
            }}>
              <span className="world-mapcard__pic" style={m.thumb ? { backgroundImage: `url(${m.thumb})` } : undefined} aria-hidden="true">
                {!m.thumb && <MapIcon size={22} />}
              </span>
              <span className="world-mapcard__text">
                <strong>{m.name}</strong>
                <span className="t-footnote">
                  <MapPin size={11} /> {m.pins.length} · <Pentagon size={11} /> {m.regions.length}
                  {up ? ` · inside ${up.name}` : ''}
                </span>
              </span>
            </button>
          );
        })}
        {ow.canEdit && (
          <button type="button" className="world-mapcard world-mapcard--new" onClick={() => setMaking(true)}>
            <Plus size={18} /> New map
          </button>
        )}
      </div>
      <NewMapDialog open={making} onOpenChange={setMaking} ow={ow} />
    </div>
  );
};

/** A new map: the author's own picture (made smaller only past 4,096 px), or a blank sheet to draw regions on. */
export const NewMapDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld; leadFrom?: { mapId: string } }> = ({ open, onOpenChange, ow }) => {
  const { me } = usePeople();
  const [name, setName] = useState('');
  const [source, setSource] = useState<'picture' | 'blank' | 'paint' | 'city' | 'space' | 'building'>('picture');
  const [building, setBuilding] = useState<F.FloorChoices>(() => ({ ...F.DEFAULT_FLOOR_CHOICES, theme: F.floorThemeOfGenre(ow.world.genre) }));
  const [buildingStart, setBuildingStart] = useState<'generate' | 'empty'>('generate');
  const [spaceKind, setSpaceKind] = useState<'galaxy' | 'system'>('galaxy');
  const [span, setSpan] = useState<SP.SkySpan>('galaxy');
  const [galaxyShape, setGalaxyShape] = useState<SP.GalaxyShape>('spiral');
  const [systems, setSystems] = useState(40);
  const [starKind, setStarKind] = useState<SP.StarKind>('yellow');
  const [citySize, setCitySize] = useState<C.CitySize>('town');
  const [cityWater, setCityWater] = useState<C.CityWaterChoice>('river');
  const [cityStart, setCityStart] = useState<'generate' | 'empty'>('generate');
  const [paintSize, setPaintSize] = useState<PaintSizeId>('region');
  const [paintStart, setPaintStart] = useState<'land' | 'empty'>('land');
  const [landKind, setLandKind] = useState<LandKind>('continents');
  const [roundKm, setRoundKm] = useState<number>(PLANET_SIZES[1].km);
  const [paintAround, setPaintAround] = useState('sea');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [shape, setShape] = useState<'wide' | 'square' | 'tall'>('wide');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    setName('');
    setFile(null);
    setPreview(null);
    setProblem('');
    setBusy(false);
  }, [open]);
  useEffect(() => {
    if (!file) return;
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const choose = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) return setProblem('That isn’t a picture. Choose a JPEG, PNG or WebP.');
    setProblem('');
    setFile(f);
    if (!name.trim()) setName(f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim().slice(0, M.MAP_LIMITS.name));
  };
  const ready = name.trim() && (source !== 'picture' || file) && !busy;
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      title="New map"
      description="Maps are pictures you bring. Everything you put on one is kept with this world; the picture goes with it."
      width={520}
      onSubmit={async () => {
        if (!ready) return;
        setBusy(true);
        setProblem('');
        try {
          if (source === 'space') {
            const made = await newSpaceMap({ worldId: ow.world.id, name: name.trim(), kind: spaceKind, ...(spaceKind === 'galaxy' ? { span, galaxy: { shape: galaxyShape }, systems } : { star: starKind, starName: name.trim() }), by: me.id });
            skyNext(made.id);
            onOpenChange(false);
            openMap(made.id);
            return;
          }
          if (source === 'building') {
            const made = await newBuilding({ worldId: ow.world.id, name: name.trim(), choices: buildingStart === 'generate' ? building : null, by: me.id });
            if (buildingStart === 'empty') floorNext(made.id);
            onOpenChange(false);
            openMap(made.id);
            return;
          }
          if (source === 'city') {
            const made = await newCityMap({ worldId: ow.world.id, name: name.trim(), choices: cityStart === 'generate' ? { ...C.choicesForGenre(ow.world.genre), size: citySize, water: cityWater, harbour: cityWater === 'coast' || cityWater === 'both' } : null, size: citySize, by: me.id });
            cityNext(made.id);
            onOpenChange(false);
            openMap(made.id);
            return;
          }
          if (source === 'paint') {
            const made = await newPaintedMap({ worldId: ow.world.id, name: name.trim(), size: paintSize, around: paintAround, by: me.id, land: paintStart === 'land' ? { ...DEFAULT_LAND, kind: landKind, iceCaps: paintSize === 'planet' } : null, ...(paintSize === 'planet' ? { roundKm } : {}) });
            paintNext(made.id);
            onOpenChange(false);
            openMap(made.id);
            return;
          }
          const sizes = { wide: [3000, 2000], square: [2400, 2400], tall: [2000, 3000] } as const;
          const [w, h] = sizes[shape];
          const blob = source === 'blank' ? await blankSheet(w, h) : file!;
          const pic = await mapPicture(blob, M.MAP_LIMITS.side, M.MAP_LIMITS.thumb);
          const fileId = await putWorldFile(ow.world.id, pic.blob);
          const now = new Date().toISOString();
          const map = M.newMap({ id: M.mapId('map'), worldId: ow.world.id, name: name.trim(), picture: { fileId, width: pic.width, height: pic.height, type: pic.blob.type }, thumb: pic.thumb, by: me.id, at: now });
          await saveMap(map);
          onOpenChange(false);
          openMap(map.id);
        } catch (e) {
          setProblem(errorText(e));
          setBusy(false);
        }
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel={busy ? 'Making it…' : 'Make the map'} disabled={!ready} />}
    >
      <FormField label="Name" wide>
        <TextInput autoFocus value={name} maxLength={M.MAP_LIMITS.name} placeholder="The Known Coast" onChange={(e) => setName(e.target.value)} />
      </FormField>
      <FormField label="Drawn on" wide>
        <SegmentedControl ariaLabel="Drawn on" size="small" value={source} onChange={setSource} options={[{ value: 'picture', label: 'Your picture', icon: <ImagePlus size={13} /> }, { value: 'blank', label: 'A blank sheet', icon: <ScrollText size={13} /> }, { value: 'paint', label: 'Paint it yourself', icon: <Brush size={13} /> }, { value: 'city', label: 'Build a city', icon: <Castle size={13} /> }, { value: 'building', label: 'A building', icon: <Home size={13} /> }, { value: 'space', label: 'Space', icon: <Sparkles size={13} /> }]} />
      </FormField>
      {source === 'building' && (
        <>
          <FormField label="Start" wide hint="Its floor plans generated for a theme, a kind of building and who lives there, then furnished (everything is yours to change); or an empty plan to draw by hand.">
            <SegmentedControl ariaLabel="How the building starts" size="small" value={buildingStart} onChange={setBuildingStart} options={[{ value: 'generate', label: 'Generate it', icon: <Dices size={13} /> }, { value: 'empty', label: 'Draw it by hand' }]} />
          </FormField>
          {buildingStart === 'generate' && (
            <>
              <FormField label="Theme" wide>
                <select className="crm-input crm-select" aria-label="Its theme" value={building.theme} onChange={(e) => {
                  const theme = e.target.value as F.FloorTheme;
                  const fits = (F.buildingKindOf(building.kind).themes as readonly string[]).includes(theme);
                  setBuilding({ ...building, theme, ...(fits ? {} : { kind: F.BUILDING_KINDS.find((b) => (b.themes as readonly string[]).includes(theme))!.id }) });
                }}>
                  {F.FLOOR_THEMES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Kind" wide>
                <select className="crm-input crm-select" aria-label="Kind of building" value={building.kind} onChange={(e) => setBuilding({ ...building, kind: e.target.value as F.BuildingKind })}>
                  {F.BUILDING_KINDS.filter((b) => (b.themes as readonly string[]).includes(building.theme)).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Who lives there" wide hint={F.SOCIAL_CLASSES.find((c) => c.id === building.class)?.says}>
                <SegmentedControl ariaLabel="Who lives there" size="small" value={building.class} onChange={(c) => setBuilding({ ...building, class: c })} options={F.SOCIAL_CLASSES.map((c) => ({ value: c.id, label: c.name }))} />
              </FormField>
              <FormField label="Storeys" wide hint="Each storey is a map of its own; their stairs lead into each other.">
                <div className="world-map__row">
                  <select className="crm-input crm-select" aria-label="Storeys above the ground" value={building.upper} onChange={(e) => setBuilding({ ...building, upper: Number(e.target.value) })}>
                    {[0, 1, 2, 3].map((n) => (
                      <option key={n} value={n}>
                        {n === 0 ? 'The ground floor only' : `${n} above the ground floor`}
                      </option>
                    ))}
                  </select>
                  <label className="world-site__check">
                    <input type="checkbox" checked={building.cellar} onChange={() => setBuilding({ ...building, cellar: !building.cellar })} /> A cellar
                  </label>
                </div>
              </FormField>
              <FormField label="Size" wide>
                <div className="world-map__row">
                  <SegmentedControl ariaLabel="How big" size="small" value={building.size} onChange={(size) => setBuilding({ ...building, size })} options={F.BUILDING_SIZES.map((s) => ({ value: s.id, label: s.name }))} />
                  <label className="world-site__check">
                    <input type="checkbox" checked={building.furnish} onChange={() => setBuilding({ ...building, furnish: !building.furnish })} /> Furnished
                  </label>
                  <label className="world-site__check">
                    <input type="checkbox" checked={building.people} onChange={() => setBuilding({ ...building, people: !building.people })} /> People
                  </label>
                </div>
              </FormField>
            </>
          )}
        </>
      )}
      {source === 'space' && (
        <>
          <FormField label="A map of" wide hint={spaceKind === 'galaxy' ? 'LiferOS draws the galaxy, its stars and nebulae; star systems are pins joined by hyperlanes, and each can lead into its own system map.' : 'A star with its worlds, moons, belts and stations on their orbits, generated from the star and changed as you like; each world can lead into its own painted map.'}>
            <SegmentedControl ariaLabel="A map of" size="small" value={spaceKind} onChange={setSpaceKind} options={[{ value: 'galaxy', label: 'A galaxy or universe' }, { value: 'system', label: 'A star system' }]} />
          </FormField>
          {spaceKind === 'galaxy' ? (
            <>
              <FormField label="It spans" wide hint="Its scale, for lengths, measuring and journeys in light-years.">
                <select className="crm-input crm-select" aria-label="What the map spans" value={span} onChange={(e) => {
                  const s = e.target.value as SP.SkySpan;
                  setSpan(s);
                  setGalaxyShape(s === 'universe' ? 'galaxies' : s === 'galaxy' ? 'spiral' : 'none');
                }}>
                  {SP.SKY_SPANS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.across.toLocaleString('en-GB')} light-years)
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Its shape" wide>
                <select className="crm-input crm-select" aria-label="The galaxy’s shape" value={galaxyShape} onChange={(e) => setGalaxyShape(e.target.value as SP.GalaxyShape)}>
                  {SP.GALAXY_SHAPES.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Star systems" wide hint="Scattered where its stars are, named, and joined by hyperlanes. None to put them down yourself.">
                <SegmentedControl ariaLabel="How many star systems" size="small" value={String(systems)} onChange={(v) => setSystems(Number(v))} options={[{ value: '0', label: 'None' }, { value: '15', label: '15' }, { value: '40', label: '40' }, { value: '100', label: '100' }]} />
              </FormField>
            </>
          ) : (
            <FormField label="Its star" wide>
              <select className="crm-input crm-select" aria-label="Its star" value={starKind} onChange={(e) => setStarKind(e.target.value as SP.StarKind)}>
                {SP.STAR_KINDS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </FormField>
          )}
        </>
      )}
      {source === 'city' && (
        <>
          <FormField label="Start" wide hint="A city generated from a few choices (then everything is yours to change, and Again gives another), or an empty plan to build by hand.">
            <SegmentedControl ariaLabel="How the city starts" size="small" value={cityStart} onChange={setCityStart} options={[{ value: 'generate', label: 'Generate one', icon: <Dices size={13} /> }, { value: 'empty', label: 'Build it by hand' }]} />
          </FormField>
          <FormField label="Size" wide hint={C.citySizeOf(citySize).says}>
            <select className="crm-input crm-select" aria-label="How big the city is" value={citySize} onChange={(e) => setCitySize(e.target.value as C.CitySize)}>
              {C.CITY_SIZES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </FormField>
          {cityStart === 'generate' && (
            <FormField label="Water" wide hint="Walls, a citadel, a temple quarter, a harbour, its shape and the seed are chosen in the city itself.">
              <SegmentedControl ariaLabel="Water" size="small" value={cityWater} onChange={setCityWater} options={C.CITY_WATERS.map((w) => ({ value: w.id, label: w.name }))} />
            </FormField>
          )}
        </>
      )}
      {source === 'city' || source === 'space' || source === 'building' ? null : source === 'paint' ? (
        <FormField label="Size" wide hint="Start with what surrounds the land, then paint land, terrain, heights and lines; LiferOS draws the map from them. Its scale is set from the size, and pins, regions and labels work as on any map.">
          <select className="crm-input crm-select" aria-label="How big the map is" value={paintSize} onChange={(e) => setPaintSize(e.target.value as PaintSizeId)}>
            {PAINT_SIZES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <span className="t-footnote">{PAINT_SIZES.find((s) => s.id === paintSize)?.says}</span>
          {paintSize === 'planet' && (
            <select className="crm-input crm-select" aria-label="How big round the planet is" value={roundKm} onChange={(e) => setRoundKm(Number(e.target.value))}>
              {PLANET_SIZES.map((p) => (
                <option key={p.id} value={p.km}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </FormField>
      ) : null}
      {source === 'paint' ? (
        <FormField label="Start with" wide hint="Land generated from a seed (then paint over it, and Generate the land gives another), or only what surrounds it, to paint from nothing.">
          <SegmentedControl ariaLabel="Start with" size="small" value={paintStart} onChange={setPaintStart} options={[{ value: 'land', label: 'Generated land' }, { value: 'empty', label: 'Just the surroundings' }]} />
          {paintStart === 'land' && (
            <select className="crm-input crm-select" aria-label="Kind of land" value={landKind} onChange={(e) => setLandKind(e.target.value as LandKind)}>
              {LAND_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </select>
          )}
        </FormField>
      ) : null}
      {source === 'city' || source === 'space' || source === 'building' ? null : source === 'paint' ? (
        <FormField label="Around the land" wide hint="What the land sits in. It can be changed while painting.">
          <select className="crm-input crm-select" aria-label="What surrounds the land" value={paintAround} onChange={(e) => setPaintAround(e.target.value)}>
            {AROUNDS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </FormField>
      ) : source === 'picture' ? (
        <div
          className="world-mapdrop"
          data-has={preview ? '' : undefined}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) e.preventDefault();
          }}
          onDrop={(e) => {
            e.preventDefault();
            choose(e.dataTransfer.files[0]);
          }}
        >
          {preview ? <img src={preview} alt="The map’s picture" /> : <span className="t-subheadline">Drop the picture here, or</span>}
          <button type="button" className="btn-modern-secondary" onClick={() => input.current?.click()}>
            <ImagePlus size={13} /> {preview ? 'Choose another' : 'Choose a picture'}
          </button>
          <input ref={input} type="file" accept="image/*" hidden aria-label="The map’s picture" onChange={(e) => choose(e.target.files?.[0] ?? undefined)} />
        </div>
      ) : (
        <FormField label="Shape" wide hint="Warm paper to draw regions, borders and lettering on; you can bring a picture later (⋯ → Change the picture) and everything is stretched to fit it.">
          <SegmentedControl ariaLabel="Shape" size="small" value={shape} onChange={setShape} options={[{ value: 'wide', label: 'Wide' }, { value: 'square', label: 'Square' }, { value: 'tall', label: 'Tall' }]} />
        </FormField>
      )}
      {problem && <p className="world-problem">{problem}</p>}
    </CrmDialog>
  );
};
