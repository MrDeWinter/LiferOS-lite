import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Trash2 } from 'lucide-react';
import type { EmailTemplate } from '../../types/crm';
import { deleteEmailTemplate, newId, saveEmailTemplate } from '../../lib/crm/store';
import { TEMPLATE_BLANKS } from '../../lib/crm/emails';
import { spaceKind } from '../../lib/crm/schema';
import { formatRelative } from '../../lib/crm/format';
import { htmlToText } from '../../lib/mail/display';
import { confirmAction } from '../../lib/confirm';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { MailEditorView, useMailEditor } from '../mail/MailEditor';
import { CrmDialog, DialogButtons, FormField, TextInput } from './forms';
import { TEMPLATES_ICON } from './icons';
import { PageHeader, SearchBox } from './NotesTasksPages';
import { useCrm } from './CrmContext';
import '../mail/mail.css';

/**
 * Email templates (Frappe's Email Templates): emails written once and sent
 * many times, kept with the space. Blanks such as "[First name]" are filled in
 * from the CRM when a template is used, in Mail or from a record's Write email.
 */
export const TemplatesPage: React.FC = () => {
  const { space } = useCrm();
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<{ template: EmailTemplate | null } | null>(null);

  const templates = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (space.emailTemplates ?? [])
      .filter((t) => !needle || `${t.name} ${t.subject} ${htmlToText(t.html)}`.toLowerCase().includes(needle))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [space.emailTemplates, query]);

  return (
    <div className="crm-view">
      <PageHeader icon={TEMPLATES_ICON} title="Email templates" count={`${templates.length}`} onCreate={() => setDialog({ template: null })} createLabel="New template" />
      <div className="crm-toolbar">
        <div className="crm-toolbar__quick">
          <SearchBox value={query} onChange={setQuery} placeholder="Search templates" />
        </div>
      </div>
      <div className="crm-view__body crm-view__body--padded">
        {templates.length === 0 ? (
          <p className="crm-empty-inline">
            {query
              ? 'No templates match.'
              : 'No templates yet. Write an email once and send it many times: blanks like [First name] are filled in from the CRM when you use it, in Mail or from a record’s Write email.'}
          </p>
        ) : (
          <div className="crm-notes">
            {templates.map((t) => (
              <article key={t.id} className="crm-note crm-template" onClick={() => setDialog({ template: t })} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setDialog({ template: t })} role="button">
                <h4 className="crm-note__title">{t.name}</h4>
                {t.subject && <p className="crm-template__subject">{t.subject}</p>}
                <p className="crm-note__content">{htmlToText(t.html)}</p>
                <footer className="crm-note__foot">
                  <span title={new Date(t.updatedAt).toLocaleString()}>Changed {formatRelative(t.updatedAt)}</span>
                </footer>
              </article>
            ))}
          </div>
        )}
      </div>
      <TemplateDialog open={dialog !== null} template={dialog?.template ?? null} onClose={() => setDialog(null)} />
    </div>
  );
};

/** Writing or changing a template; blanks go in from the toolbar's Insert a blank. */
const TemplateDialog: React.FC<{ open: boolean; template: EmailTemplate | null; onClose: () => void }> = ({ open, template, onClose }) => {
  const { space, personId, canEdit } = useCrm();
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const editor = useMailEditor('Write the email… Insert blanks such as [First name] from the toolbar.', 'Template text');
  const subjectRef = useRef<HTMLInputElement>(null);
  // Where Insert a blank puts it: the subject, if that's where you last were.
  const inSubject = useRef(false);
  const blanks = TEMPLATE_BLANKS.filter((b) => !('only' in b) || b.only === spaceKind(space));

  // Typing in the text (not just using its toolbar) makes it where the next blank goes.
  useEffect(() => {
    if (!editor) return;
    const inText = () => {
      inSubject.current = false;
    };
    editor.on('focus', inText);
    return () => {
      editor.off('focus', inText);
    };
  }, [editor]);

  useEffect(() => {
    if (!open) return;
    setName(template?.name ?? '');
    setSubject(template?.subject ?? '');
    inSubject.current = false;
    editor?.commands.setContent(template?.html ?? '<p></p>');
    editor?.setEditable(canEdit);
  }, [open, template, editor, canEdit]);

  const html = editor?.getHTML() ?? '';
  const empty = !editor || editor.isEmpty;

  const insertBlank = (label: string) => {
    const text = `[${label}]`;
    const input = subjectRef.current;
    if (inSubject.current && input) {
      const start = input.selectionStart ?? subject.length;
      const end = input.selectionEnd ?? start;
      const next = subject.slice(0, start) + text + subject.slice(end);
      setSubject(next);
      requestAnimationFrame(() => {
        input.focus();
        input.setSelectionRange(start + text.length, start + text.length);
      });
      return;
    }
    editor?.chain().focus().insertContent(text).run();
  };

  const submit = () => {
    if (!name.trim() || empty) return;
    saveEmailTemplate(personId, space.id, { id: template?.id ?? newId('template'), name: name.trim(), subject: subject.trim(), html, updatedAt: '' });
    onClose();
  };

  const remove = async () => {
    if (!template) return;
    if (await confirmAction({ title: `Delete the template “${template.name}”?`, description: 'Emails already sent with it aren’t affected.', confirmLabel: 'Delete Template' })) {
      deleteEmailTemplate(personId, space.id, template.id);
      onClose();
    }
  };

  const blankMenu = canEdit && (
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" className="mail-editor__button mail-editor__templates" title="Put a blank where the cursor is (in the subject or the text)" onMouseDown={(e) => e.preventDefault()} />}>
        Insert a blank <ChevronDown size={12} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="mail-menu">
        {blanks.map((b) => (
          <DropdownMenuItem key={b.key} onClick={() => insertBlank(b.label)}>
            <span className="mail-menu__label">[{b.label}]</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={!canEdit ? 'Email template' : template ? 'Edit template' : 'New template'}
      description={canEdit ? 'Blanks such as [First name] are filled in from the CRM when you use the template.' : undefined}
      onSubmit={submit}
      readOnly={!canEdit}
      width={680}
      footer={
        !canEdit ? (
          <button type="button" className="btn-modern-secondary" onClick={onClose}>
            Close
          </button>
        ) : (
          <>
            {template && (
              <button type="button" className="btn-modern-ghost crm-dialog__left" onClick={remove}>
                <Trash2 size={13} /> Delete
              </button>
            )}
            <DialogButtons onCancel={onClose} submitLabel={template ? 'Save' : 'Add Template'} disabled={!name.trim() || empty} />
          </>
        )
      }
    >
      <FormField label="Name" hint="Everyone who can see this space can use it" wide>
        <TextInput autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. First follow-up" />
      </FormField>
      <FormField label="Subject" wide>
        <TextInput
          ref={subjectRef}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          onFocus={() => (inSubject.current = true)}
          placeholder="e.g. Following up, [First name]"
        />
      </FormField>
      <div className="crm-form__field" data-wide="">
        <span className="crm-form__label">Email</span>
        <MailEditorView editor={editor} extra={blankMenu} className="crm-template__editor" />
      </div>
    </CrmDialog>
  );
};
