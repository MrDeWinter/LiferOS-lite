import React, { useEffect, useState } from 'react';
import type { PersonId } from '../../types';
import { dateLocale } from '../../lib/region';
import { PROVIDERS } from '../../lib/social/providers';
import { mediaUrl } from '../../lib/social/store';
import type { PostStatus, SocialAccount, SocialProviderId } from '../../lib/social/types';

/** Small parts Social's screens share: a post's status, an account's chip, a picture from the library, a time in words. */

export const STATUS: Record<PostStatus, { label: string; color: string }> = {
  draft: { label: 'Draft', color: 'gray' },
  scheduled: { label: 'Scheduled', color: 'blue' },
  publishing: { label: 'Posting', color: 'amber' },
  published: { label: 'Posted', color: 'green' },
  partly: { label: 'Partly posted', color: 'amber' },
  failed: { label: 'Didn’t post', color: 'red' },
  missed: { label: 'Missed', color: 'orange' },
};

export const StatusPill: React.FC<{ status: PostStatus }> = ({ status }) => (
  <span className="crm-pill" data-color={STATUS[status].color}>
    <span className="crm-pill__dot" />
    {STATUS[status].label}
  </span>
);

const initial = (name: string) => (name.replace(/^@/, '').trim()[0] ?? '?').toUpperCase();

/** An account's picture, or its first letter, with the network it is on. */
export const AccountAvatar: React.FC<{ account: Pick<SocialAccount, 'provider' | 'name' | 'picture'>; size?: number }> = ({ account, size = 28 }) => {
  const [broken, setBroken] = useState(false);
  return (
    <span className="social-avatar" data-network={account.provider} style={{ width: size, height: size, fontSize: size * 0.42 }} title={PROVIDERS[account.provider].name}>
      {account.picture && !broken ? <img src={account.picture} alt="" onError={() => setBroken(true)} referrerPolicy="no-referrer" /> : initial(account.name)}
      <span className="social-avatar__net" aria-hidden="true">
        {account.provider === 'threads' ? '@' : PROVIDERS[account.provider].name[0]}
      </span>
    </span>
  );
};

export const AccountChip: React.FC<{ account: SocialAccount; selected?: boolean; onClick?: () => void; disabledReason?: string }> = ({ account, selected, onClick, disabledReason }) => (
  <button
    type="button"
    className="social-chip"
    data-selected={selected ? '' : undefined}
    data-warn={account.needsSignIn ? '' : undefined}
    aria-pressed={onClick ? Boolean(selected) : undefined}
    disabled={!onClick}
    onClick={onClick}
    title={disabledReason ?? `${PROVIDERS[account.provider].name} · ${account.handle}`}
  >
    <AccountAvatar account={account} size={22} />
    <span className="social-chip__name">{account.name}</span>
    {account.needsSignIn && <span className="social-chip__flag">Sign in again</span>}
  </button>
);

/** A picture from the library as a thumbnail. */
export const Thumb: React.FC<{ personId: PersonId; id: string; alt?: string; className?: string }> = ({ personId, id, alt, className }) => {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let live = true;
    void mediaUrl(personId, id).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [personId, id]);
  return url ? <img className={className ?? 'social-thumb'} src={url} alt={alt ?? ''} /> : <span className={className ?? 'social-thumb'} data-empty="" />;
};

/** "Sat 24 Oct, 09:30" on the person's clock and in their language. */
export function whenText(iso: string | undefined, withYear = false): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), hour: '2-digit', minute: '2-digit' });
}

/** In how long or how long ago, in a few words. */
export function relativeText(iso: string, now = Date.now()): string {
  const ms = Date.parse(iso) - now;
  const abs = Math.abs(ms);
  const minutes = Math.round(abs / 60_000);
  const text = minutes < 1 ? 'a moment' : minutes < 60 ? `${minutes} min` : minutes < 60 * 36 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} days`;
  return ms >= 0 ? `in ${text}` : `${text} ago`;
}

export const providerOptions = (ids: SocialProviderId[]) => ids.map((id) => ({ value: id, label: PROVIDERS[id].name }));
