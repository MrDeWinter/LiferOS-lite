import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { Contact, CrmRecord, Lead, Organization } from '../../types/crm';
import type { MailAccount, MailAddress, MailMessage } from '../../lib/mail/types';
import type { LeadHint } from '../../lib/mail/assistant';
import { canEditSpace, createRecord, ensurePersonalSpace, findDuplicate, getActiveSpaceId, newId, normalizeDomain, normalizeEmail, useCrmState, visibleSpaces } from '../../lib/crm/store';
import { companyDomainOf, companyNameFrom, namesFrom } from '../../lib/crm/emails';
import { RECORD_TYPES, recordTitle, recordTypesFor, statusesOf } from '../../lib/crm/schema';
import { directionOf, putOnTimelines } from '../../lib/mail/crmMail';
import { personName } from '../../lib/mail/display';
import { usePeople } from '../../lib/people';
import { CrmDialog, DialogButtons, FormField, SelectInput, TextInput } from '../crm/forms';
import { SegmentedControl } from '../ui/SegmentedControl';

/**
 * "Add … to the CRM" from an email: the person as a lead or a contact, in a
 * space you can change, named as the email names them. Their company comes
 * from the address's web domain (unless it's Gmail, Outlook and the like), and
 * the email can go straight on their timeline.
 */
export const AddToCrmDialog: React.FC<{
  /** Who to add (null: closed). */
  party: MailAddress | null;
  account: MailAccount;
  message: MailMessage;
  onClose: () => void;
  onOpen: (record: CrmRecord) => void;
  /** What the Mail assistant made of them (a possible lead): names and company, added as a lead. */
  suggestion?: LeadHint;
}> = ({ party, account, message, onClose, onOpen, suggestion }) => {
  const { me } = usePeople();
  const crm = useCrmState();
  const spaces = useMemo(() => visibleSpaces(crm, me.id).filter((s) => canEditSpace(s, me.id)), [crm, me.id]);
  const [type, setType] = useState<'lead' | 'contact'>('lead');
  const [spaceId, setSpaceId] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  // A lead's company name; a contact's organization ('' none, 'new', or an organization's id).
  const [company, setCompany] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [withEmail, setWithEmail] = useState(true);

  // Everyone has a space of their own to add people to (someone who hasn't opened the CRM yet gets theirs now).
  useEffect(() => {
    if (party) ensurePersonalSpace(me.id);
  }, [party, me.id]);

  // Each time it opens: the names the email gives, in the space you're working in.
  useEffect(() => {
    if (!party) return;
    const names = namesFrom(party);
    setFirstName(suggestion?.firstName ?? names.firstName);
    setLastName(suggestion?.lastName ?? names.lastName ?? '');
    if (suggestion) setType('lead');
    const active = getActiveSpaceId(crm, me.id);
    setSpaceId((spaces.find((s) => s.id === active) ?? spaces.find((s) => s.ownerId === me.id) ?? spaces[0])?.id ?? '');
    setWithEmail(true);
    // Only when it opens for someone; the CRM changing meanwhile doesn't start it over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [party]);

  // A space made just now (your own) is picked once it's there.
  const space = spaces.find((s) => s.id === spaceId) ?? spaces.find((s) => s.ownerId === me.id) ?? spaces[0];
  const kind = space && recordTypesFor(space).includes('lead') ? type : 'contact';
  const domain = party ? companyDomainOf(party.address) : undefined;
  const organizations = useMemo(
    () => (space ? crm.records.filter((r): r is Organization => r.type === 'organization' && r.spaceId === space.id).sort((a, b) => a.name.localeCompare(b.name)) : []),
    [crm.records, space],
  );
  const domainOrg = domain ? organizations.find((o) => normalizeDomain(o.domain ?? o.website) === domain) : undefined;

  // Their company: the organization with the email's web domain, or a name made from the domain.
  useEffect(() => {
    if (!party) return;
    setCompany(domainOrg?.name ?? suggestion?.company ?? (domain ? companyNameFrom(domain) : ''));
    setOrganizationId(domainOrg?.id ?? (domain ? 'new' : ''));
  }, [party, domainOrg?.id, domainOrg?.name, domain]);

  const record = useMemo((): Lead | Contact | null => {
    if (!party || !space || !firstName.trim()) return null;
    const base = { id: newId(kind), spaceId: space.id, ownerId: me.id, assignedTo: [me.id], sharedWith: [], custom: {}, createdAt: '', updatedAt: '' };
    const person = { firstName: firstName.trim(), lastName: lastName.trim() || undefined, email: normalizeEmail(party.address) };
    if (kind === 'lead') {
      // They wrote first: an inbound lead (when the space has that source).
      const inbound = directionOf(account, message) === 'in' && space.sources.includes('Inbound email') ? 'Inbound email' : undefined;
      return { ...base, type: 'lead', ...person, organizationName: company.trim() || undefined, website: company.trim() ? domain : undefined, status: statusesOf(space, 'lead')[0]?.id ?? 'new', source: inbound };
    }
    return { ...base, type: 'contact', ...person, organizationId: organizationId && organizationId !== 'new' ? organizationId : undefined };
  }, [party, space, kind, firstName, lastName, company, organizationId, domain, me.id, account, message]);

  const duplicate = record ? findDuplicate(crm, record) : undefined;

  const submit = () => {
    if (!record || duplicate || !space) return;
    let toSave: CrmRecord = record;
    if (record.type === 'contact' && organizationId === 'new' && domain) {
      const org: Organization = { id: newId('organization'), type: 'organization', name: company.trim() || companyNameFrom(domain), website: domain, domain, spaceId: space.id, ownerId: me.id, assignedTo: [me.id], sharedWith: [], custom: {}, createdAt: '', updatedAt: '' };
      toSave = { ...record, organizationId: createRecord(me.id, org).id };
    }
    const saved = createRecord(me.id, toSave);
    if (withEmail) putOnTimelines(me.id, account, message, [saved]);
    onClose();
  };

  const organizationChoices = [
    ...(domain && !domainOrg ? [{ value: 'new', label: `New: ${company.trim() || companyNameFrom(domain)}` }] : []),
    ...organizations.map((o) => ({ value: o.id, label: o.name })),
  ];

  return (
    <CrmDialog
      open={party !== null}
      onOpenChange={(o) => !o && onClose()}
      title={`Add ${party ? personName(party) : ''} to the CRM`}
      description={party?.address}
      width={520}
      onSubmit={submit}
      footer={<DialogButtons onCancel={onClose} submitLabel={kind === 'lead' ? 'Add Lead' : 'Add Contact'} disabled={!record || Boolean(duplicate)} />}
    >
      {spaces.length === 0 ? (
        <p className="crm-form__hint" data-wide="">
          Getting your CRM ready…
        </p>
      ) : (
        <>
          {space && recordTypesFor(space).includes('lead') && (
            <div className="crm-form__field" data-wide="">
              <span className="crm-form__label">Add as</span>
              <SegmentedControl
                options={[
                  { value: 'lead', label: 'Lead' },
                  { value: 'contact', label: 'Contact' },
                ]}
                value={type}
                onChange={setType}
                ariaLabel="Add as"
                size="small"
                style={{ alignSelf: 'flex-start' }}
              />
              <span className="crm-form__hint">{type === 'lead' ? 'Someone you might do business with.' : 'Someone you already work with.'}</span>
            </div>
          )}
          {spaces.length > 1 && (
            <FormField label="Space" wide>
              <SelectInput value={space?.id ?? ''} onChange={setSpaceId} choices={spaces.map((s) => ({ value: s.id, label: `${s.icon} ${s.name}` }))} aria-label="Space" />
            </FormField>
          )}
          <FormField label="First name" required>
            <TextInput autoFocus value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          </FormField>
          <FormField label="Last name">
            <TextInput value={lastName} onChange={(e) => setLastName(e.target.value)} />
          </FormField>
          {kind === 'lead' ? (
            <FormField label="Company" wide>
              <TextInput value={company} onChange={(e) => setCompany(e.target.value)} />
            </FormField>
          ) : (
            <>
              <FormField label="Organization">
                <SelectInput value={organizationId} onChange={setOrganizationId} choices={organizationChoices} placeholder="— None —" />
              </FormField>
              {organizationId === 'new' && domain ? (
                <FormField label="New organization" hint={`Added with the website ${domain}`}>
                  <TextInput value={company} onChange={(e) => setCompany(e.target.value)} />
                </FormField>
              ) : (
                <span />
              )}
            </>
          )}
          <label className="mail-check" data-wide="">
            <input type="checkbox" checked={withEmail} onChange={(e) => setWithEmail(e.target.checked)} />
            Put this email on their timeline
          </label>
          {duplicate && (
            <div className="crm-duplicate" data-wide="">
              <AlertTriangle size={14} />
              <span>
                Already in this space: <strong>{recordTitle(duplicate)}</strong> ({RECORD_TYPES[duplicate.type].label.toLowerCase()}) has this email address.
              </span>
              <button
                type="button"
                className="btn-modern-secondary"
                onClick={() => {
                  onClose();
                  onOpen(duplicate);
                }}
              >
                Open it
              </button>
            </div>
          )}
        </>
      )}
    </CrmDialog>
  );
};
