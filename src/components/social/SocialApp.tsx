import React, { useEffect, useState } from 'react';
import { BarChart3, BookMarked, CalendarDays, Images, Megaphone, Newspaper, Plus, Users } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { useMyCrm } from '../../lib/crm/useMyCrm';
import { useCrmValue } from '../../lib/crm/store';
import { useSocialData, useSocialDevice } from '../../lib/social/store';
import type { SocialPost } from '../../lib/social/types';
import { AccountsView } from './AccountsView';
import { CalendarView } from './CalendarView';
import { ComposerDialog, type ComposerStart } from './ComposerDialog';
import { LibraryView } from './LibraryView';
import { MediaView } from './MediaView';
import { NEEDS_YOU, PostsView } from './PostsView';
import { ReportsView } from './ReportsView';
import '../crm/crm.css';
import './social.css';

/**
 * Workspace → Social: write a post once, send it to your accounts now or at a time you choose, and see what became
 * of it. In the same kind of frame as the CRM and Mail. Posts go out from the sender's open LiferOS (the publisher
 * is mounted by SocialEverywhere); the networks are reached through LiferOS's social relay; accounts' sign-ins stay
 * on this device. Agents in The Company and AI apps work with it through the Social connector area.
 */

type View = 'posts' | 'calendar' | 'pictures' | 'library' | 'reports' | 'accounts';
const VIEWS: View[] = ['posts', 'calendar', 'pictures', 'library', 'reports', 'accounts'];
const viewKey = (personId: string) => `liferos.social.view.v1.${personId}`;

function startView(personId: string, hasAccounts: boolean): View {
  if (!hasAccounts) return 'accounts';
  try {
    const saved = localStorage.getItem(viewKey(personId));
    if (saved && VIEWS.includes(saved as View)) return saved as View;
  } catch {
    // storage blocked
  }
  return 'posts';
}

export const SocialApp: React.FC = () => {
  const { me } = usePeople();
  // The CRM is loaded for the approvals an agent's request waits in (CRM → Notifications); Social works without it.
  useMyCrm();
  const device = useSocialDevice(me.id);
  const { posts } = useSocialData(me.id);
  const [view, setView] = useState<View>(() => startView(me.id, device.accounts.length > 0));
  const [composing, setComposing] = useState<ComposerStart | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(viewKey(me.id), view);
    } catch {
      // storage blocked
    }
  }, [view, me.id]);

  const attention = posts.filter((p) => NEEDS_YOU.includes(p.status)).length;
  const asks = useCrmValue((s) => s.notifications);
  // A request counts while the person hasn't answered it (one answered in the notifications is over, whatever the post says).
  const waiting = posts.filter((p) => p.request && asks.some((n) => n.id === p.request!.notificationId && n.approval?.state === 'waiting')).length;
  // A post written from Accounts or Pictures lands in Posts, where its outcome shows.
  const compose = (post?: SocialPost) => {
    if (view === 'accounts' || view === 'pictures' || view === 'library' || view === 'reports') setView('posts');
    setComposing({ post });
  };

  const item = (id: View, label: string, icon: React.ReactNode, count?: number, tone?: 'alert') => (
    <button type="button" className="crm-sidebar__item" data-active={view === id ? '' : undefined} aria-current={view === id ? 'page' : undefined} onClick={() => setView(id)}>
      <span className="crm-sidebar__icon">{icon}</span>
      <span className="crm-sidebar__label">{label}</span>
      {!!count && (
        <span className="crm-sidebar__count" data-tone={tone} aria-label={`${count} ${tone ? 'need you' : ''}`}>
          {count}
        </span>
      )}
    </button>
  );

  return (
    <div className="crm-shell">
      <div className="crm-app hud-panel social-app">
        <aside className="crm-sidebar" aria-label="Social">
          <div className="crm-sidebar__space" role="presentation">
            <span className="crm-sidebar__space-icon" aria-hidden="true">
              <Megaphone size={15} />
            </span>
            <span className="crm-sidebar__space-text">
              <span className="crm-sidebar__space-name">Social</span>
              <span className="crm-sidebar__space-privacy">
                <span>{device.accounts.length === 0 ? 'No accounts yet' : `${device.accounts.length} account${device.accounts.length === 1 ? '' : 's'} on this device`}</span>
              </span>
            </span>
          </div>
          <button type="button" className="btn-modern-primary mail-sidebar__write" onClick={() => (device.accounts.length ? compose() : setView('accounts'))}>
            <Plus size={15} /> New post
          </button>
          <nav className="crm-sidebar__nav" aria-label="Social">
            {item('posts', 'Posts', <Newspaper size={16} />, attention + waiting || undefined, 'alert')}
            {item('calendar', 'Calendar', <CalendarDays size={16} />)}
            {item('pictures', 'Pictures', <Images size={16} />)}
            {item('library', 'Library', <BookMarked size={16} />)}
            {item('reports', 'Reports', <BarChart3 size={16} />)}
            {item('accounts', 'Accounts', <Users size={16} />, device.accounts.filter((a) => a.needsSignIn).length || undefined, 'alert')}
          </nav>
        </aside>
        <main className="crm-main">
          {view === 'posts' && <PostsView personId={me.id} onCompose={compose} />}
          {view === 'calendar' && <CalendarView personId={me.id} onCompose={compose} onNew={(day, time) => setComposing({ day, time })} />}
          {view === 'pictures' && <MediaView personId={me.id} />}
          {view === 'library' && <LibraryView personId={me.id} />}
          {view === 'reports' && <ReportsView personId={me.id} />}
          {view === 'accounts' && <AccountsView />}
        </main>
      </div>
      {composing && <ComposerDialog key={composing.post?.id ?? `${composing.day}-new`} personId={me.id} start={composing} onClose={() => setComposing(null)} />}
    </div>
  );
};
