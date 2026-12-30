import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { initialsOf, usePeople, type ProfilePatch } from '../../lib/people';
import { AvatarChoices, AvatarPreview, ColorChoices, PictureChoice, usesInitials } from '../account/ProfileFields';
import { onlinePicturesReady } from '../../lib/supabase';
import { SectionHead } from './SectionHead';
import '../account/account.css';

type Draft = { name: string; role: string; title: string };

/**
 * Settings → Profile: how you appear to everyone in LiferOS (toolbar, CRM,
 * boards, cursors, The Business's tasks). Saved as you go.
 */
export const ProfileSection: React.FC = () => {
  const { me, mode, profilesReady, updateMe } = usePeople();
  const [draft, setDraft] = useState<Draft>({ name: me.name, role: me.role, title: me.title });
  const [problem, setProblem] = useState<string | null>(null);
  const pending = useRef<ProfilePatch | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const editing = useRef(false);

  // A change made elsewhere (another device) shows up unless you're typing.
  useEffect(() => {
    if (!editing.current && !pending.current) setDraft({ name: me.name, role: me.role, title: me.title });
  }, [me.name, me.role, me.title]);

  const save = async (patch: ProfilePatch) => {
    const issue = await updateMe(patch);
    setProblem(issue);
  };

  const flush = () => {
    clearTimeout(timer.current);
    const patch = pending.current;
    pending.current = null;
    if (patch) void save(patch);
  };
  useEffect(() => flush, []); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (field: keyof Draft, value: string) => {
    const next = { ...draft, [field]: value };
    setDraft(next);
    if (field === 'name' && !value.trim()) {
      setProblem('Your display name can’t be empty.');
      return;
    }
    setProblem(null);
    const patch: ProfilePatch = { ...(pending.current ?? {}), [field]: value.trim() };
    // An avatar of initials follows the name.
    if (field === 'name' && usesInitials(me.avatar)) patch.avatar = initialsOf(value.trim());
    pending.current = patch;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 700);
  };

  const shownAvatar = usesInitials(me.avatar) ? '' : me.avatar;

  return (
    <>
      <SectionHead title="Profile" scope={mode === 'online' ? 'Everyone here sees your name, picture, role and title; your email only you and the owner' : 'On this computer'} intro="Describe yourself in your own words. It’s how you appear everywhere in LiferOS." />
      {mode === 'online' && !profilesReady && (
        <p className="settings-note" data-tone="error">
          <AlertCircle size={13} /> The online database needs the latest LiferOS setup before profiles can be saved. The owner can run it from Settings → Online setup.
        </p>
      )}

      <section className="settings-card">
        <div className="profile-preview">
          <AvatarPreview avatar={shownAvatar} name={draft.name || '?'} color={me.color} picture={me.picture} />
          <div className="profile-preview__text">
            <span className="t-headline">{draft.name || 'Your name'}</span>
            <span className="t-footnote">{[draft.role, draft.title].filter((v) => v.trim()).join(' · ') || 'Add a role and a title below'}</span>
          </div>
        </div>
        <div className="settings-grid">
          <label className="settings-field settings-field--wide">
            <span className="settings-field__label">Display name</span>
            <input
              className="settings-input settings-input--text"
              value={draft.name}
              maxLength={80}
              onFocus={() => (editing.current = true)}
              onBlur={() => {
                editing.current = false;
                if (!draft.name.trim()) setDraft((d) => ({ ...d, name: me.name }));
                flush();
              }}
              onChange={(e) => change('name', e.target.value)}
              placeholder="What people call you"
            />
          </label>
          <label className="settings-field">
            <span className="settings-field__label">Role</span>
            <input
              className="settings-input settings-input--text"
              value={draft.role}
              maxLength={80}
              onFocus={() => (editing.current = true)}
              onBlur={() => {
                editing.current = false;
                flush();
              }}
              onChange={(e) => change('role', e.target.value)}
              placeholder="e.g. Founder"
            />
          </label>
          <label className="settings-field">
            <span className="settings-field__label">Title</span>
            <input
              className="settings-input settings-input--text"
              value={draft.title}
              maxLength={120}
              onFocus={() => (editing.current = true)}
              onBlur={() => {
                editing.current = false;
                flush();
              }}
              onChange={(e) => change('title', e.target.value)}
              placeholder="e.g. Product strategist"
            />
          </label>
        </div>
        <div className="settings-field">
          <span className="settings-field__label">Photo</span>
          <PictureChoice
            picture={me.picture}
            onChange={(picture) => updateMe({ picture })}
            disabled={mode === 'online' && !onlinePicturesReady() ? 'Photos need the latest LiferOS setup online first. The owner can run it from Settings → Online setup.' : null}
          />
        </div>
        <div className="settings-field">
          <span className="settings-field__label">Avatar</span>
          <AvatarChoices name={draft.name} value={shownAvatar} color={me.color} onChange={(avatar) => void save({ avatar: avatar || initialsOf(draft.name) })} />
        </div>
        <div className="settings-field">
          <span className="settings-field__label">Colour</span>
          <ColorChoices value={me.color} onChange={(color) => void save({ color })} />
        </div>
        {problem && (
          <p className="settings-note" data-tone="error">
            <AlertCircle size={13} /> {problem}
          </p>
        )}
      </section>

      <section className="settings-card">
        <div className="settings-row">
          <div>
            <div className="t-headline">Level {me.level}</div>
            <div className="t-footnote">
              {Math.max(0, me.nextLevelXp - me.currentXp).toLocaleString()} XP to level {me.level + 1}. Your work in LiferOS, your learning and reading, and the quests and habits in The Temple all earn XP.
            </div>
          </div>
          <span className="settings-status">{me.currentXp.toLocaleString()} XP</span>
        </div>
        <div className="settings-progress" role="progressbar" aria-label={`Progress to level ${me.level + 1}`} aria-valuemin={0} aria-valuemax={me.nextLevelXp} aria-valuenow={me.currentXp}>
          <span style={{ width: `${Math.min(100, (me.currentXp / me.nextLevelXp) * 100)}%` }} />
        </div>
      </section>
    </>
  );
};
