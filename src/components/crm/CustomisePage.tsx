import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, EyeOff, Plus, Trash2, X } from 'lucide-react';
import type { AssignmentRule, CrmRecordType, CustomFieldDef, CustomFieldKind, ReplyTargets, StatusColor, StatusOption, StatusOutcome, WorkingDay } from '../../types/crm';
import {
  canCustomiseSpace,
  canEditSpace,
  customFieldUse,
  deleteCustomField,
  moveCustomField,
  newId,
  nowIso,
  saveAssignmentRules,
  saveCustomField,
  saveLayout,
  saveReplyTargets,
  saveSpaceList,
  saveStatuses,
  useCrmState,
} from '../../lib/crm/store';
import { defaultReplyTargets, replyState } from '../../lib/crm/replies';
import { weekStartDay, weekdayNames } from '../../lib/region';
import { FilterEditor } from './ViewControls';
import { displayValue } from '../../lib/crm/display';
import { operatorsFor } from '../../lib/crm/query';
import { CUSTOM_KINDS, PANEL_SECTIONS, RECORD_TYPES, customFieldsOf, fieldOf, panelSections, placeableFields, recordTypesFor, spaceKind, statusesOf } from '../../lib/crm/schema';
import type { CustomiseSection } from '../../lib/crm/route';
import { confirmAction } from '../../lib/confirm';
import { SegmentedControl } from '../ui/SegmentedControl';
import { CrmDialog, DialogButtons, FormField, SelectInput, TextInput } from './forms';
import { CUSTOMISE_ICON } from './icons';
import { useCrm } from './CrmContext';
import './customise.css';

/**
 * Customise (Frappe's Customize and Settings): how a space is set up, for its
 * owner and admins, because it changes the space for everyone in it. Fields
 * the space adds to its records, and its lists (stages, sources, industries,
 * lost reasons). Each part saves when it's saved, so renames and moves happen
 * together, after asking.
 */

const SECTIONS: { id: CustomiseSection; label: string }[] = [
  { id: 'fields', label: 'Fields' },
  { id: 'lists', label: 'Lists' },
  { id: 'layouts', label: 'Layouts' },
  { id: 'assignment', label: 'Assignment' },
  { id: 'replies', label: 'Reply targets' },
];

export const CustomisePage: React.FC<{ section?: CustomiseSection }> = ({ section = 'fields' }) => {
  const { space, personId, navigate } = useCrm();
  const allowed = canCustomiseSpace(space, personId);
  return (
    <div className="crm-view">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <span className="crm-breadcrumbs__root" data-static="">
            <span aria-hidden="true">{CUSTOMISE_ICON}</span>
            Customise
          </span>
          <span className="crm-breadcrumbs__count">{space.name}</span>
        </nav>
      </header>
      <div className="crm-tabs crm-custom__tabs" role="tablist">
        {SECTIONS.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={section === s.id} className="crm-tabs__tab" onClick={() => navigate({ page: 'customise', section: s.id })}>
            {s.label}
          </button>
        ))}
      </div>
      <div className="crm-view__body crm-view__body--padded crm-custom">
        {!allowed ? (
          <p className="crm-empty-inline">Only the owner of this space and its admins can change how it’s set up.</p>
        ) : section === 'lists' ? (
          <ListsSection />
        ) : section === 'layouts' ? (
          <LayoutsSection />
        ) : section === 'assignment' ? (
          <AssignmentSection />
        ) : section === 'replies' ? (
          <RepliesSection />
        ) : (
          <FieldsSection />
        )}
      </div>
    </div>
  );
};

// ---- Fields ------------------------------------------------------------------------

const KIND_LABEL = Object.fromEntries(CUSTOM_KINDS.map((k) => [k.kind, k.label])) as Record<CustomFieldKind, string>;

function useRecordTypeChoice(): [CrmRecordType, (type: CrmRecordType) => void, CrmRecordType[]] {
  const { space } = useCrm();
  const types = recordTypesFor(space);
  const [type, setType] = useState<CrmRecordType>(types[0]!);
  useEffect(() => {
    if (!types.includes(type)) setType(types[0]!);
  }, [types, type]);
  return [type, setType, types];
}

const FieldsSection: React.FC = () => {
  const { space, personId } = useCrm();
  const crm = useCrmState();
  const [type, setType, types] = useRecordTypeChoice();
  const [editing, setEditing] = useState<CustomFieldDef | 'new' | null>(null);
  const fields = customFieldsOf(space, type);
  const builtIn = RECORD_TYPES[type].fields.filter((f) => !['name', 'createdAt', 'updatedAt'].includes(f.key));
  const label = RECORD_TYPES[type].label.toLowerCase();

  const remove = async (field: CustomFieldDef) => {
    const used = customFieldUse(crm, space.id, field);
    const ok = await confirmAction({
      title: `Delete the field “${field.label}”?`,
      description: used
        ? `${used} ${used === 1 ? label : RECORD_TYPES[type].pluralLabel.toLowerCase()} ${used === 1 ? 'has' : 'have'} something in it, which is deleted too. Views that use it stop using it.`
        : 'Nothing has been filled in yet. Views that use it stop using it.',
      confirmLabel: 'Delete Field',
    });
    if (ok) deleteCustomField(personId, space.id, field.id);
  };

  return (
    <div className="crm-custom__section">
      <div className="crm-custom__bar">
        <SegmentedControl
          ariaLabel="Record type"
          value={type}
          onChange={(v) => setType(v as CrmRecordType)}
          options={types.map((t) => ({ value: t, label: RECORD_TYPES[t].pluralLabel }))}
        />
        <button type="button" className="btn-modern-primary" onClick={() => setEditing('new')}>
          <Plus size={14} /> Add a field
        </button>
      </div>
      <section className="crm-custom__card" aria-label={`Your fields for ${RECORD_TYPES[type].pluralLabel.toLowerCase()}`}>
        <h3 className="crm-custom__title">This space’s fields</h3>
        {fields.length === 0 ? (
          <p className="crm-custom__note">
            None yet. Add fields for what you keep track of about your {RECORD_TYPES[type].pluralLabel.toLowerCase()}: they show on each {label}, and you can use them in lists, filters and groups.
          </p>
        ) : (
          <ol className="crm-custom__rows">
            {fields.map((field, i) => (
              <li key={field.id} className="crm-custom__row">
                <span className="crm-custom__name">{field.label}</span>
                <span className="crm-custom__kind">{KIND_LABEL[field.kind]}</span>
                {field.kind === 'choice' && <span className="crm-custom__detail">{(field.choices ?? []).join(', ')}</span>}
                {field.kind === 'record' && <span className="crm-custom__detail">{RECORD_TYPES[field.linkTo ?? 'contact'].label}</span>}
                {field.onAdd && <span className="crm-custom__chip">Asked when adding</span>}
                <span className="crm-custom__actions">
                  <button type="button" className="crm-icon-btn" onClick={() => moveCustomField(personId, space.id, field.id, -1)} disabled={i === 0} aria-label={`Move “${field.label}” up`}>
                    <ArrowUp size={13} />
                  </button>
                  <button type="button" className="crm-icon-btn" onClick={() => moveCustomField(personId, space.id, field.id, 1)} disabled={i === fields.length - 1} aria-label={`Move “${field.label}” down`}>
                    <ArrowDown size={13} />
                  </button>
                  <button type="button" className="btn-modern-ghost" onClick={() => setEditing(field)}>
                    Edit
                  </button>
                  <button type="button" className="crm-icon-btn" onClick={() => void remove(field)} aria-label={`Delete “${field.label}”`} title="Delete">
                    <Trash2 size={13} />
                  </button>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
      <section className="crm-custom__card" aria-label="Built-in fields">
        <h3 className="crm-custom__title">Built in</h3>
        <p className="crm-custom__note">{builtIn.map((f) => f.label).join(', ')}</p>
      </section>
      {editing && <FieldDialog type={type} field={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
};

/** Adding or changing a field. Its kind is chosen once (the values filled in depend on it). */
const FieldDialog: React.FC<{ type: CrmRecordType; field: CustomFieldDef | null; onClose: () => void }> = ({ type, field, onClose }) => {
  const { space, personId } = useCrm();
  const [label, setLabel] = useState(field?.label ?? '');
  const [kind, setKind] = useState<CustomFieldKind>(field?.kind ?? 'text');
  const [choices, setChoices] = useState<ListRow[]>(() => rowsOf(field?.choices ?? []));
  const [linkTo, setLinkTo] = useState<CrmRecordType>(field?.linkTo ?? 'contact');
  const [onAdd, setOnAdd] = useState(field?.onAdd ?? false);
  const taken = customFieldsOf(space, type).some((f) => f.id !== field?.id && f.label.trim().toLowerCase() === label.trim().toLowerCase()) || RECORD_TYPES[type].fields.some((f) => f.label.toLowerCase() === label.trim().toLowerCase());
  const valid = label.trim() !== '' && !taken && (kind !== 'choice' || choices.some((c) => c.value.trim()));

  const submit = () => {
    if (!valid) return;
    const saved: CustomFieldDef = {
      id: field?.id ?? newId('field').slice(0, 20),
      type,
      label: label.trim(),
      kind,
      ...(kind === 'choice' ? { choices: choices.map((c) => c.value) } : {}),
      ...(kind === 'record' ? { linkTo } : {}),
      ...(onAdd ? { onAdd: true } : {}),
      createdAt: field?.createdAt ?? nowIso(),
    };
    saveCustomField(personId, space.id, saved, renamesOf(choices));
    onClose();
  };

  return (
    <CrmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={field ? `Change “${field.label}”` : `A new field for ${RECORD_TYPES[type].pluralLabel.toLowerCase()}`}
      description={field ? undefined : 'It shows on each record of this kind in this space, and in lists, filters and groups.'}
      onSubmit={submit}
      width={520}
      footer={<DialogButtons onCancel={onClose} submitLabel={field ? 'Save' : 'Add Field'} disabled={!valid} />}
    >
      <FormField label="Name" required hint={taken ? 'There’s a field with this name already.' : undefined}>
        <TextInput autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Contract end, Budget, Referred by" />
      </FormField>
      <FormField label="Kind" hint={field ? 'The kind stays as it was made, so what’s filled in keeps fitting.' : CUSTOM_KINDS.find((k) => k.kind === kind)?.hint}>
        <SelectInput value={kind} onChange={(v) => setKind(v as CustomFieldKind)} choices={CUSTOM_KINDS.map((k) => ({ value: k.kind, label: k.label }))} disabled={Boolean(field)} />
      </FormField>
      {kind === 'choice' && (
        <FormField label="Choices" wide>
          <ListEditor rows={choices} onChange={setChoices} addLabel="Add a choice" itemLabel="Choice" />
        </FormField>
      )}
      {kind === 'record' && (
        <FormField label="Linked to">
          <SelectInput value={linkTo} onChange={(v) => setLinkTo(v as CrmRecordType)} choices={recordTypesFor(space).map((t) => ({ value: t, label: RECORD_TYPES[t].label }))} disabled={Boolean(field)} />
        </FormField>
      )}
      <label className="crm-custom__check">
        <input type="checkbox" checked={onAdd} onChange={(e) => setOnAdd(e.target.checked)} />
        Ask for it when adding a {RECORD_TYPES[type].label.toLowerCase()}
      </label>
    </CrmDialog>
  );
};

// ---- A list to edit (choices, sources, industries, lost reasons) -------------------------

/** A row of a list being edited: what it says now, and what it said before (to carry renames to the records). */
interface ListRow {
  key: string;
  value: string;
  was?: string;
}

const rowsOf = (values: string[]): ListRow[] => values.map((v, i) => ({ key: `${i}-${v}`, value: v, was: v }));
const renamesOf = (rows: ListRow[]): Record<string, string> =>
  Object.fromEntries(rows.filter((r) => r.was !== undefined && r.value.trim() && r.value.trim() !== r.was).map((r) => [r.was!, r.value.trim()]));

const ListEditor: React.FC<{ rows: ListRow[]; onChange: (rows: ListRow[]) => void; addLabel: string; itemLabel: string }> = ({ rows, onChange, addLabel, itemLabel }) => {
  const [adding, setAdding] = useState('');
  const move = (i: number, by: number) => {
    const next = [...rows];
    const [row] = next.splice(i, 1);
    next.splice(i + by, 0, row!);
    onChange(next);
  };
  const add = () => {
    const value = adding.trim();
    if (!value || rows.some((r) => r.value.trim().toLowerCase() === value.toLowerCase())) return;
    onChange([...rows, { key: `new-${Date.now()}`, value }]);
    setAdding('');
  };
  return (
    <div className="crm-custom__list">
      {rows.map((row, i) => (
        <div key={row.key} className="crm-custom__list-row">
          <TextInput value={row.value} onChange={(e) => onChange(rows.map((r) => (r.key === row.key ? { ...r, value: e.target.value } : r)))} aria-label={`${itemLabel} ${i + 1}`} />
          <button type="button" className="crm-icon-btn" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move “${row.value}” up`}>
            <ArrowUp size={13} />
          </button>
          <button type="button" className="crm-icon-btn" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={`Move “${row.value}” down`}>
            <ArrowDown size={13} />
          </button>
          <button type="button" className="crm-icon-btn" onClick={() => onChange(rows.filter((r) => r.key !== row.key))} aria-label={`Take out “${row.value}”`}>
            <X size={13} />
          </button>
        </div>
      ))}
      <div className="crm-custom__list-row">
        <TextInput
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
          placeholder={addLabel}
          aria-label={addLabel}
        />
        <button type="button" className="btn-modern-secondary" onClick={add} disabled={!adding.trim()}>
          Add
        </button>
      </div>
    </div>
  );
};

// ---- Layouts -------------------------------------------------------------------------

interface DraftSection {
  key: string;
  title: string;
  fields: string[];
}

/** A record type's side panel as a draft: its sections, and the fields left off the page. */
function draftOf(space: ReturnType<typeof useCrm>['space'], type: CrmRecordType): { sections: DraftSection[]; hidden: string[] } {
  const sections = panelSections(space, type).map((s, i) => ({ key: `${i}-${s.title}`, title: s.title, fields: s.fields }));
  const placed = new Set(sections.flatMap((s) => s.fields));
  return { sections, hidden: placeableFields(space, type).map((f) => f.key).filter((k) => !placed.has(k)) };
}

const LayoutsSection: React.FC = () => {
  const { space, personId } = useCrm();
  const [type, setType, types] = useRecordTypeChoice();
  const [draft, setDraft] = useState(() => draftOf(space, type));
  useEffect(() => setDraft(draftOf(space, type)), [space, type]);
  const saved = draftOf(space, type);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const custom = Boolean(space.layouts?.[type]);
  const label = (key: string) => fieldOf(type, key, space)?.label ?? key;

  const setSections = (change: (sections: DraftSection[]) => DraftSection[]) => setDraft((d) => ({ ...d, sections: change(d.sections) }));
  const moveSection = (i: number, by: number) =>
    setSections((list) => {
      const next = [...list];
      const [s] = next.splice(i, 1);
      next.splice(i + by, 0, s!);
      return next;
    });
  const moveField = (section: number, i: number, by: number) =>
    setSections((list) =>
      list.map((s, k) => {
        if (k !== section) return s;
        const fields = [...s.fields];
        const [f] = fields.splice(i, 1);
        fields.splice(i + by, 0, f!);
        return { ...s, fields };
      }),
    );
  const sendField = (key: string, to: number) =>
    setDraft((d) => ({
      hidden: d.hidden.filter((k) => k !== key),
      sections: d.sections.map((s, k) => ({ ...s, fields: k === to ? [...s.fields.filter((f) => f !== key), key] : s.fields.filter((f) => f !== key) })),
    }));
  const hideField = (key: string) => setDraft((d) => ({ hidden: [...d.hidden, key], sections: d.sections.map((s) => ({ ...s, fields: s.fields.filter((f) => f !== key) })) }));
  const removeSection = (i: number) => setDraft((d) => ({ hidden: [...d.hidden, ...d.sections[i]!.fields], sections: d.sections.filter((_, k) => k !== i) }));

  const save = () => saveLayout(personId, space.id, type, { panel: draft.sections.map((s) => ({ title: s.title, fields: s.fields })), hidden: draft.hidden });
  const reset = async () => {
    const ok = await confirmAction({
      title: `Go back to the usual layout for ${RECORD_TYPES[type].pluralLabel.toLowerCase()}?`,
      description: 'The sections and fields go back to how LiferOS lays them out. Your own fields show under More details.',
      confirmLabel: 'Use the Usual Layout',
    });
    if (ok) saveLayout(personId, space.id, type, null);
  };

  return (
    <div className="crm-custom__section">
      <div className="crm-custom__bar">
        <SegmentedControl
          ariaLabel="Record type"
          value={type}
          onChange={(v) => setType(v as CrmRecordType)}
          options={types.map((t) => ({ value: t, label: RECORD_TYPES[t].pluralLabel }))}
        />
        <span className="crm-custom__bar-actions">
          {custom && (
            <button type="button" className="btn-modern-ghost" onClick={() => void reset()}>
              Use the usual layout
            </button>
          )}
          <button type="button" className="btn-modern-ghost" onClick={() => setDraft(saved)} disabled={!dirty}>
            Undo changes
          </button>
          <button type="button" className="btn-modern-primary" onClick={save} disabled={!dirty}>
            Save
          </button>
        </span>
      </div>
      <p className="crm-custom__note">
        The side panel of each {RECORD_TYPES[type].label.toLowerCase()}’s page: its sections in order, and the fields in each. Lost reasons and links made by converting show only when they’re filled in.
      </p>
      {draft.sections.map((section, si) => (
        <section key={section.key} className="crm-custom__card" aria-label={`Section ${section.title}`}>
          <div className="crm-custom__list-row">
            <TextInput
              className="crm-custom__section-title"
              value={section.title}
              onChange={(e) => setSections((list) => list.map((s, k) => (k === si ? { ...s, title: e.target.value } : s)))}
              aria-label={`Name of section ${si + 1}`}
            />
            <button type="button" className="crm-icon-btn" onClick={() => moveSection(si, -1)} disabled={si === 0} aria-label={`Move the section “${section.title}” up`}>
              <ArrowUp size={13} />
            </button>
            <button type="button" className="crm-icon-btn" onClick={() => moveSection(si, 1)} disabled={si === draft.sections.length - 1} aria-label={`Move the section “${section.title}” down`}>
              <ArrowDown size={13} />
            </button>
            <button type="button" className="crm-icon-btn" onClick={() => removeSection(si)} aria-label={`Take out the section “${section.title}”`} title="Take out the section (its fields leave the page)">
              <X size={13} />
            </button>
          </div>
          {section.fields.length === 0 && <p className="crm-custom__note">No fields yet: send fields here from another section, or from below.</p>}
          <ol className="crm-custom__rows">
            {section.fields.map((key, fi) => (
              <li key={key} className="crm-custom__row crm-custom__layout-row">
                <span className="crm-custom__name">{label(key)}</span>
                <span className="crm-custom__actions">
                  <select
                    className="crm-input crm-select crm-custom__send"
                    value={si}
                    onChange={(e) => sendField(key, Number(e.target.value))}
                    aria-label={`Section for “${label(key)}”`}
                  >
                    {draft.sections.map((s, k) => (
                      <option key={s.key} value={k}>
                        {s.title || 'Untitled section'}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="crm-icon-btn" onClick={() => moveField(si, fi, -1)} disabled={fi === 0} aria-label={`Move “${label(key)}” up`}>
                    <ArrowUp size={13} />
                  </button>
                  <button type="button" className="crm-icon-btn" onClick={() => moveField(si, fi, 1)} disabled={fi === section.fields.length - 1} aria-label={`Move “${label(key)}” down`}>
                    <ArrowDown size={13} />
                  </button>
                  <button type="button" className="crm-icon-btn" onClick={() => hideField(key)} aria-label={`Leave “${label(key)}” off the page`} title="Leave off the page">
                    <EyeOff size={13} />
                  </button>
                </span>
              </li>
            ))}
          </ol>
        </section>
      ))}
      <div>
        <button type="button" className="btn-modern-secondary" onClick={() => setSections((list) => [...list, { key: `new-${Date.now()}`, title: 'New section', fields: [] }])}>
          <Plus size={13} /> Add a section
        </button>
      </div>
      <section className="crm-custom__card" aria-label="Not on the page">
        <h3 className="crm-custom__title">Not on the page</h3>
        {draft.hidden.length === 0 ? (
          <p className="crm-custom__note">Every field is on the page.</p>
        ) : (
          <ol className="crm-custom__rows">
            {draft.hidden.map((key) => (
              <li key={key} className="crm-custom__row crm-custom__layout-row">
                <span className="crm-custom__name">{label(key)}</span>
                <span className="crm-custom__actions">
                  <select className="crm-input crm-select crm-custom__send" value="" onChange={(e) => e.target.value !== '' && sendField(key, Number(e.target.value))} aria-label={`Put “${label(key)}” on the page`} disabled={draft.sections.length === 0}>
                    <option value="">Put it in…</option>
                    {draft.sections.map((s, k) => (
                      <option key={s.key} value={k}>
                        {s.title || 'Untitled section'}
                      </option>
                    ))}
                  </select>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
      {!custom && PANEL_SECTIONS[type] && <p className="crm-custom__note">This is the usual layout. Saving makes it this space’s own.</p>}
    </div>
  );
};

// ---- Assignment rules ----------------------------------------------------------------

/** People who can be given records: those who can change the space. */
function usePeopleWhoEdit(): { id: string; name: string }[] {
  const { space, people } = useCrm();
  return Object.entries(people)
    .filter(([id]) => canEditSpace(space, id))
    .map(([id, p]) => ({ id, name: p.name.split(' (')[0]! }));
}

const AssignmentSection: React.FC = () => {
  const { space, personId, people, ctx } = useCrm();
  const [editing, setEditing] = useState<AssignmentRule | 'new' | null>(null);
  const rules = space.assignmentRules ?? [];
  const jobs = spaceKind(space) === 'jobs';
  const save = (next: AssignmentRule[]) => saveAssignmentRules(personId, space.id, next);
  const move = (i: number, by: number) => {
    const next = [...rules];
    const [rule] = next.splice(i, 1);
    next.splice(i + by, 0, rule!);
    save(next);
  };
  const nameOf = (id: string) => people[id]?.name.split(' (')[0] ?? 'Someone';
  const summary = (rule: AssignmentRule) => {
    const what = rule.type === 'lead' ? 'New leads' : 'New deals';
    const where = rule.conditions
      .map((c) => {
        const field = fieldOf(rule.type, c.field, space);
        if (!field) return '';
        const value = c.value ? displayValue(field, c.value, rule.type, ctx) || c.value : '';
        const op = operatorsFor(field).find((o) => o.op === c.op)?.label ?? c.op;
        return `${field.label} ${op}${value ? ` ${value}` : ''}`;
      })
      .filter(Boolean)
      .join(' and ');
    const who = rule.people.map(nameOf);
    const list = who.length > 1 ? `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]}` : (who[0] ?? 'nobody');
    return `${what}${where ? ` where ${where}` : ''} go to ${list}${who.length > 1 ? (rule.how === 'turns' ? ', taking turns' : ', whoever has the fewest open') : ''}.`;
  };

  if (jobs) return <p className="crm-empty-inline">Assignment rules are for leads and deals: a job search keeps its applications with you.</p>;
  return (
    <div className="crm-custom__section">
      <div className="crm-custom__bar">
        <p className="crm-custom__note">The first rule that’s on and matches decides who a new lead or deal goes to; they’re told. Leads and deals you add yourself follow the rules too.</p>
        <button type="button" className="btn-modern-primary" onClick={() => setEditing('new')}>
          <Plus size={14} /> Add a rule
        </button>
      </div>
      {rules.length === 0 ? (
        <section className="crm-custom__card">
          <p className="crm-custom__note">No rules yet: a new lead or deal stays with whoever adds it.</p>
        </section>
      ) : (
        rules.map((rule, i) => (
          <section key={rule.id} className={`crm-custom__card${rule.on ? '' : ' crm-custom__off'}`} aria-label={`Rule ${rule.name}`}>
            <div className="crm-custom__row" style={{ borderTop: 0, padding: 0 }}>
              <span className="crm-custom__name">{rule.name}</span>
              {!rule.on && <span className="crm-custom__chip">Off</span>}
              <span className="crm-custom__actions">
                <label className="crm-custom__check">
                  <input type="checkbox" checked={rule.on} onChange={(e) => save(rules.map((r) => (r.id === rule.id ? { ...r, on: e.target.checked } : r)))} />
                  On
                </label>
                <button type="button" className="crm-icon-btn" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Try “${rule.name}” earlier`}>
                  <ArrowUp size={13} />
                </button>
                <button type="button" className="crm-icon-btn" onClick={() => move(i, 1)} disabled={i === rules.length - 1} aria-label={`Try “${rule.name}” later`}>
                  <ArrowDown size={13} />
                </button>
                <button type="button" className="btn-modern-ghost" onClick={() => setEditing(rule)}>
                  Edit
                </button>
                <button
                  type="button"
                  className="crm-icon-btn"
                  onClick={async () => {
                    if (await confirmAction({ title: `Delete the rule “${rule.name}”?`, description: 'Leads and deals it already gave to someone stay with them.', confirmLabel: 'Delete Rule' })) save(rules.filter((r) => r.id !== rule.id));
                  }}
                  aria-label={`Delete “${rule.name}”`}
                >
                  <Trash2 size={13} />
                </button>
              </span>
            </div>
            <p className="crm-custom__note">{summary(rule)}</p>
          </section>
        ))
      )}
      {editing && (
        <RuleDialog
          rule={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSave={(rule) => {
            save(rules.some((r) => r.id === rule.id) ? rules.map((r) => (r.id === rule.id ? rule : r)) : [...rules, rule]);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
};

const RuleDialog: React.FC<{ rule: AssignmentRule | null; onClose: () => void; onSave: (rule: AssignmentRule) => void }> = ({ rule, onClose, onSave }) => {
  const { space } = useCrm();
  const crm = useCrmState();
  const people = usePeopleWhoEdit();
  const [draft, setDraft] = useState<AssignmentRule>(() => rule ?? { id: newId('rule').slice(0, 18), name: '', type: 'lead', conditions: [], people: [], how: 'turns', on: true });
  const records = useMemo(() => crm.records.filter((r) => r.spaceId === space.id && r.type === draft.type), [crm.records, space.id, draft.type]);
  const valid = draft.name.trim() !== '' && draft.people.length > 0;
  return (
    <CrmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={rule ? `Change “${rule.name}”` : 'A new assignment rule'}
      onSubmit={() => valid && onSave({ ...draft, name: draft.name.trim() })}
      width={640}
      footer={<DialogButtons onCancel={onClose} submitLabel={rule ? 'Save' : 'Add Rule'} disabled={!valid} />}
    >
      <FormField label="Name" required>
        <TextInput autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Website leads" />
      </FormField>
      <FormField label="For">
        <SelectInput
          value={draft.type}
          onChange={(v) => setDraft({ ...draft, type: v as 'lead' | 'deal', conditions: [] })}
          choices={[
            { value: 'lead', label: 'New leads' },
            { value: 'deal', label: 'New deals' },
          ]}
        />
      </FormField>
      <div className="crm-form__field" data-wide="">
        <span className="crm-form__label">Only when</span>
        <div className="crm-custom__conditions">
          <FilterEditor type={draft.type} filters={draft.conditions} onChange={(conditions) => setDraft({ ...draft, conditions })} records={records} />
        </div>
        <span className="crm-form__hint">No conditions: every new {draft.type}.</span>
      </div>
      <div className="crm-form__field" data-wide="">
        <span className="crm-form__label">Goes to</span>
        <div className="crm-custom__people">
          {people.map((p) => (
            <label key={p.id} className="crm-custom__check">
              <input
                type="checkbox"
                checked={draft.people.includes(p.id)}
                onChange={(e) => setDraft({ ...draft, people: e.target.checked ? [...draft.people, p.id] : draft.people.filter((x) => x !== p.id) })}
              />
              {p.name}
            </label>
          ))}
        </div>
      </div>
      {draft.people.length > 1 && (
        <FormField label="Who gets each one" wide>
          <SegmentedControl
            ariaLabel="Who gets each one"
            value={draft.how}
            onChange={(v) => setDraft({ ...draft, how: v as AssignmentRule['how'] })}
            options={[
              { value: 'turns', label: 'Taking turns' },
              { value: 'fewest', label: 'Fewest open' },
            ]}
          />
        </FormField>
      )}
    </CrmDialog>
  );
};

// ---- Reply targets ---------------------------------------------------------------------

const RepliesSection: React.FC = () => {
  const { space, personId } = useCrm();
  const crm = useCrmState();
  const saved = space.replyTargets ?? defaultReplyTargets();
  const [draft, setDraft] = useState<ReplyTargets>(saved);
  useEffect(() => setDraft(space.replyTargets ?? defaultReplyTargets()), [space.replyTargets]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const [holiday, setHoliday] = useState({ date: '', name: '' });
  const order = Array.from({ length: 7 }, (_, i) => (weekStartDay() + i) % 7);
  const names = weekdayNames('long');
  const setDay = (day: number, value: WorkingDay) => setDraft((d) => ({ ...d, week: d.week.map((w, k) => (k === day ? value : w)) }));
  const noHours = draft.week.every((w) => !w || w.end <= w.start);

  // How the space is doing, while it's on.
  const stats = useMemo(() => {
    if (!space.replyTargets?.on) return null;
    const now = Date.now();
    const states = crm.records.filter((r) => r.spaceId === space.id && r.type === 'lead').map((r) => replyState(space, r, crm.activities, now));
    const monthAgo = now - 30 * 86_400_000;
    const replied = states.filter((s): s is Extract<NonNullable<typeof s>, { kind: 'replied' }> => s?.kind === 'replied' && s.at >= monthAgo);
    return { waiting: states.filter((s) => s?.kind === 'due').length, overdue: states.filter((s) => s?.kind === 'overdue').length, replied: replied.length, onTime: replied.filter((s) => s.onTime).length };
  }, [space, crm.records, crm.activities]);

  return (
    <div className="crm-custom__section">
      <section className="crm-custom__card" aria-label="Reply target">
        <label className="crm-custom__check">
          <input type="checkbox" checked={draft.on} onChange={(e) => setDraft({ ...draft, on: e.target.checked })} />
          Measure how fast new leads get a reply
        </label>
        <p className="crm-custom__note">
          A lead gets its reply with the first email, WhatsApp message or text sent to it, or a call that was answered. Its page says when the reply is due, and whoever looks after it is told once when it’s overdue. Leads that came in before this was switched on aren’t measured.
        </p>
        <FormField label="Reply within (working hours)">
          <TextInput type="number" min={0.25} step={0.25} value={draft.hours} onChange={(e) => setDraft({ ...draft, hours: Number(e.target.value) || 0 })} style={{ width: '7rem' }} />
        </FormField>
        {stats && (
          <div className="crm-custom__stat" aria-label="How replies are going">
            <span>
              Waiting now: <strong>{stats.waiting}</strong>
            </span>
            <span>
              Overdue: <strong>{stats.overdue}</strong>
            </span>
            <span>
              Last 30 days: <strong>{stats.onTime}</strong> of <strong>{stats.replied}</strong> replied on time
            </span>
          </div>
        )}
      </section>
      <section className="crm-custom__card" aria-label="Working hours">
        <h3 className="crm-custom__title">Working hours</h3>
        <p className="crm-custom__note">In this computer’s time. A reply target only counts these hours.</p>
        <div className="crm-custom__days">
          {order.map((day) => {
            const hours = draft.week[day] ?? null;
            return (
              <React.Fragment key={day}>
                <label className="crm-custom__check">
                  <input type="checkbox" checked={Boolean(hours)} onChange={(e) => setDay(day, e.target.checked ? { start: '09:00', end: '17:00' } : null)} />
                  {names[order.indexOf(day)]}
                </label>
                <TextInput type="time" value={hours?.start ?? ''} disabled={!hours} onChange={(e) => hours && setDay(day, { ...hours, start: e.target.value })} aria-label={`${names[order.indexOf(day)]}: from`} />
                <span className="crm-custom__note">to</span>
                <TextInput type="time" value={hours?.end ?? ''} disabled={!hours} onChange={(e) => hours && setDay(day, { ...hours, end: e.target.value })} aria-label={`${names[order.indexOf(day)]}: until`} />
              </React.Fragment>
            );
          })}
        </div>
        {noHours && <p className="crm-custom__problem">Give at least one day working hours.</p>}
      </section>
      <section className="crm-custom__card" aria-label="Holidays">
        <h3 className="crm-custom__title">Holidays</h3>
        <p className="crm-custom__note">Days nobody works: replies aren’t due on them.</p>
        {draft.holidays.length > 0 && (
          <ol className="crm-custom__rows">
            {[...draft.holidays]
              .sort((a, b) => a.date.localeCompare(b.date))
              .map((h) => (
                <li key={h.date} className="crm-custom__row">
                  <span className="crm-custom__name">{new Date(`${h.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</span>
                  <span className="crm-custom__kind">{h.name}</span>
                  <span className="crm-custom__actions">
                    <button type="button" className="crm-icon-btn" onClick={() => setDraft((d) => ({ ...d, holidays: d.holidays.filter((x) => x.date !== h.date) }))} aria-label={`Take out ${h.name || h.date}`}>
                      <X size={13} />
                    </button>
                  </span>
                </li>
              ))}
          </ol>
        )}
        <div className="crm-custom__list-row">
          <TextInput type="date" value={holiday.date} onChange={(e) => setHoliday({ ...holiday, date: e.target.value })} aria-label="Holiday date" style={{ flex: '0 0 11rem' }} />
          <TextInput value={holiday.name} onChange={(e) => setHoliday({ ...holiday, name: e.target.value })} placeholder="What it is, e.g. Christmas Day" aria-label="Holiday name" />
          <button
            type="button"
            className="btn-modern-secondary"
            disabled={!holiday.date || draft.holidays.some((h) => h.date === holiday.date)}
            onClick={() => {
              setDraft((d) => ({ ...d, holidays: [...d.holidays, { date: holiday.date, name: holiday.name.trim() }] }));
              setHoliday({ date: '', name: '' });
            }}
          >
            Add
          </button>
        </div>
      </section>
      <div className="crm-custom__save">
        <button type="button" className="btn-modern-ghost" onClick={() => setDraft(saved)} disabled={!dirty}>
          Undo changes
        </button>
        <button type="button" className="btn-modern-primary" onClick={() => saveReplyTargets(personId, space.id, draft)} disabled={!dirty || noHours || draft.hours <= 0}>
          Save
        </button>
      </div>
    </div>
  );
};

// ---- Lists ---------------------------------------------------------------------------

const ListsSection: React.FC = () => {
  const { space } = useCrm();
  const jobs = spaceKind(space) === 'jobs';
  return (
    <div className="crm-custom__section">
      {jobs ? (
        <StagesCard type="application" title="Application stages" />
      ) : (
        <>
          <StagesCard type="lead" title="Lead statuses" />
          <StagesCard type="deal" title="Deal stages" />
        </>
      )}
      <ValuesCard list="sources" title={jobs ? 'Where jobs are found' : 'Sources'} hint={jobs ? 'Where an application’s job came from.' : 'Where leads and deals come from.'} />
      <ValuesCard list="industries" title="Industries" hint="Offered for leads’ and organizations’ industry." />
      <ValuesCard list="lostReasons" title={jobs ? 'Why applications end' : 'Lost reasons'} hint={jobs ? 'Asked when an application is declined or rejected.' : 'Asked when a lead or deal is lost.'} />
    </div>
  );
};

/** One of the space's lists of words: sources, industries or lost reasons. */
const ValuesCard: React.FC<{ list: 'sources' | 'industries' | 'lostReasons'; title: string; hint: string }> = ({ list, title, hint }) => {
  const { space, personId } = useCrm();
  const [rows, setRows] = useState<ListRow[]>(() => rowsOf(space[list]));
  // Saved elsewhere (another window, another person): start again from what's saved.
  useEffect(() => setRows(rowsOf(space[list])), [space, list]);
  const dirty = JSON.stringify(rows.map((r) => r.value.trim())) !== JSON.stringify(space[list]);
  return (
    <section className="crm-custom__card" aria-label={title}>
      <h3 className="crm-custom__title">{title}</h3>
      <p className="crm-custom__note">{hint} Renaming one renames it where it’s used; taking one out leaves it on the records that have it.</p>
      <ListEditor rows={rows} onChange={setRows} addLabel="Add one" itemLabel={title} />
      <div className="crm-custom__save">
        <button type="button" className="btn-modern-ghost" onClick={() => setRows(rowsOf(space[list]))} disabled={!dirty}>
          Undo changes
        </button>
        <button type="button" className="btn-modern-primary" onClick={() => saveSpaceList(personId, space.id, list, rows.map((r) => r.value), renamesOf(rows))} disabled={!dirty}>
          Save
        </button>
      </div>
    </section>
  );
};

const COLORS: StatusColor[] = ['gray', 'blue', 'indigo', 'purple', 'teal', 'green', 'amber', 'orange', 'red', 'pink'];
const OUTCOMES: { value: StatusOutcome; label: string }[] = [
  { value: 'open', label: 'Still open' },
  { value: 'won', label: 'Won' },
  { value: 'lost', label: 'Lost' },
];

/** A record type's stages: their names, colours, what each means, and (deals) the chance to win. */
const StagesCard: React.FC<{ type: 'lead' | 'deal' | 'application'; title: string }> = ({ type, title }) => {
  const { space, personId, people } = useCrm();
  const crm = useCrmState();
  const saved = statusesOf(space, type);
  const [rows, setRows] = useState<StatusOption[]>(saved);
  useEffect(() => setRows(statusesOf(space, type)), [space, type]);
  const dirty = JSON.stringify(rows) !== JSON.stringify(saved);
  const records = useMemo(() => crm.records.filter((r) => r.spaceId === space.id && r.type === type), [crm.records, space.id, type]);
  const word = RECORD_TYPES[type].pluralLabel.toLowerCase();
  const problem = !rows.some((r) => r.outcome === 'open') ? 'At least one has to be still open.' : rows.some((r) => !r.label.trim()) ? 'Every one needs a name.' : null;

  const update = (id: string, patch: Partial<StatusOption>) => setRows((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const move = (i: number, by: number) =>
    setRows((list) => {
      const next = [...list];
      const [row] = next.splice(i, 1);
      next.splice(i + by, 0, row!);
      return next;
    });

  const save = async () => {
    if (problem) return;
    // Stages taken out that records are in: they move to one that's kept, after asking.
    const removed = saved.filter((s) => !rows.some((r) => r.id === s.id));
    const moves: Record<string, string> = {};
    for (const stage of removed) {
      const inIt = records.filter((r) => (r as { status?: string }).status === stage.id).length;
      if (inIt === 0) continue;
      const to = rows.find((r) => r.outcome === stage.outcome) ?? rows.find((r) => r.outcome === 'open')!;
      const ok = await confirmAction({
        title: `${inIt} ${inIt === 1 ? RECORD_TYPES[type].label.toLowerCase() : word} ${inIt === 1 ? 'is' : 'are'} in “${stage.label}”`,
        description: `Taking it out moves ${inIt === 1 ? 'it' : 'them'} to “${to.label}”, as if moved by hand (it shows on ${inIt === 1 ? 'its' : 'their'} timeline).`,
        confirmLabel: `Move to ${to.label}`,
      });
      if (!ok) return;
      moves[stage.id] = to.id;
    }
    saveStatuses(personId, space.id, type, rows, moves, people);
  };

  return (
    <section className="crm-custom__card" aria-label={title}>
      <h3 className="crm-custom__title">{title}</h3>
      <p className="crm-custom__note">In order. “Won” and “Lost” close a {RECORD_TYPES[type].label.toLowerCase()}; a lost one asks why.</p>
      <div className="crm-custom__list">
        {rows.map((row, i) => (
          <div key={row.id} className="crm-custom__list-row crm-custom__stage">
            <ColorPick value={row.color} onChange={(color) => update(row.id, { color })} label={row.label} />
            <TextInput value={row.label} onChange={(e) => update(row.id, { label: e.target.value })} aria-label={`Name of stage ${i + 1}`} />
            <SelectInput value={row.outcome} onChange={(v) => update(row.id, { outcome: v as StatusOutcome })} choices={OUTCOMES} aria-label={`What “${row.label}” means`} />
            {type === 'deal' && (
              <span className="crm-custom__chance">
                <TextInput
                  type="number"
                  min={0}
                  max={100}
                  value={row.probability ?? ''}
                  onChange={(e) => update(row.id, { probability: e.target.value === '' ? undefined : Math.max(0, Math.min(100, Number(e.target.value))) })}
                  aria-label={`Chance to win at “${row.label}”`}
                />
                %
              </span>
            )}
            <button type="button" className="crm-icon-btn" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move “${row.label}” up`}>
              <ArrowUp size={13} />
            </button>
            <button type="button" className="crm-icon-btn" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={`Move “${row.label}” down`}>
              <ArrowDown size={13} />
            </button>
            <button type="button" className="crm-icon-btn" onClick={() => setRows((list) => list.filter((r) => r.id !== row.id))} disabled={rows.length === 1} aria-label={`Take out “${row.label}”`}>
              <X size={13} />
            </button>
          </div>
        ))}
        <div>
          <button type="button" className="btn-modern-secondary" onClick={() => setRows((list) => [...list, { id: newId('stage').slice(0, 18), label: '', color: 'gray', outcome: 'open', ...(type === 'deal' ? { probability: 50 } : {}) }])}>
            <Plus size={13} /> Add a stage
          </button>
        </div>
      </div>
      {problem && dirty && <p className="crm-custom__problem">{problem}</p>}
      <div className="crm-custom__save">
        <button type="button" className="btn-modern-ghost" onClick={() => setRows(saved)} disabled={!dirty}>
          Undo changes
        </button>
        <button type="button" className="btn-modern-primary" onClick={() => void save()} disabled={!dirty || Boolean(problem)}>
          Save
        </button>
      </div>
    </section>
  );
};

/** A stage's colour: the ten the pills use. */
const ColorPick: React.FC<{ value: StatusColor; onChange: (color: StatusColor) => void; label: string }> = ({ value, onChange, label }) => (
  <label className="crm-custom__color crm-pill" data-color={value} title="Colour">
    <span className="crm-pill__dot" aria-hidden="true" />
    <select value={value} onChange={(e) => onChange(e.target.value as StatusColor)} aria-label={`Colour of “${label}”`}>
      {COLORS.map((c) => (
        <option key={c} value={c}>
          {c[0]!.toUpperCase() + c.slice(1)}
        </option>
      ))}
    </select>
  </label>
);
