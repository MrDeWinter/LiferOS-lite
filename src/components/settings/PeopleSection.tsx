import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Trash2, UserPlus } from 'lucide-react';
import { MAX_ONLINE_PEOPLE, MAX_PEOPLE, addLocalPerson, removeLocalPerson, usePeople, type Person } from '../../lib/people';
import { refreshOnlinePeople } from '../../lib/supabase';
import { confirmAction } from '../../lib/confirm';
import { SectionHead } from './SectionHead';

const describe = (p: Person) => [p.role, p.title].filter(Boolean).join(' · ');

const PersonRow: React.FC<{ person: Person; badges: string[]; action?: React.ReactNode }> = ({ person, badges, action }) => (
  <li className="settings-person">
    <span className="person-avatar" data-person={person.id}>
      {person.avatar}
    </span>
    <span className="settings-person__text">
      <span className="t-headline">
        {person.name || 'New profile'}
        {badges.map((b) => (
          <span key={b} className="settings-badge">
            {b}
          </span>
        ))}
      </span>
      <span className="t-footnote">{[describe(person), person.email].filter(Boolean).join(' — ') || (person.setUp ? 'No role or title yet' : 'Not set up yet: they finish it the first time they use it')}</span>
    </span>
    {action}
  </li>
);

/**
 * Settings → People: who's in this LiferOS (four profiles in one browser, 20 people online). Online, the
 * owner invites and withdraws invites; on this computer, profiles are added
 * and removed here.
 */
export const PeopleSection: React.FC<{ onOpenOnlineSetup?: () => void }> = ({ onOpenOnlineSetup }) => {
  const { me, mode, people, isOwner, client } = usePeople();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [invites, setInvites] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const online = mode === 'online' && client;

  const loadInvites = useCallback(async () => {
    if (!online || !isOwner || !client) return;
    const { data } = await client.from('liferos_allowed_emails').select('email').order('added_at');
    setInvites((data ?? []).map((r) => (r as { email: string }).email));
  }, [online, isOwner, client]);
  useEffect(() => {
    void loadInvites();
    if (online) refreshOnlinePeople();
  }, [loadInvites, online]);

  if (!online || !client) {
    const add = () => {
      const issue = addLocalPerson(name);
      setProblem(issue);
      if (!issue) setName('');
    };
    const remove = async (p: Person) => {
      const ok = await confirmAction({
        title: `Remove ${p.name || 'this profile'} from this computer?`,
        description: 'Their profile goes. What they made here (pages, CRM spaces in this browser) stays where it is.',
        confirmLabel: 'Remove Profile',
      });
      if (ok) removeLocalPerson(p.id);
    };
    return (
      <>
        <SectionHead title="People" scope="On this computer" intro="Up to four people can use LiferOS on this computer, each with their own profile. Switch between them from the menu under your name in the toolbar." />
        <section className="settings-card">
          <ul className="settings-people-list">
            {people.map((p) => (
              <PersonRow
                key={p.id}
                person={p}
                badges={p.id === me.id ? ['you'] : []}
                action={
                  p.id !== me.id && (
                    <button type="button" className="icon-btn" aria-label={`Remove ${p.name || 'this profile'}`} title="Remove from this computer" onClick={() => void remove(p)}>
                      <Trash2 size={14} />
                    </button>
                  )
                }
              />
            ))}
          </ul>
          {people.length < MAX_PEOPLE ? (
            <span className="settings-input-row">
              <input className="settings-input settings-input--text" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && add()} placeholder="Their name" aria-label="Name of the person to add" />
              <button type="button" className="btn-modern-secondary" onClick={add} disabled={!name.trim()}>
                <UserPlus size={13} /> Add
              </button>
            </span>
          ) : (
            <p className="settings-note">LiferOS keeps four profiles on one computer, and every place is taken. Online, it takes up to {MAX_ONLINE_PEOPLE} people.</p>
          )}
          <p className="settings-note">
            Profiles on this computer have no passwords. For accounts of your own, on every device, set up the online account
            {onOpenOnlineSetup ? (
              <>
                {' '}
                (
                <button type="button" className="settings-link settings-link--button" onClick={onOpenOnlineSetup}>
                  Online setup
                </button>
                ).
              </>
            ) : (
              '.'
            )}
          </p>
          {problem && (
            <p className="settings-note" data-tone="error">
              <AlertCircle size={13} /> {problem}
            </p>
          )}
        </section>
      </>
    );
  }

  const joined = new Set(people.map((p) => (p.email ?? '').toLowerCase()));
  const waiting = invites.filter((e) => !joined.has(e.toLowerCase()));
  const room = MAX_ONLINE_PEOPLE - people.length - waiting.length;

  const invite = async () => {
    const value = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return setProblem('That doesn’t look like an email address.');
    const { error } = await client.from('liferos_allowed_emails').insert({ email: value, added_by: me.id });
    if (error) return setProblem(/duplicate/i.test(error.message) ? 'That email is already invited.' : error.message);
    setEmail('');
    setProblem(null);
    void loadInvites();
  };

  const withdraw = async (address: string) => {
    await client.from('liferos_allowed_emails').delete().eq('email', address);
    void loadInvites();
  };

  return (
    <>
      <SectionHead title="People" scope="Everyone in this LiferOS" intro={`Up to ${MAX_ONLINE_PEOPLE} people: family, friends, people you work with. Everyone here sees each other’s name and picture; everything else is only seen by the people it’s shared with.`} />
      <section className="settings-card">
        <ul className="settings-people-list">
          {people.map((p, i) => (
            <PersonRow key={p.id} person={p} badges={[...(i === 0 ? ['owner'] : []), ...(p.id === me.id ? ['you'] : [])]} />
          ))}
          {waiting.map((address) => (
            <li key={address} className="settings-person">
              <span className="person-avatar" aria-hidden="true">
                ?
              </span>
              <span className="settings-person__text">
                <span className="t-headline">{address}</span>
                <span className="t-footnote">Invited, hasn’t created an account yet</span>
              </span>
              {isOwner && (
                <button type="button" className="icon-btn" aria-label={`Withdraw the invite for ${address}`} title="Withdraw the invite" onClick={() => void withdraw(address)}>
                  <Trash2 size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>
        {isOwner ? (
          <>
            {room > 0 ? (
              <span className="settings-input-row">
                <input className="settings-input settings-input--text" type="email" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && email.trim() && void invite()} placeholder="their@email.com" aria-label="Email to invite" />
                <button type="button" className="btn-modern-secondary" onClick={() => void invite()} disabled={!email.trim()}>
                  <UserPlus size={13} /> Invite
                </button>
              </span>
            ) : (
              <p className="settings-note">LiferOS is for {MAX_ONLINE_PEOPLE} people at most, and every place is taken or invited.</p>
            )}
            <p className="settings-note">Invited people create their own account on LiferOS’s sign-in screen with that email. Nothing is sent to them; tell them yourself, soon after inviting.</p>
          </>
        ) : (
          <p className="settings-note">Only the owner invites people.</p>
        )}
        {problem && (
          <p className="settings-note" data-tone="error">
            <AlertCircle size={13} /> {problem}
          </p>
        )}
      </section>
    </>
  );
};
