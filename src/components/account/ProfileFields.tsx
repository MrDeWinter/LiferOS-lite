import React from 'react';
import { Check, ImagePlus, Trash2 } from 'lucide-react';
import { MAX_PICTURE_CHARS, PERSON_COLORS, initialsOf } from '../../lib/people';
import { profilePicture } from '../../lib/images';
import { countryOptions, currencyOptions } from '../../data/regions';
import type { PersonColor } from '../../types';

/**
 * The pieces of a profile people fill in themselves, shared by "Set up your
 * profile" and Settings → Profile / Language & region.
 */

export const AVATAR_EMOJI = ['🙂', '😎', '🦊', '🐻', '🐼', '🦁', '🐯', '🦉', '🐙', '🌿', '🌻', '🌊', '🔥', '⚡', '🌙', '⭐', '🚀', '🎯', '🎨', '🎧', '📚', '☕', '🛡️'];

/** An avatar of one or two capital letters follows the name as it changes. */
export const usesInitials = (avatar: string) => !avatar || /^[A-Z?]{1,2}$/.test(avatar);

const colorVars = (color: PersonColor) => {
  const c = PERSON_COLORS.find((x) => x.value === color) ?? PERSON_COLORS[0];
  return { '--p1': c.p1, '--p2': c.p2 } as React.CSSProperties;
};

/** A person's avatar in a colour that may not be saved yet (previews); their photo when they have one. */
export const AvatarPreview: React.FC<{ avatar: string; name: string; color: PersonColor; picture?: string; size?: number }> = ({ avatar, name, color, picture, size = 56 }) => (
  <span
    className="person-avatar"
    aria-hidden="true"
    data-picture={picture ? '' : undefined}
    style={{ ...colorVars(color), width: size, height: size, fontSize: size * 0.42, ...(picture ? { backgroundImage: `url("${picture}")` } : {}) }}
  >
    {usesInitials(avatar) ? initialsOf(name) : avatar}
  </span>
);

/**
 * Your own photo in place of the avatar: chosen from this computer, cropped to its middle square and made small
 * (lib/images.ts profilePicture). Remove goes back to the avatar.
 */
export const PictureChoice: React.FC<{ picture?: string; onChange: (picture: string) => Promise<string | null> | void; disabled?: string | null }> = ({
  picture,
  onChange,
  disabled,
}) => {
  const input = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const choose = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setProblem(null);
    try {
      setProblem((await onChange(await profilePicture(file, MAX_PICTURE_CHARS))) ?? null);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  return (
    <div className="picture-choice">
      <div className="picture-choice__row">
        <button type="button" className="btn-modern-secondary" onClick={() => input.current?.click()} disabled={busy || Boolean(disabled)}>
          <ImagePlus size={14} /> {busy ? 'Making it smaller…' : picture ? 'Change photo…' : 'Add a photo…'}
        </button>
        {picture && (
          <button type="button" className="btn-modern-ghost" onClick={() => void Promise.resolve(onChange('')).then((p) => setProblem(p ?? null))} disabled={busy || Boolean(disabled)}>
            <Trash2 size={14} /> Remove
          </button>
        )}
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => void choose(e.target.files?.[0])} />
      </div>
      {(problem || disabled) && (
        <p className="settings-note" data-tone={problem ? 'error' : undefined}>
          {problem ?? disabled}
        </p>
      )}
    </div>
  );
};

export const AvatarChoices: React.FC<{ name: string; value: string; color: PersonColor; onChange: (avatar: string) => void }> = ({ name, value, color, onChange }) => {
  const initials = initialsOf(name);
  return (
    <div className="avatar-choices" role="radiogroup" aria-label="Avatar">
      <button type="button" role="radio" aria-checked={usesInitials(value)} className="avatar-choice" style={colorVars(color)} onClick={() => onChange(initials === '?' ? '' : initials)} title="Your initials">
        {initials}
      </button>
      {AVATAR_EMOJI.map((emoji) => (
        <button key={emoji} type="button" role="radio" aria-checked={value === emoji} className="avatar-choice" style={colorVars(color)} onClick={() => onChange(emoji)}>
          {emoji}
        </button>
      ))}
    </div>
  );
};

export const ColorChoices: React.FC<{ value: PersonColor; onChange: (color: PersonColor) => void }> = ({ value, onChange }) => (
  <div className="color-choices" role="radiogroup" aria-label="Colour">
    {PERSON_COLORS.map((c) => (
      <button
        key={c.value}
        type="button"
        role="radio"
        aria-checked={value === c.value}
        aria-label={c.label}
        title={c.label}
        className="color-choice"
        style={{ background: `linear-gradient(145deg, ${c.p1}, ${c.p2})` }}
        onClick={() => onChange(c.value)}
      >
        {value === c.value && <Check size={13} strokeWidth={3} />}
      </button>
    ))}
  </div>
);

export const CountrySelect: React.FC<{ value: string; onChange: (code: string) => void; className: string; id?: string }> = ({ value, onChange, className, id }) => (
  <select id={id} className={className} value={value} onChange={(e) => onChange(e.target.value)} aria-label={id ? undefined : 'Where you live'}>
    <option value="">Not set</option>
    {countryOptions().map((c) => (
      <option key={c.value} value={c.value}>
        {c.label}
      </option>
    ))}
  </select>
);

export const CurrencySelect: React.FC<{ value: string; onChange: (code: string) => void; className: string; id?: string }> = ({ value, onChange, className, id }) => {
  const { common, others } = currencyOptions();
  return (
    <select id={id} className={className} value={value} onChange={(e) => onChange(e.target.value)} aria-label={id ? undefined : 'Currency'}>
      <optgroup label="Common">
        {common.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </optgroup>
      <optgroup label="All currencies">
        {others.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </optgroup>
    </select>
  );
};
