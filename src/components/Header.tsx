import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PersonId } from '../types';
import { ChevronDown, Search, Moon, Sun, PanelLeft, Check, Settings, UserRound, UserPlus, LogIn, LogOut, Download } from 'lucide-react';
import { isWebEdition, openDownload } from '../lib/edition';
import { MAX_PEOPLE, type Person } from '../lib/people';
import { openSettings } from '../lib/settings';
import { ThemeMode } from '../lib/theme';
import { gsap, EASE, prefersReducedMotion, useAnimatedPresence } from '../lib/motion';
import { shortName } from '../lib/kanbanPartners';
import { PALETTE_SHORTCUT } from './CommandPalette';
import { ChatButton } from './chat/ChatPanel';
import { NotificationsButton } from './crm/NotificationsPanel';
import { FocusClock } from './focus/FocusClock';
import { MusicPlayer } from './music/MusicPlayer';

interface HeaderProps {
  me: Person;
  people: Person[];
  /** Online: you're your account (sign out). Here: profiles on this computer (switch between them). */
  mode: 'online' | 'local';
  onSwitchPerson: (id: PersonId) => void;
  onSignOut: () => void;
  /** On this computer, when an online account is set up: back to its sign-in screen. */
  onSignIn?: () => void;
  activeWingName: string;
  activeWingHint?: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
}

/**
 * The window toolbar: a floating Liquid Glass bar that content scrolls
 * beneath. Sidebar toggle and page title on the leading edge; search, the
 * focus clock, chat, appearance, notifications and your profile menu (with
 * Settings) on the trailing edge.
 */
export const Header: React.FC<HeaderProps> = ({
  me,
  people,
  mode,
  onSwitchPerson,
  onSignOut,
  onSignIn,
  activeWingName,
  activeWingHint,
  theme,
  onToggleTheme,
  sidebarOpen,
  onToggleSidebar,
  onOpenSearch,
  onOpenSettings,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const pick = (action: () => void) => {
    setMenuOpen(false);
    action();
  };
  const menu = useAnimatedPresence<HTMLDivElement>(menuOpen, { origin: 'top right' });
  const themeIconRef = useRef<HTMLSpanElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);

  // The appearance glyph turns as it swaps (a quick, meaningful cue).
  const firstTheme = useRef(true);
  useLayoutEffect(() => {
    if (firstTheme.current) {
      firstTheme.current = false;
      return;
    }
    if (!themeIconRef.current || prefersReducedMotion()) return;
    gsap.fromTo(themeIconRef.current, { rotate: -90, scale: 0.6, autoAlpha: 0 }, { rotate: 0, scale: 1, autoAlpha: 1, duration: 0.4, ease: EASE.out });
  }, [theme]);

  // The title cross-fades when the wing changes.
  useLayoutEffect(() => {
    if (!titleRef.current || prefersReducedMotion()) return;
    gsap.fromTo(titleRef.current, { autoAlpha: 0, y: 4 }, { autoAlpha: 1, y: 0, duration: 0.3, ease: EASE.out });
  }, [activeWingName]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  return (
    <header className="app-toolbar glass">
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', minWidth: 0 }}>
        <button
          className="icon-btn"
          onClick={onToggleSidebar}
          title={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
          aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
          aria-pressed={sidebarOpen}
        >
          <PanelLeft size={17} />
        </button>
        <div ref={titleRef} className="toolbar-title">
          <span className="t-headline" style={{ fontSize: '0.9375rem' }}>{activeWingName}</span>
          {activeWingHint && <span className="t-subheadline toolbar-hint">{activeWingHint}</span>}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
        <button className="search-field" onClick={onOpenSearch} aria-label="Search LiferOS">
          <Search size={14} />
          <span>Search</span>
          <span className="kbd">{PALETTE_SHORTCUT}</span>
        </button>

        <FocusClock />

        <MusicPlayer />

        <ChatButton />

        <button
          onClick={onToggleTheme}
          className="icon-btn"
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          <span ref={themeIconRef} style={{ display: 'inline-grid' }}>
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </span>
        </button>

        {/* Settings is in the profile menu (and Ctrl ,). */}
        <NotificationsButton />

        <div style={{ position: 'relative' }}>
          <button
            onClick={() => setMenuOpen((v) => !v)}
            className="person-btn"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title={mode === 'local' ? 'Your profile, or continue as someone else' : 'Your profile and account'}
          >
            <span className="person-avatar" data-person={me.id}>{me.avatar}</span>
            <span style={{ fontSize: '0.8125rem', fontWeight: 600 }}>{shortName(me.name)}</span>
            <ChevronDown size={13} color="var(--text-muted)" />
          </button>

          {menu.mounted && (
            <>
              <div style={{ position: 'fixed', inset: 0, zIndex: 'calc(var(--z-menu) - 10)' }} onClick={() => setMenuOpen(false)} />
              <div
                ref={menu.ref}
                role="menu"
                className="menu-surface"
                style={{ position: 'absolute', right: 0, top: 'calc(100% + 8px)', width: 264, zIndex: 'var(--z-menu)' }}
              >
                <div className="menu-person">
                  <span className="person-avatar" data-person={me.id}>{me.avatar}</span>
                  <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                    <span className="menu-person__name">{me.name}</span>
                    <span className="menu-item__sub">{mode === 'online' ? me.email : [me.role, me.title].filter(Boolean).join(' · ') || `Level ${me.level}`}</span>
                  </span>
                </div>
                <button role="menuitem" className="menu-item" onClick={() => pick(() => openSettings('profile'))}>
                  <UserRound size={15} /> Your profile…
                </button>
                <button role="menuitem" className="menu-item" onClick={() => pick(onOpenSettings)}>
                  <Settings size={15} /> Settings…
                </button>
                {/* The website's way to everything that runs on a computer (and to LiferCompanion). */}
                {isWebEdition && (
                  <button role="menuitem" className="menu-item" onClick={() => pick(openDownload)}>
                    <Download size={15} /> Get the desktop app…
                  </button>
                )}
                {mode === 'local' && (
                  <>
                    <div className="menu-separator" />
                    {people.length > 1 && <div className="menu-label">Continue as</div>}
                    {people.length > 1 && people.map((u) => (
                      <button key={u.id} role="menuitemradio" aria-checked={u.id === me.id} className="menu-item" onClick={() => pick(() => onSwitchPerson(u.id))}>
                        <span className="person-avatar" data-person={u.id}>{u.avatar}</span>
                        <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
                          <span>{shortName(u.name) || 'New profile'}</span>
                          <span className="menu-item__sub">{u.setUp ? `Level ${u.level}` : 'Not set up yet'}</span>
                        </span>
                        {u.id === me.id && <Check size={14} />}
                      </button>
                    ))}
                    {people.length < MAX_PEOPLE && (
                      <button role="menuitem" className="menu-item" onClick={() => pick(() => openSettings('people'))}>
                        <UserPlus size={15} /> Add someone on this computer…
                      </button>
                    )}
                    {onSignIn && (
                      <>
                        <div className="menu-separator" />
                        <button role="menuitem" className="menu-item" onClick={() => pick(onSignIn)}>
                          <LogIn size={15} /> Sign in to your account…
                        </button>
                      </>
                    )}
                  </>
                )}
                {mode === 'online' && (
                  <>
                    <div className="menu-separator" />
                    <button role="menuitem" className="menu-item" onClick={() => pick(onSignOut)}>
                      <LogOut size={15} /> Sign out
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
};
