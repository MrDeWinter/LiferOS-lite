import React, { useState } from 'react';
import { Hash, LayoutTemplate, Pencil, Plus, Trash2, Variable, X } from 'lucide-react';
import type { PersonId } from '../../types';
import { confirmAction } from '../../lib/confirm';
import { hashtagLine, parseHashtags } from '../../lib/social/rules';
import { deleteGroups, deleteTemplates, newGroupId, newTemplateId, saveGroup, saveTemplate, setPrefs, useSocialData, useSocialDevice } from '../../lib/social/store';
import type { HashtagGroup, PostPart, SocialTemplate } from '../../lib/social/types';
import { BUILTIN_VARIABLES, isVariableName, variableNameFrom } from '../../lib/social/variables';
import { CrmDialog, DialogButtons, FormField, TextArea, TextInput } from '../crm/forms';
import { TagDot } from './TagsDialog';

/**
 * Social → Library: what comes up again and again. Templates (words to start a post from), hashtag groups (a set of
 * hashtags put into a post in one go) and variables ({{name}} in a post becomes its value when it goes out).
 */

// ---- Templates ------------------------------------------------------------------------------------------

export const TemplateDialog: React.FC<{ personId: PersonId; template?: SocialTemplate; start?: PostPart[]; startTags?: string[]; onClose: () => void; onSaved?: (template: SocialTemplate) => void }> = ({ personId, template, start, startTags, onClose, onSaved }) => {
  const { tags } = useSocialData(personId);
  const [name, setName] = useState(template?.name ?? '');
  const [parts, setParts] = useState<PostPart[]>(template?.parts ?? start ?? [{ text: '', mediaIds: [] }]);
  const [tagIds, setTagIds] = useState<string[]>(template?.tagIds ?? startTags ?? []);

  const save = async () => {
    const now = new Date().toISOString();
    const saved: SocialTemplate = {
      id: template?.id ?? newTemplateId(),
      name: name.trim().slice(0, 60),
      // A template is words (and tags): a picture belongs to the post that uses it.
      parts: parts.map((p) => ({ text: p.text.trim(), mediaIds: [] })).filter((p, i) => p.text || i === 0),
      tagIds,
      createdAt: template?.createdAt ?? now,
      updatedAt: now,
    };
    await saveTemplate(personId, saved);
    onSaved?.(saved);
    onClose();
  };

  const ready = name.trim() && parts.some((p) => p.text.trim());
  return (
    <CrmDialog open onOpenChange={(o) => !o && onClose()} title={template ? 'Change template' : 'New template'} description="Words to start a post from. You can use {{variables}} in them." width={620} onSubmit={() => ready && void save()} footer={<DialogButtons onCancel={onClose} submitLabel="Save template" disabled={!ready} />}>
      <FormField label="Name" wide>
        <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Weekly newsletter" maxLength={60} autoFocus />
      </FormField>
      {parts.map((part, i) => (
        <FormField key={i} label={parts.length > 1 ? `Message ${i + 1}` : 'Words'} wide>
          <div className="social-template-part">
            <TextArea rows={i === 0 ? 5 : 3} value={part.text} onChange={(e) => setParts(parts.map((p, j) => (j === i ? { ...p, text: e.target.value } : p)))} placeholder={i === 0 ? 'Happy {{weekday}}! …' : 'Carry on the thread…'} />
            {parts.length > 1 && (
              <button type="button" className="crm-icon-btn" onClick={() => setParts(parts.filter((_, j) => j !== i))} aria-label={`Remove message ${i + 1}`}>
                <X size={13} />
              </button>
            )}
          </div>
        </FormField>
      ))}
      <div data-wide>
        <button type="button" className="social-link" onClick={() => setParts([...parts, { text: '', mediaIds: [] }])}>
          <Plus size={13} /> Add a message to the thread
        </button>
      </div>
      {tags.length > 0 && (
        <div data-wide>
          <span className="crm-form__label">Tags it starts with</span>
          <div className="social-chips" style={{ marginTop: '0.4rem' }}>
            {tags.map((t) => (
              <button key={t.id} type="button" className="social-chip social-chip--tag" aria-pressed={tagIds.includes(t.id)} data-selected={tagIds.includes(t.id) ? '' : undefined} onClick={() => setTagIds(tagIds.includes(t.id) ? tagIds.filter((x) => x !== t.id) : [...tagIds, t.id])}>
                <TagDot color={t.color} /> {t.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </CrmDialog>
  );
};

// ---- Hashtag groups -------------------------------------------------------------------------------------

export const GroupDialog: React.FC<{ personId: PersonId; group?: HashtagGroup; onClose: () => void }> = ({ personId, group, onClose }) => {
  const [name, setName] = useState(group?.name ?? '');
  const [text, setText] = useState(group ? hashtagLine(group.tags) : '');
  const tags = parseHashtags(text);
  const ready = name.trim() && tags.length > 0;

  return (
    <CrmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={group ? 'Change hashtag group' : 'New hashtag group'}
      description="A set of hashtags you use together. Put it into a post with one click."
      width={520}
      onSubmit={() => ready && void saveGroup(personId, { id: group?.id ?? newGroupId(), name: name.trim().slice(0, 60), tags }).then(onClose)}
      footer={<DialogButtons onCancel={onClose} submitLabel="Save group" disabled={!ready} />}
    >
      <FormField label="Name" wide>
        <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Books" maxLength={60} autoFocus />
      </FormField>
      <FormField label="Hashtags" hint="Write them any way you like: #books #reading, or one per line." wide>
        <TextArea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="#books #reading #bookstagram" />
      </FormField>
      {tags.length > 0 && (
        <p data-wide className="social-note">
          {tags.length} hashtag{tags.length === 1 ? '' : 's'}: {hashtagLine(tags)}
        </p>
      )}
    </CrmDialog>
  );
};

// ---- The page -------------------------------------------------------------------------------------------

export const LibraryView: React.FC<{ personId: PersonId }> = ({ personId }) => {
  const { templates, groups, tags } = useSocialData(personId);
  const device = useSocialDevice(personId);
  const [template, setTemplate] = useState<SocialTemplate | 'new' | null>(null);
  const [group, setGroup] = useState<HashtagGroup | 'new' | null>(null);
  const [varName, setVarName] = useState('');
  const [varValue, setVarValue] = useState('');
  const variables = device.prefs.variables;

  const typed = variableNameFrom(varName);
  const nameProblem = !varName.trim() ? '' : BUILTIN_VARIABLES[typed as keyof typeof BUILTIN_VARIABLES] ? `{{${typed}}} is one LiferOS already knows.` : !isVariableName(typed) ? 'Start with a letter; letters, digits and underscores only.' : variables.some((v) => v.name === typed) ? `{{${typed}}} is already there.` : '';
  const canAdd = typed && !nameProblem && varValue.trim();

  const addVariable = () => {
    if (!canAdd) return;
    setPrefs(personId, { variables: [...variables, { name: typed, value: varValue.trim().slice(0, 300) }] });
    setVarName('');
    setVarValue('');
  };

  const removeTemplate = async (t: SocialTemplate) => {
    if (await confirmAction({ title: `Delete the template “${t.name}”?`, description: 'Posts made from it stay as they are.', confirmLabel: 'Delete' })) void deleteTemplates(personId, [t.id]);
  };
  const removeGroup = async (g: HashtagGroup) => {
    if (await confirmAction({ title: `Delete the group “${g.name}”?`, description: 'Hashtags already in posts stay.', confirmLabel: 'Delete' })) void deleteGroups(personId, [g.id]);
  };

  return (
    <div className="crm-view">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <span className="crm-breadcrumbs__current">Library</span>
        </nav>
      </header>
      <div className="crm-view__body crm-view__body--padded social-scroll">
        <div className="social-library-page">
          <section aria-labelledby="lib-templates">
            <div className="social-section-head">
              <h2 id="lib-templates">
                <LayoutTemplate size={15} /> Templates
              </h2>
              <button type="button" className="btn-modern-secondary" onClick={() => setTemplate('new')}>
                <Plus size={14} /> New template
              </button>
            </div>
            {templates.length === 0 ? (
              <p className="social-note">Words you start posts from again and again: a weekly newsletter, an event reminder. Start a post from one in the composer.</p>
            ) : (
              <ul className="social-rows">
                {templates.map((t) => (
                  <li key={t.id}>
                    <div>
                      <strong>{t.name}</strong>
                      <span className="social-rows__text">{t.parts.map((p) => p.text).join(' ')}</span>
                      {t.tagIds.length > 0 && (
                        <span className="social-rows__tags">
                          {t.tagIds.map((id) => tags.find((x) => x.id === id)).filter(Boolean).map((x) => (
                            <span key={x!.id} className="social-tagpill">
                              <TagDot color={x!.color} /> {x!.name}
                            </span>
                          ))}
                        </span>
                      )}
                    </div>
                    <button type="button" className="crm-icon-btn" onClick={() => setTemplate(t)} aria-label={`Change ${t.name}`}>
                      <Pencil size={14} />
                    </button>
                    <button type="button" className="crm-icon-btn" onClick={() => void removeTemplate(t)} aria-label={`Delete ${t.name}`}>
                      <Trash2 size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="lib-groups">
            <div className="social-section-head">
              <h2 id="lib-groups">
                <Hash size={15} /> Hashtag groups
              </h2>
              <button type="button" className="btn-modern-secondary" onClick={() => setGroup('new')}>
                <Plus size={14} /> New group
              </button>
            </div>
            {groups.length === 0 ? (
              <p className="social-note">Hashtags you use together. In the composer, one click puts a whole group into the post.</p>
            ) : (
              <ul className="social-rows">
                {groups.map((g) => (
                  <li key={g.id}>
                    <div>
                      <strong>{g.name}</strong>
                      <span className="social-rows__text">{hashtagLine(g.tags)}</span>
                    </div>
                    <button type="button" className="crm-icon-btn" onClick={() => setGroup(g)} aria-label={`Change ${g.name}`}>
                      <Pencil size={14} />
                    </button>
                    <button type="button" className="crm-icon-btn" onClick={() => void removeGroup(g)} aria-label={`Delete ${g.name}`}>
                      <Trash2 size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="lib-variables">
            <div className="social-section-head">
              <h2 id="lib-variables">
                <Variable size={15} /> Variables
              </h2>
            </div>
            <p className="social-note">
              Write <code>{'{{name}}'}</code> in a post and it becomes its value when the post goes out, for each account on its own. A variable LiferOS doesn’t know stops the post, so nothing goes out with a stray <code>{'{{…}}'}</code>.
            </p>
            <h3 className="social-composer__label">LiferOS knows</h3>
            <ul className="social-rows social-rows--plain">
              {Object.entries(BUILTIN_VARIABLES).map(([name, says]) => (
                <li key={name}>
                  <code>{`{{${name}}}`}</code>
                  <span className="social-note">{says}</span>
                </li>
              ))}
            </ul>
            <h3 className="social-composer__label">Yours</h3>
            <ul className="social-rows social-rows--plain">
              {variables.map((v) => (
                <li key={v.name}>
                  <code>{`{{${v.name}}}`}</code>
                  <input
                    className="crm-input"
                    aria-label={`Value of ${v.name}`}
                    defaultValue={v.value}
                    maxLength={300}
                    onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== v.value && setPrefs(personId, { variables: variables.map((x) => (x.name === v.name ? { ...x, value: e.target.value.trim() } : x)) })}
                  />
                  <button type="button" className="crm-icon-btn" onClick={() => setPrefs(personId, { variables: variables.filter((x) => x.name !== v.name) })} aria-label={`Delete ${v.name}`}>
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
              <li className="social-rows__add">
                <input className="crm-input" value={varName} onChange={(e) => setVarName(e.target.value)} placeholder="Name, like shop" aria-label="New variable's name" maxLength={30} />
                <input className="crm-input" value={varValue} onChange={(e) => setVarValue(e.target.value)} placeholder="What it says" aria-label="New variable's value" maxLength={300} onKeyDown={(e) => e.key === 'Enter' && addVariable()} />
                <button type="button" className="btn-modern-secondary" onClick={addVariable} disabled={!canAdd}>
                  <Plus size={14} /> Add
                </button>
              </li>
            </ul>
            {nameProblem && <p className="social-note" role="alert">{nameProblem}</p>}
          </section>
        </div>
      </div>
      {template && <TemplateDialog personId={personId} template={template === 'new' ? undefined : template} onClose={() => setTemplate(null)} />}
      {group && <GroupDialog personId={personId} group={group === 'new' ? undefined : group} onClose={() => setGroup(null)} />}
    </div>
  );
};

