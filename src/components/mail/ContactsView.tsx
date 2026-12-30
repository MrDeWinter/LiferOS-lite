import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, BookUser, Plus, Search, SquarePen, Trash2, X } from 'lucide-react';
import { contactWithAddress, deleteContact, findContacts, saveContact, useContacts, type MailContact } from '../../lib/mail/contacts';
import { confirmAction } from '../../lib/confirm';
import { FormField, TextArea, TextInput } from '../crm/forms';

/**
 * Mail → Contacts: the person's contact book, laid out as Mail is (the list, and the one you've picked beside it).
 * People written to often who aren't in the CRM; Write suggests them (and the CRM's people) as addresses are typed.
 */
export const ContactsView: React.FC<{ personId: string; onWrite: (contact: MailContact) => void }> = ({ personId, onWrite }) => {
  const contacts = useContacts(personId);
  const [typed, setTyped] = useState('');
  const shown = useMemo(() => findContacts(personId, typed), [personId, typed, contacts]); // eslint-disable-line react-hooks/exhaustive-deps
  const [picked, setPicked] = useState<string | 'new' | null>(null);
  const current = picked && picked !== 'new' ? (contacts.find((c) => c.id === picked) ?? null) : null;
  // A contact deleted (here or in another window) isn't picked any more.
  useEffect(() => {
    if (picked && picked !== 'new' && !current) setPicked(null);
  }, [picked, current]);

  return (
    <div className="mail-panes" data-reading={picked ? '' : undefined}>
      <section className="mail-list" aria-label="Contacts">
        <header className="mail-list__head">
          <div className="mail-list__title">
            <h2 className="t-headline">Contacts</h2>
            {contacts.length > 0 && <span className="mail-list__count">{contacts.length}</span>}
          </div>
          <button type="button" className="icon-btn" onClick={() => setPicked('new')} title="Add a contact" aria-label="Add a contact">
            <Plus size={15} />
          </button>
        </header>
        <form className="mail-search" role="search" onSubmit={(e) => e.preventDefault()}>
          <Search size={14} aria-hidden="true" />
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search contacts" aria-label="Search contacts" />
          {typed && (
            <button type="button" className="mail-search__clear" aria-label="Clear the search" onClick={() => setTyped('')}>
              <X size={13} />
            </button>
          )}
        </form>
        <div className="mail-list__rows" role="list">
          {contacts.length === 0 && <p className="mail-empty">No contacts yet. Add people you write to who aren’t in the CRM, or use “Add to contacts” on an email.</p>}
          {contacts.length > 0 && shown.length === 0 && <p className="mail-empty">Nothing found for “{typed}”.</p>}
          {shown.map((c) => (
            <button key={c.id} type="button" role="listitem" className="mail-row" data-active={picked === c.id ? '' : undefined} onClick={() => setPicked(c.id)}>
              <span className="mail-row__dot" aria-hidden="true" />
              <span className="mail-row__body">
                <span className="mail-row__line">
                  <span className="mail-row__who">{c.name}</span>
                  {c.company && <span className="mail-row__date">{c.company}</span>}
                </span>
                <span className="mail-row__line">
                  <span className="mail-row__subject">{c.email}</span>
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>
      {picked ? (
        <ContactPane key={picked} personId={personId} contact={current} onWrite={onWrite} onClose={() => setPicked(null)} onSaved={(c) => setPicked(c.id)} />
      ) : (
        <section className="mail-reader mail-reader--empty" aria-label="Contact">
          <p className="mail-empty">
            <BookUser size={22} />
            <br />
            Pick a contact, or add one.
          </p>
        </section>
      )}
    </div>
  );
};

/** One contact, to change, write to or delete (or a new one, to add). */
const ContactPane: React.FC<{ personId: string; contact: MailContact | null; onWrite: (contact: MailContact) => void; onClose: () => void; onSaved: (contact: MailContact) => void }> = ({
  personId,
  contact,
  onWrite,
  onClose,
  onSaved,
}) => {
  const [name, setName] = useState(contact?.name ?? '');
  const [email, setEmail] = useState(contact?.email ?? '');
  const [company, setCompany] = useState(contact?.company ?? '');
  const [phone, setPhone] = useState(contact?.phone ?? '');
  const [notes, setNotes] = useState(contact?.notes ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const changed = !contact || name !== contact.name || email !== contact.email || company !== (contact.company ?? '') || phone !== (contact.phone ?? '') || notes !== (contact.notes ?? '');

  const save = () => {
    setProblem(null);
    // A new contact with an address already in the book would quietly change that one instead.
    const there = contact ? undefined : contactWithAddress(personId, email);
    if (there) return setProblem(`${there.name} already has ${there.email}.`);
    try {
      const done = saveContact(personId, { id: contact?.id, name, email, company, phone, notes });
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1500);
      onSaved(done);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };

  const remove = async () => {
    if (!contact) return;
    const ok = await confirmAction({ title: `Delete ${contact.name || contact.email}?`, description: 'They leave your contacts. Emails with them stay in your mailbox.', confirmLabel: 'Delete' });
    if (!ok) return;
    deleteContact(personId, contact.id);
    onClose();
  };

  return (
    <section className="mail-reader" aria-label={contact ? `Contact ${contact.name}` : 'New contact'}>
      <div className="mail-toolbar" role="toolbar" aria-label="Contact actions">
        <button type="button" className="btn-modern-ghost mail-reader__back" onClick={onClose}>
          <ArrowLeft size={14} /> Back
        </button>
        {contact && (
          <button type="button" className="btn-modern-ghost" onClick={() => onWrite(contact)}>
            <SquarePen size={14} /> Write
          </button>
        )}
        <span className="mail-toolbar__gap" />
        {contact && (
          <button type="button" className="icon-btn" onClick={() => void remove()} title="Delete" aria-label={`Delete ${contact.name}`}>
            <Trash2 size={15} />
          </button>
        )}
      </div>
      <form
        className="mail-reader__scroll mail-contact"
        onSubmit={(e) => {
          e.preventDefault();
          if (changed) save();
        }}
      >
        <h1 className="t-title3 mail-reader__subject">{contact ? contact.name : 'New contact'}</h1>
        <div className="crm-form">
          <FormField label="Name" wide>
            <TextInput value={name} onChange={(e) => setName(e.target.value)} autoFocus={!contact} placeholder="Ingrid Halvorsen" />
          </FormField>
          <FormField label="Email" required wide>
            <TextInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ingrid@example.com" spellCheck={false} />
          </FormField>
          <FormField label="Company">
            <TextInput value={company} onChange={(e) => setCompany(e.target.value)} />
          </FormField>
          <FormField label="Phone">
            <TextInput value={phone} onChange={(e) => setPhone(e.target.value)} />
          </FormField>
          <FormField label="Notes" wide>
            <TextArea value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} />
          </FormField>
        </div>
        {problem && <p className="mail-contact__problem">{problem}</p>}
        <div className="mail-contact__buttons">
          <button type="submit" className="btn-modern-primary" disabled={!changed || !email.trim()}>
            {saved ? 'Saved' : contact ? 'Save' : 'Add contact'}
          </button>
          {!contact && (
            <button type="button" className="btn-modern-secondary" onClick={onClose}>
              Cancel
            </button>
          )}
        </div>
        <p className="mail-contact__note">Kept on this device, with your mailboxes.</p>
      </form>
    </section>
  );
};
