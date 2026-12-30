import React, { useEffect, useMemo, useState } from 'react';
import { ArchiveRestore, ArrowDown, ArrowUp, LogOut, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { CrmDialog, DialogButtons, FormField, SelectInput, TextArea, TextInput } from '../crm/forms';
import { SegmentedControl } from '../ui/SegmentedControl';
import { confirmAction } from '../../lib/confirm';
import { usePeople } from '../../lib/people';
import { LIMITS, newId, PROPERTY_KINDS, ROLES, TYPE_COLOR_VAR, TYPE_COLORS, TYPE_ICONS, type CardType, type PropertyDef, type PropertyKind, type World, type WorldRole } from '../../lib/worlds/model';
import { suggestedAliases } from '../../lib/worlds/names';
import { openCardPage, openWorld } from '../../lib/worlds/nav';
import { GENRES } from '../../lib/worlds/starters';
import { createWorld, deleteCardForever, deleteWorld, leaveWorld, saveCard, saveWorld, shareWorld, useWorlds } from '../../lib/worlds/store';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { CardFace, TypeGlyph } from './WorldIcon';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---- A new world ----------------------------------------------------------------------------------------------------

export const NewWorldDialog: React.FC<{ open: boolean; onOpenChange: (open: boolean) => void }> = ({ open, onOpenChange }) => {
  const [name, setName] = useState('');
  const [genre, setGenre] = useState('fantasy');
  const [description, setDescription] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (open) {
      setName('');
      setDescription('');
      setProblem('');
    }
  }, [open]);
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New world"
      description="It starts with card types for its genre; change them any time in World settings."
      onSubmit={async () => {
        if (!name.trim()) return;
        try {
          const w = await createWorld({ name, genre, description });
          openWorld(w.id);
          onOpenChange(false);
        } catch (e) {
          setProblem(errorText(e));
        }
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Make the world" disabled={!name.trim()} />}
    >
      <FormField label="Name" wide required>
        <TextInput autoFocus value={name} maxLength={LIMITS.name} onChange={(e) => setName(e.target.value)} placeholder="The Shattered Coast" />
      </FormField>
      <FormField label="What kind of world" wide>
        <SelectInput value={genre} onChange={setGenre} choices={GENRES.map((g) => ({ value: g.id, label: g.label }))} />
      </FormField>
      <FormField label="In a line" wide hint="Shown on the world’s home.">
        <TextInput value={description} maxLength={LIMITS.description} onChange={(e) => setDescription(e.target.value)} placeholder="A drowned coastline of stilt cities and smugglers" />
      </FormField>
      {problem && <p className="world-problem" data-wide="">{problem}</p>}
    </CrmDialog>
  );
};

// ---- A new card -----------------------------------------------------------------------------------------------------

export const NewCardDialog: React.FC<{ open: boolean; onOpenChange: (open: boolean) => void; ow: OpenWorld; initialName?: string; initialType?: string; parentId?: string }> = ({ open, onOpenChange, ow, initialName = '', initialType, parentId }) => {
  const [name, setName] = useState(initialName);
  const [typeId, setTypeId] = useState(initialType ?? ow.world.types[0]?.id ?? '');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (open) {
      setName(initialName);
      setTypeId(initialType ?? lastType(ow.world.id) ?? ow.world.types[0]?.id ?? '');
      setProblem('');
    }
  }, [open, initialName, initialType, ow.world.id, ow.world.types]);
  const type = ow.world.types.find((t) => t.id === typeId);
  const duplicate = ow.cards.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New card"
      width={460}
      onSubmit={async () => {
        if (!name.trim() || !type) return;
        try {
          const isPerson = type.icon === 'user' || /character|person|people/i.test(type.name);
          const card = await saveCard({ worldId: ow.world.id, name, typeId: type.id, html: type.template ?? '', aliases: suggestedAliases(name.trim(), isPerson), values: {}, ...(parentId ? { parentId } : {}) });
          rememberType(ow.world.id, type.id);
          onOpenChange(false);
          openCardPage(card.id);
        } catch (e) {
          setProblem(errorText(e));
        }
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Make the card" disabled={!name.trim() || !type} />}
    >
      <FormField label="Name" wide required hint={duplicate ? `There’s already a card called ${duplicate.name}. You can still make another.` : 'Its type’s template fills in the rest.'}>
        <TextInput autoFocus value={name} maxLength={LIMITS.name} onChange={(e) => setName(e.target.value)} placeholder="Mira Vell" />
      </FormField>
      <div className="crm-form__field" data-wide="">
        <span className="crm-form__label">Type</span>
        <div className="world-typepick" role="radiogroup" aria-label="Type">
          {ow.world.types.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={t.id === typeId} className="world-typepick__item" style={{ ['--world-tone' as string]: TYPE_COLOR_VAR[t.color], marginLeft: t.parentId ? 14 : 0 }} onClick={() => setTypeId(t.id)}>
              <TypeGlyph icon={t.icon} size={13} />
              {t.name}
            </button>
          ))}
        </div>
      </div>
      {problem && <p className="world-problem" data-wide="">{problem}</p>}
    </CrmDialog>
  );
};

const typeKey = (worldId: string) => `liferos.worlds.lastType.${worldId}`;
const lastType = (worldId: string) => {
  try {
    return localStorage.getItem(typeKey(worldId)) ?? undefined;
  } catch {
    return undefined;
  }
};
const rememberType = (worldId: string, typeId: string) => {
  try {
    localStorage.setItem(typeKey(worldId), typeId);
  } catch {
    // not remembered
  }
};

// ---- World settings -------------------------------------------------------------------------------------------------

type SettingsTab = 'general' | 'types' | 'people' | 'archive';

export const WorldSettingsDialog: React.FC<{ open: boolean; onOpenChange: (open: boolean) => void; ow: OpenWorld; personId: string; tab?: SettingsTab }> = ({ open, onOpenChange, ow, personId, tab: firstTab = 'general' }) => {
  const [tab, setTab] = useState<SettingsTab>(firstTab);
  useEffect(() => {
    if (open) setTab(firstTab);
  }, [open, firstTab]);
  return (
    <CrmDialog open={open} onOpenChange={onOpenChange} title="World settings" width={720} footer={<button type="button" className="btn-modern-primary" onClick={() => onOpenChange(false)}>Done</button>}>
      <div data-wide="" style={{ marginBottom: '0.25rem' }}>
        <SegmentedControl<SettingsTab>
          ariaLabel="Settings"
          size="small"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'general', label: 'General' },
            { value: 'types', label: 'Card types' },
            { value: 'people', label: 'People' },
            { value: 'archive', label: 'Archive', badge: ow.archived.length ? <span className="crm-tabs__count">{ow.archived.length}</span> : undefined },
          ]}
        />
      </div>
      <div data-wide="">
        {tab === 'general' && <GeneralTab ow={ow} personId={personId} onClose={() => onOpenChange(false)} />}
        {tab === 'types' && <TypesTab ow={ow} />}
        {tab === 'people' && <PeopleTab ow={ow} personId={personId} />}
        {tab === 'archive' && <ArchiveTab ow={ow} />}
      </div>
    </CrmDialog>
  );
};

const GeneralTab: React.FC<{ ow: OpenWorld; personId: string; onClose: () => void }> = ({ ow, personId, onClose }) => {
  const { world, canEdit } = ow;
  const [name, setName] = useState(world.name);
  const [description, setDescription] = useState(world.description);
  const [hue, setHue] = useState(world.hue);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    setName(world.name);
    setDescription(world.description);
    setHue(world.hue);
  }, [world.id, world.name, world.description, world.hue]);
  const save = async (patch: Partial<World>) => {
    try {
      setProblem('');
      await saveWorld({ ...world, ...patch });
    } catch (e) {
      setProblem(errorText(e));
    }
  };
  const isOwner = world.ownerId === personId;
  return (
    <div className="crm-form">
      <FormField label="Name" wide>
        <TextInput value={name} disabled={!canEdit} maxLength={LIMITS.name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== world.name && save({ name })} />
      </FormField>
      <FormField label="In a line" wide>
        <TextInput value={description} disabled={!canEdit} maxLength={LIMITS.description} onChange={(e) => setDescription(e.target.value)} onBlur={() => description !== world.description && save({ description })} />
      </FormField>
      <FormField label="Its colour" wide hint="The world’s cover and its tile in the switcher.">
        <span className="world-hue">
          <input type="range" min={0} max={359} value={hue} disabled={!canEdit} aria-label="Hue" onChange={(e) => setHue(Number(e.target.value))} onPointerUp={() => hue !== world.hue && save({ hue })} onKeyUp={() => hue !== world.hue && save({ hue })} />
          <span className="world-hue__swatch" style={{ background: `hsl(${hue} 45% 22%)` }} />
        </span>
      </FormField>
      {problem && <p className="world-problem" data-wide="">{problem}</p>}
      <div data-wide="" className="world-danger">
        {isOwner ? (
          <button
            type="button"
            className="btn-modern-secondary world-danger__btn"
            onClick={async () => {
              const ok = await confirmAction({ title: `Delete ${world.name}?`, description: `Its ${ow.all.length} card${ow.all.length === 1 ? '' : 's'} go too, for everyone it’s shared with. This can’t be undone.`, confirmLabel: 'Delete world', destructive: true });
              if (!ok) return;
              try {
                await deleteWorld(world.id);
                onClose();
              } catch (e) {
                setProblem(errorText(e));
              }
            }}
          >
            <Trash2 size={13} /> Delete this world
          </button>
        ) : (
          <button
            type="button"
            className="btn-modern-secondary world-danger__btn"
            onClick={async () => {
              const ok = await confirmAction({ title: `Leave ${world.name}?`, description: 'You won’t see it any more until its owner shares it with you again.', confirmLabel: 'Leave world' });
              if (!ok) return;
              try {
                await leaveWorld(world.id);
                onClose();
              } catch (e) {
                setProblem(errorText(e));
              }
            }}
          >
            <LogOut size={13} /> Leave this world
          </button>
        )}
      </div>
    </div>
  );
};

/** A template as plain lines ("# Heading" lines are headings), to and from the HTML a card starts with. */
const templateToLines = (html = '') =>
  html
    .replace(/<h[1-6][^>]*>(.*?)<\/h[1-6]>/gi, '# $1\n')
    .replace(/<p[^>]*>(.*?)<\/p>/gi, '$1\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const linesToTemplate = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (l.startsWith('#') ? `<h3>${esc(l.replace(/^#+\s*/, ''))}</h3>` : `<p>${esc(l)}</p>`))
    .join('');

const KIND_LABELS: Record<PropertyKind, string> = { text: 'Text', number: 'Number', date: 'Date', choice: 'Choice', reference: 'Other cards' };

const TypesTab: React.FC<{ ow: OpenWorld }> = ({ ow }) => {
  const { world, canEdit } = ow;
  const [selected, setSelected] = useState<string>(world.types[0]?.id ?? '');
  const [problem, setProblem] = useState('');
  const type = world.types.find((t) => t.id === selected) ?? world.types[0];
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of ow.all) m.set(c.typeId, (m.get(c.typeId) ?? 0) + 1);
    return m;
  }, [ow.all]);

  const saveTypes = async (types: CardType[]) => {
    try {
      setProblem('');
      await saveWorld({ ...world, types });
    } catch (e) {
      setProblem(errorText(e));
    }
  };
  const patchType = (patch: Partial<CardType>) => type && saveTypes(world.types.map((t) => (t.id === type.id ? { ...t, ...patch } : t)));
  const patchProp = (id: string, patch: Partial<PropertyDef>) => type && patchType({ properties: type.properties.map((p) => (p.id === id ? { ...p, ...patch } : p)) });

  const addType = () => {
    const t: CardType = { id: newId('t'), name: 'New type', plural: 'New types', icon: 'sparkles', color: 'grey', properties: [] };
    void saveTypes([...world.types, t]);
    setSelected(t.id);
  };
  const removeType = async () => {
    if (!type) return;
    const used = counts.get(type.id) ?? 0;
    if (used) {
      setProblem(`${used} card${used === 1 ? ' is' : 's are'} ${type.name}. Give ${used === 1 ? 'it' : 'them'} another type first.`);
      return;
    }
    if (!(await confirmAction({ title: `Delete the type ${type.name}?`, description: 'Its subtypes move up a level.', confirmLabel: 'Delete type', destructive: true }))) return;
    void saveTypes(world.types.filter((t) => t.id !== type.id).map((t) => (t.parentId === type.id ? { ...t, parentId: type.parentId } : t)));
    setSelected(world.types.find((t) => t.id !== type.id)?.id ?? '');
  };
  const move = (dir: -1 | 1) => {
    if (!type) return;
    const i = world.types.findIndex((t) => t.id === type.id);
    const j = i + dir;
    if (j < 0 || j >= world.types.length) return;
    const next = [...world.types];
    [next[i], next[j]] = [next[j]!, next[i]!];
    void saveTypes(next);
  };

  return (
    <div className="world-types">
      <div className="world-types__list" role="listbox" aria-label="Card types">
        {world.types.map((t) => (
          <button key={t.id} type="button" role="option" aria-selected={t.id === type?.id} className="world-types__row" style={{ ['--world-tone' as string]: TYPE_COLOR_VAR[t.color], paddingLeft: t.parentId ? 22 : 8 }} onClick={() => setSelected(t.id)}>
            <TypeGlyph icon={t.icon} size={13} />
            <span className="world-types__name">{t.name}</span>
            <span className="t-footnote">{counts.get(t.id) ?? 0}</span>
          </button>
        ))}
        {canEdit && (
          <button type="button" className="btn-modern-ghost" onClick={addType} style={{ justifyContent: 'flex-start' }}>
            <Plus size={13} /> New type
          </button>
        )}
      </div>
      {type && (
        <fieldset className="world-types__edit" disabled={!canEdit} key={type.id}>
          <div className="crm-form">
            <FormField label="Name">
              <TextInput defaultValue={type.name} maxLength={40} onBlur={(e) => e.target.value.trim() && e.target.value !== type.name && patchType({ name: e.target.value.trim() })} />
            </FormField>
            <FormField label="Many of them">
              <TextInput defaultValue={type.plural} maxLength={40} onBlur={(e) => e.target.value.trim() && e.target.value !== type.plural && patchType({ plural: e.target.value.trim() })} />
            </FormField>
            <FormField label="Part of" hint="A subtype has its parent’s properties too.">
              <SelectInput value={type.parentId ?? ''} onChange={(v) => patchType({ parentId: v || undefined })} placeholder="No parent: a type of its own" choices={world.types.filter((t) => t.id !== type.id && t.parentId !== type.id).map((t) => ({ value: t.id, label: t.name }))} />
            </FormField>
            <div className="crm-form__field">
              <span className="crm-form__label">Colour</span>
              <div className="world-swatches" role="radiogroup" aria-label="Colour">
                {TYPE_COLORS.map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={type.color === c} aria-label={c} title={c} className="world-swatch" style={{ background: TYPE_COLOR_VAR[c] }} onClick={() => patchType({ color: c })} />
                ))}
              </div>
            </div>
            <div className="crm-form__field" data-wide="">
              <span className="crm-form__label">Icon</span>
              <div className="world-icons" role="radiogroup" aria-label="Icon">
                {TYPE_ICONS.map((icon) => (
                  <button key={icon} type="button" role="radio" aria-checked={type.icon === icon} aria-label={icon} title={icon} className="crm-icon-choice" data-active={type.icon === icon ? '' : undefined} onClick={() => patchType({ icon })}>
                    <TypeGlyph icon={icon} size={15} />
                  </button>
                ))}
              </div>
            </div>
            <div className="crm-form__field" data-wide="">
              <span className="crm-form__label">Properties</span>
              <div className="world-props">
                {type.properties.map((p) => (
                  <div key={p.id} className="world-props__row">
                    <TextInput defaultValue={p.name} aria-label="Property name" maxLength={60} onBlur={(e) => e.target.value.trim() && e.target.value !== p.name && patchProp(p.id, { name: e.target.value.trim() })} />
                    <SelectInput aria-label="Kind" value={p.kind} onChange={(v) => patchProp(p.id, { kind: v as PropertyKind, ...(v === 'choice' && !p.options ? { options: [] } : {}) })} choices={PROPERTY_KINDS.map((k) => ({ value: k, label: KIND_LABELS[k] }))} />
                    {p.kind === 'reference' && (
                      <SelectInput aria-label="Which cards" value={p.refType ?? ''} onChange={(v) => patchProp(p.id, { refType: v || undefined })} placeholder="Any card" choices={world.types.filter((t) => !t.parentId).map((t) => ({ value: t.id, label: t.plural }))} />
                    )}
                    {p.kind === 'choice' && (
                      <TextInput defaultValue={(p.options ?? []).join(', ')} aria-label="Options, separated by commas" placeholder="Options, with commas" onBlur={(e) => patchProp(p.id, { options: e.target.value.split(',').map((o) => o.trim()).filter(Boolean) })} />
                    )}
                    {(p.kind === 'reference' || p.kind === 'choice') && (
                      <label className="world-props__many">
                        <input type="checkbox" checked={!!p.many} onChange={(e) => patchProp(p.id, { many: e.target.checked || undefined })} /> several
                      </label>
                    )}
                    <button type="button" className="icon-btn" aria-label={`Remove ${p.name}`} onClick={() => patchType({ properties: type.properties.filter((x) => x.id !== p.id) })}>
                      <X size={13} />
                    </button>
                  </div>
                ))}
                <button type="button" className="btn-modern-ghost" style={{ justifySelf: 'start' }} onClick={() => patchType({ properties: [...type.properties, { id: newId('p'), name: 'New property', kind: 'text' }] })}>
                  <Plus size={13} /> Property
                </button>
                <p className="t-footnote" style={{ margin: 0 }}>Every {type.name.toLowerCase()} card shows these, the ones it has already too. Values typed in stay when a property is renamed.</p>
              </div>
            </div>
            <FormField label="A new card starts with" wide hint="One line per paragraph; a line starting with # is a heading.">
              <TextArea defaultValue={templateToLines(type.template)} rows={5} onBlur={(e) => patchType({ template: linesToTemplate(e.target.value) || undefined })} />
            </FormField>
            <div data-wide="" className="row" style={{ display: 'flex', gap: '0.4rem' }}>
              <button type="button" className="btn-modern-secondary" onClick={() => move(-1)} aria-label="Move up">
                <ArrowUp size={13} />
              </button>
              <button type="button" className="btn-modern-secondary" onClick={() => move(1)} aria-label="Move down">
                <ArrowDown size={13} />
              </button>
              <span style={{ flex: 1 }} />
              <button type="button" className="btn-modern-secondary world-danger__btn" onClick={removeType}>
                <Trash2 size={13} /> Delete type
              </button>
            </div>
          </div>
        </fieldset>
      )}
      {problem && <p className="world-problem">{problem}</p>}
    </div>
  );
};

const ROLE_LABELS: Record<WorldRole, string> = { viewer: 'Can view', editor: 'Can edit', admin: 'Can edit and share' };

const PeopleTab: React.FC<{ ow: OpenWorld; personId: string }> = ({ ow, personId }) => {
  const { people, mode } = usePeople();
  const online = useWorlds((s) => s.online && !s.onlineMissing);
  const { world, canShare } = ow;
  const [problem, setProblem] = useState('');
  const owner = people.find((p) => p.id === world.ownerId);
  const others = people.filter((p) => p.id !== world.ownerId && !world.members.some((m) => m.personId === p.id));
  const save = async (members: World['members']) => {
    try {
      setProblem('');
      await shareWorld(world.id, members);
    } catch (e) {
      setProblem(errorText(e));
    }
  };
  if (mode !== 'online' || !online) {
    return <p className="t-callout muted">Sharing a world needs LiferOS online (Settings → Online setup){mode === 'online' ? ', with its latest setup run' : ''}. On this computer, each profile has its own worlds.</p>;
  }
  return (
    <div className="world-people">
      <div className="world-people__row">
        <span className="person-avatar" data-person={world.ownerId}>{owner?.avatar ?? '?'}</span>
        <span className="world-people__name">{owner?.name ?? 'Someone'}{world.ownerId === personId ? ' (you)' : ''}</span>
        <span className="t-subheadline">Owner</span>
      </div>
      {world.members.map((m) => {
        const p = people.find((x) => x.id === m.personId);
        return (
          <div key={m.personId} className="world-people__row">
            <span className="person-avatar" data-person={m.personId}>{p?.avatar ?? '?'}</span>
            <span className="world-people__name">{p?.name ?? 'Someone who left'}{m.personId === personId ? ' (you)' : ''}</span>
            <SelectInput aria-label={`What ${p?.name ?? 'they'} may do`} disabled={!canShare} value={m.role} onChange={(v) => save(world.members.map((x) => (x.personId === m.personId ? { ...x, role: v as WorldRole } : x)))} choices={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))} />
            {canShare && (
              <button type="button" className="icon-btn" aria-label={`Stop sharing with ${p?.name ?? 'them'}`} onClick={() => save(world.members.filter((x) => x.personId !== m.personId))}>
                <X size={13} />
              </button>
            )}
          </div>
        );
      })}
      {canShare && others.length > 0 && (
        <div className="world-people__add">
          {others.map((p) => (
            <button key={p.id} type="button" className="btn-modern-secondary" onClick={() => save([...world.members, { personId: p.id, role: 'editor' }])}>
              <UserPlus size={13} /> Share with {p.name}
            </button>
          ))}
        </div>
      )}
      {!canShare && <p className="t-footnote">Only the owner and the people they let share can change who’s in this world.</p>}
      {problem && <p className="world-problem">{problem}</p>}
    </div>
  );
};

const ArchiveTab: React.FC<{ ow: OpenWorld }> = ({ ow }) => {
  const [problem, setProblem] = useState('');
  if (!ow.archived.length) return <p className="t-callout muted">Archived cards wait here, out of the world, until you bring them back or delete them for good.</p>;
  return (
    <div className="world-people">
      {ow.archived.map((c) => {
        const type = ow.world.types.find((t) => t.id === c.typeId);
        return (
          <div key={c.id} className="world-people__row">
            <CardFace card={c} type={type} size={24} />
            <span className="world-people__name">{c.name}</span>
            <span className="t-subheadline">{type?.name}</span>
            {ow.canEdit && (
              <>
                <button
                  type="button"
                  className="btn-modern-secondary"
                  onClick={() =>
                    saveCard({ ...c, archived: false })
                      .then(() => setProblem(''))
                      .catch((e) => setProblem(errorText(e)))
                  }
                >
                  <ArchiveRestore size={13} /> Bring back
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Delete ${c.name} for good`}
                  onClick={async () => {
                    if (!(await confirmAction({ title: `Delete ${c.name} for good?`, description: 'It can’t be brought back.', confirmLabel: 'Delete', destructive: true }))) return;
                    deleteCardForever(c.id).catch((e) => setProblem(errorText(e)));
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </>
            )}
          </div>
        );
      })}
      {problem && <p className="world-problem">{problem}</p>}
    </div>
  );
};
