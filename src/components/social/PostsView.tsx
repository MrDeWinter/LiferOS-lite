import React, { useMemo, useState } from 'react';
import { AlertTriangle, Bot, Check, ChevronDown, Copy, ExternalLink, MoreHorizontal, Pencil, Plus, Search, Send, Tag, Trash2, Undo2, X } from 'lucide-react';
import type { PersonId } from '../../types';
import { confirmAction } from '../../lib/confirm';
import { useCrmValue } from '../../lib/crm/store';
import { approveRequest, declineRequest } from '../../lib/connector/executor';
import { PROVIDERS } from '../../lib/social/providers';
import { publishPost } from '../../lib/social/publisher';
import { duplicateOf, headline, isEditable, searchText } from '../../lib/social/rules';
import { changePost, deletePosts, newPostId, savePost, useSocialData, useSocialDevice } from '../../lib/social/store';
import type { PostStatus, SocialPost } from '../../lib/social/types';
import { SegmentedControl } from '../ui/SegmentedControl';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { AccountAvatar, StatusPill, relativeText, whenText } from './parts';
import { TagDot, TagsDialog } from './TagsDialog';
import { Spot } from '../illustrations/Spot';

/** Social → Posts: every post, newest first, with what became of it on each account. */

type Group = 'all' | 'draft' | 'scheduled' | 'posted' | 'attention';

const GROUPS: Record<Group, PostStatus[] | null> = {
  all: null,
  draft: ['draft'],
  scheduled: ['scheduled', 'publishing'],
  posted: ['published'],
  attention: ['failed', 'partly', 'missed'],
};

export const NEEDS_YOU: PostStatus[] = ['failed', 'partly', 'missed'];

/** A count after a tab's name, with room around it. */
const count = (n: number, alert = false) => (n ? <span className="social-seg-count" data-alert={alert ? '' : undefined}>{n}</span> : undefined);

export const PostsView: React.FC<{ personId: PersonId; onCompose: (post?: SocialPost) => void; initialGroup?: Group }> = ({ personId, onCompose, initialGroup = 'all' }) => {
  const { posts, tags, status } = useSocialData(personId);
  const { accounts } = useSocialDevice(personId);
  const [group, setGroup] = useState<Group>(initialGroup);
  const [query, setQuery] = useState('');
  const [account, setAccount] = useState('');
  const [tag, setTag] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [managingTags, setManagingTags] = useState(false);
  const notifications = useCrmValue((s) => s.notifications);

  const counts = useMemo(() => {
    const count = (g: Group) => (GROUPS[g] ? posts.filter((p) => GROUPS[g]!.includes(p.status)).length : posts.length);
    return { all: count('all'), draft: count('draft'), scheduled: count('scheduled'), posted: count('posted'), attention: count('attention') };
  }, [posts]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((p) => (!GROUPS[group] || GROUPS[group]!.includes(p.status)) && (!account || p.accountIds.includes(account)) && (!tag || p.tagIds.includes(tag)) && (!q || searchText(p).includes(q)));
  }, [posts, group, account, tag, query]);

  const remove = async (post: SocialPost) => {
    const out = post.accountIds.filter((id) => post.results[id]?.state === 'done').length;
    const ok = await confirmAction({
      title: 'Delete this post?',
      description: out ? 'It stays on the networks it was posted to: deleting it here only removes it from LiferOS.' : 'It’s only in LiferOS, so nothing else changes.',
      confirmLabel: 'Delete',
    });
    if (ok) void deletePosts(personId, [post.id]);
  };

  const postNow = async (post: SocialPost, again = false) => {
    const names = post.accountIds.map((id) => accounts.find((a) => a.id === id)).filter(Boolean).map((a) => `${PROVIDERS[a!.provider].name} (${a!.handle})`);
    const ok = await confirmAction({
      title: again ? 'Try again?' : 'Post this now?',
      description: `${again ? 'LiferOS tries the accounts it didn’t manage, ' : 'It goes out right away, '}publicly, on ${names.join(', ') || 'its accounts'}.`,
      confirmLabel: again ? 'Try again' : 'Post now',
      destructive: false,
    });
    if (ok) void publishPost(personId, post.id, { manual: true });
  };

  const duplicate = (post: SocialPost) => {
    const copy = duplicateOf(post, newPostId(), new Date().toISOString());
    void savePost(personId, copy).then(() => onCompose(copy));
  };

  const unschedule = (post: SocialPost) => void changePost(personId, post.id, (p) => (p.status === 'scheduled' ? { ...p, status: 'draft', updatedAt: new Date().toISOString() } : null));

  return (
    <div className="crm-view">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <span className="crm-breadcrumbs__current">Posts</span>
        </nav>
        <div className="crm-page-header__actions">
          <button type="button" className="btn-modern-ghost" onClick={() => setManagingTags(true)}>
            <Tag size={13} /> Tags
          </button>
          <button type="button" className="btn-modern-primary" onClick={() => onCompose()}>
            <Plus size={14} /> New post
          </button>
        </div>
      </header>

      {counts.attention > 0 && group !== 'attention' && (
        <p className="crm-banner" data-tone="error" role="status">
          <AlertTriangle size={14} /> {counts.attention} post{counts.attention === 1 ? ' needs' : 's need'} you: one didn’t go out, or its time passed while LiferOS was closed.{' '}
          <button type="button" className="social-link" onClick={() => setGroup('attention')}>
            Show {counts.attention === 1 ? 'it' : 'them'}
          </button>
        </p>
      )}

      <div className="crm-toolbar social-toolbar">
        <SegmentedControl
          ariaLabel="Which posts"
          size="small"
          value={group}
          onChange={setGroup}
          options={[
            { value: 'all', label: 'All', badge: count(counts.all) },
            { value: 'draft', label: 'Drafts', badge: count(counts.draft) },
            { value: 'scheduled', label: 'Scheduled', badge: count(counts.scheduled) },
            { value: 'posted', label: 'Posted', badge: count(counts.posted) },
            { value: 'attention', label: 'Needs you', badge: count(counts.attention, true) },
          ]}
        />
        <div className="crm-toolbar__right social-toolbar__filters">
          <label className="social-search">
            <Search size={13} aria-hidden="true" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search posts" aria-label="Search posts" />
          </label>
          <select className="crm-input crm-select" value={account} onChange={(e) => setAccount(e.target.value)} aria-label="Account">
            <option value="">All accounts</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {PROVIDERS[a.provider].name}
              </option>
            ))}
          </select>
          {tags.length > 0 && (
            <select className="crm-input crm-select" value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Tag">
              <option value="">All tags</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      <div className="crm-view__body social-scroll">
        {status === 'unavailable' && (
          <p className="crm-banner" data-tone="error">
            This browser won’t keep posts between visits (private window, or site data blocked), so they last only until the tab closes.
          </p>
        )}
        {shown.length === 0 ? (
          <div className="crm-empty">
            <Spot kind={posts.length === 0 ? 'schedule' : 'search'} />
            <strong>{posts.length === 0 ? 'No posts yet' : 'Nothing matches'}</strong>
            <p>{posts.length === 0 ? 'Write one post and send it to all your accounts, now or at a time you choose.' : 'Try another filter.'}</p>
            {posts.length === 0 && (
              <button type="button" className="btn-modern-primary" onClick={() => onCompose()}>
                <Plus size={14} /> New post
              </button>
            )}
          </div>
        ) : (
          <ul className="social-posts">
            {shown.map((post) => {
              const request = post.request && notifications.find((n) => n.id === post.request?.notificationId && n.approval?.state === 'waiting');
              const canEdit = isEditable(post);
              const expanded = open === post.id;
              return (
                <li key={post.id} className="social-post" data-status={post.status}>
                  <div className="social-post__main">
                    <div className="social-post__top">
                      <StatusPill status={post.status} />
                      {post.madeBy && (
                        <span className="social-post__agent" title="Made by an agent">
                          <Bot size={12} /> {post.madeBy.agent}
                        </span>
                      )}
                      <span className="social-post__when">
                        {post.status === 'published' || post.status === 'partly' ? whenText(post.publishedAt ?? post.scheduledAt) : post.scheduledAt ? `${whenText(post.scheduledAt)} · ${relativeText(post.scheduledAt)}` : 'No time set'}
                      </span>
                    </div>
                    <button type="button" className="social-post__text" onClick={() => (canEdit ? onCompose(post) : setOpen(expanded ? null : post.id))}>
                      {headline(post, 220)}
                    </button>
                    <div className="social-post__meta">
                      <span className="social-post__accounts">
                        {post.accountIds.map((id) => {
                          const a = accounts.find((x) => x.id === id);
                          return a ? <AccountAvatar key={id} account={a} size={22} /> : <span key={id} className="social-post__gone" title="Account removed">?</span>;
                        })}
                      </span>
                      {post.tagIds.map((id) => {
                        const t = tags.find((x) => x.id === id);
                        return t ? (
                          <span key={id} className="social-tagpill">
                            <TagDot color={t.color} /> {t.name}
                          </span>
                        ) : null;
                      })}
                      {post.original.parts.length > 1 && <span className="social-note">Thread of {post.original.parts.length}</span>}
                    </div>
                    {request && (
                      <div className="social-request" role="group" aria-label="An agent is waiting for your answer">
                        <span>
                          <Bot size={13} /> {post.request!.agent} {post.request!.want === 'publish-now' ? 'wants to post this now' : 'wants this to go out on its schedule'}.
                        </span>
                        <button type="button" className="btn-modern-primary" onClick={() => void approveRequest(personId, request.id)}>
                          <Check size={13} /> Approve
                        </button>
                        <button
                          type="button"
                          className="btn-modern-secondary"
                          onClick={() => {
                            declineRequest(personId, request.id);
                            void changePost(personId, post.id, (p) => ({ ...p, request: undefined }));
                          }}
                        >
                          <X size={13} /> Decline
                        </button>
                      </div>
                    )}
                    {(expanded || NEEDS_YOU.includes(post.status) || post.status === 'publishing') && (
                      <ul className="social-results">
                        {post.accountIds.map((id) => {
                          const a = accounts.find((x) => x.id === id);
                          const r = post.results[id];
                          if (!r && post.status !== 'failed' && post.status !== 'partly' && post.status !== 'published') return null;
                          const link = r?.posted[0]?.url;
                          return (
                            <li key={id} data-state={r?.state ?? 'waiting'}>
                              <span className="social-results__who">{a ? `${a.name} · ${PROVIDERS[a.provider].name}` : 'Removed account'}</span>
                              <span className="social-results__says">
                                {r?.state === 'done'
                                  ? 'Posted'
                                  : r?.state === 'failed'
                                    ? r.error ?? 'Didn’t post'
                                    : r?.retryAt
                                      ? `${r.error ?? 'Trying again'} Next try ${relativeText(r.retryAt)}.`
                                      : 'Waiting'}
                              </span>
                              {link && (
                                <a href={link} target="_blank" rel="noreferrer" className="social-results__link">
                                  Open <ExternalLink size={11} />
                                </a>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                  <div className="social-post__actions">
                    {(post.status === 'failed' || post.status === 'partly') && (
                      <button type="button" className="btn-modern-secondary" onClick={() => void postNow(post, true)}>
                        Try again
                      </button>
                    )}
                    {post.status === 'missed' && (
                      <button type="button" className="btn-modern-secondary" onClick={() => void postNow(post)}>
                        <Send size={13} /> Post now
                      </button>
                    )}
                    {!canEdit && (
                      <button type="button" className="crm-icon-btn" onClick={() => setOpen(expanded ? null : post.id)} aria-label={expanded ? 'Hide details' : 'Show details'} aria-expanded={expanded}>
                        <ChevronDown size={14} style={{ transform: expanded ? 'rotate(180deg)' : undefined }} />
                      </button>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <button type="button" className="crm-icon-btn" aria-label="More">
                            <MoreHorizontal size={15} />
                          </button>
                        }
                      />
                      <DropdownMenuContent align="end">
                        {canEdit && (
                          <DropdownMenuItem onClick={() => onCompose(post)}>
                            <Pencil size={14} /> Edit
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem onClick={() => duplicate(post)}>
                          <Copy size={14} /> Duplicate
                        </DropdownMenuItem>
                        {(post.status === 'draft' || post.status === 'scheduled' || post.status === 'missed') && (
                          <DropdownMenuItem onClick={() => void postNow(post)}>
                            <Send size={14} /> Post now
                          </DropdownMenuItem>
                        )}
                        {post.status === 'scheduled' && (
                          <DropdownMenuItem onClick={() => unschedule(post)}>
                            <Undo2 size={14} /> Back to draft
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => void remove(post)}>
                          <Trash2 size={14} /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {managingTags && <TagsDialog open onClose={() => setManagingTags(false)} personId={personId} tags={tags} postsWith={(id) => posts.filter((p) => p.tagIds.includes(id)).length} />}
    </div>
  );
};
