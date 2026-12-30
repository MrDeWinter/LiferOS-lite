import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Command } from 'cmdk';
import {
  Search,
  FileText,
  Sheet,
  Presentation,
  GraduationCap,
  Zap,
  Globe,
  Flame,
  Building2,
  Grid,
  Moon,
  Sun,
  PanelLeft,
  UserRound,
  CornerDownLeft,
  Settings,
  KeyRound,
  Plug,
} from 'lucide-react';
import type { DocumentNote, Notebook, PersonId, UserProfile, WingTab } from '../types';
import type { SettingsSection } from '../lib/settings';
import { gsap, EASE, prefersReducedMotion, useAnimatedPresence } from '../lib/motion';
import { shortName } from '../lib/kanbanPartners';

export const WING_ITEMS: { value: WingTab; label: string; hint: string; icon: React.ReactNode }[] = [
  { value: 'workspace', label: 'Workspace', hint: 'Documents, sheets, slides and boards', icon: <FileText size={15} /> },
  { value: 'academy', label: 'The Academy', hint: 'Games, flashcards and your learning', icon: <GraduationCap size={15} /> },
  { value: 'automation', label: 'Automation', hint: 'Workflows that run by themselves', icon: <Zap size={15} /> },
  { value: 'intelligence', label: 'Odin', hint: 'Live world map and news', icon: <Globe size={15} /> },
  { value: 'temple', label: 'The Temple', hint: 'Quests, levels and habits', icon: <Flame size={15} /> },
  { value: 'company', label: 'The Company', hint: 'Your AI workforce', icon: <Building2 size={15} /> },
];

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const PALETTE_SHORTCUT = isMac ? '⌘K' : 'Ctrl K';

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  documents: DocumentNote[];
  notebooks: Notebook[];
  /** People this computer can switch to (only without an online account). */
  users: Record<string, UserProfile>;
  currentUserId: PersonId;
  theme: 'light' | 'dark';
  sidebarOpen: boolean;
  onGoToWing: (wing: WingTab) => void;
  onOpenDoc: (docId: string) => void;
  onToggleTheme: () => void;
  onToggleSidebar: () => void;
  onSwitchUser: (id: PersonId) => void;
  onOpenSettings: (section?: SettingsSection) => void;
}

const docIcon = (doc: DocumentNote) =>
  doc.kind === 'sheet' ? <Sheet size={15} /> : doc.kind === 'slides' ? <Presentation size={15} /> : <FileText size={15} />;

/**
 * Spotlight-style command palette: jump to any wing or page, or run a
 * common action, from the keyboard (⌘K / Ctrl K) or the toolbar search field.
 */
export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onOpenChange,
  documents,
  notebooks,
  users,
  currentUserId,
  theme,
  sidebarOpen,
  onGoToWing,
  onOpenDoc,
  onToggleTheme,
  onToggleSidebar,
  onSwitchUser,
  onOpenSettings,
}) => {
  const { mounted, ref } = useAnimatedPresence<HTMLDivElement>(open, { origin: 'top center', from: { y: -10 } });
  const scrimRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // ⌘K / Ctrl K toggles from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  useLayoutEffect(() => {
    if (!scrimRef.current) return;
    gsap.to(scrimRef.current, { autoAlpha: open ? 1 : 0, duration: prefersReducedMotion() ? 0.1 : 0.2, ease: EASE.out });
    if (open) requestAnimationFrame(() => inputRef.current?.focus());
  }, [open, mounted]);

  if (!mounted) return null;

  const run = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };
  const notebookName = (id?: string) => notebooks.find((n) => n.id === id)?.name;

  return createPortal(
    <div className="palette-root" onKeyDown={(e) => e.key === 'Escape' && onOpenChange(false)}>
      <div ref={scrimRef} className="palette-scrim" style={{ opacity: 0 }} onClick={() => onOpenChange(false)} />
      <div ref={ref} className="palette menu-surface" role="dialog" aria-modal="true" aria-label="Search LiferOS">
        <Command label="Search LiferOS" loop>
          <div className="palette__field">
            <Search size={17} />
            <Command.Input ref={inputRef} placeholder="Search pages, wings and actions…" />
            <span className="kbd">esc</span>
          </div>
          <Command.List className="palette__list">
            <Command.Empty className="palette__empty">Nothing matches that. Try a page or wing name.</Command.Empty>

            <Command.Group heading="Go to">
              {WING_ITEMS.map((w) => (
                <Command.Item key={w.value} value={`wing ${w.label} ${w.hint}`} onSelect={() => run(() => onGoToWing(w.value))} className="menu-item">
                  <span className="palette__icon">{w.icon}</span>
                  <span className="palette__text">
                    {w.label}
                    <span className="menu-item__sub">{w.hint}</span>
                  </span>
                </Command.Item>
              ))}
            </Command.Group>

            {documents.length > 0 && (
              <Command.Group heading="Pages">
                {documents.map((d) => (
                  <Command.Item
                    key={d.id}
                    value={`page ${d.title} ${notebookName(d.notebookId) || ''} ${d.id}`}
                    onSelect={() => run(() => onOpenDoc(d.id))}
                    className="menu-item"
                  >
                    <span className="palette__icon">{d.icon && d.icon.length <= 3 ? d.icon : docIcon(d)}</span>
                    <span className="palette__text">
                      {d.title || 'Untitled'}
                      {notebookName(d.notebookId) && <span className="menu-item__sub">{notebookName(d.notebookId)}</span>}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            <Command.Group heading="Actions">
              <Command.Item value="action appearance dark light mode theme" onSelect={() => run(onToggleTheme)} className="menu-item">
                <span className="palette__icon">{theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}</span>
                <span className="palette__text">Switch to {theme === 'dark' ? 'light' : 'dark'} mode</span>
              </Command.Item>
              <Command.Item value="action settings preferences" onSelect={() => run(() => onOpenSettings())} className="menu-item">
                <span className="palette__icon"><Settings size={15} /></span>
                <span className="palette__text">Open Settings</span>
              </Command.Item>
              <Command.Item value="action profile name role title avatar me" onSelect={() => run(() => onOpenSettings('profile'))} className="menu-item">
                <span className="palette__icon"><UserRound size={15} /></span>
                <span className="palette__text">Your profile<span className="menu-item__sub">Name, role, title and avatar</span></span>
              </Command.Item>
              <Command.Item value="action api keys connections giphy key settings" onSelect={() => run(() => onOpenSettings('api'))} className="menu-item">
                <span className="palette__icon"><KeyRound size={15} /></span>
                <span className="palette__text">Keys & connections<span className="menu-item__sub">GIPHY and other services</span></span>
              </Command.Item>
              <Command.Item value="action ai connections agents apps mcp business claude permissions" onSelect={() => run(() => onOpenSettings('connections'))} className="menu-item">
                <span className="palette__icon"><Plug size={15} /></span>
                <span className="palette__text">AI connections<span className="menu-item__sub">What The Business and other AI apps may do in LiferOS</span></span>
              </Command.Item>
              <Command.Item value="action skills tools matrix repositories built from" onSelect={() => run(() => onOpenSettings('skills'))} className="menu-item">
                <span className="palette__icon"><Grid size={15} /></span>
                <span className="palette__text">Skills & tools<span className="menu-item__sub">Every tool LiferOS is built from</span></span>
              </Command.Item>
              <Command.Item value="action sidebar hide show" onSelect={() => run(onToggleSidebar)} className="menu-item">
                <span className="palette__icon"><PanelLeft size={15} /></span>
                <span className="palette__text">{sidebarOpen ? 'Hide' : 'Show'} the sidebar</span>
              </Command.Item>
              {Object.values(users)
                .filter((u) => u.id !== currentUserId)
                .map((u) => (
                  <Command.Item key={u.id} value={`action switch person user ${u.name}`} onSelect={() => run(() => onSwitchUser(u.id))} className="menu-item">
                    <span className="palette__icon"><UserRound size={15} /></span>
                    <span className="palette__text">Continue as {shortName(u.name)}</span>
                  </Command.Item>
                ))}
            </Command.Group>
          </Command.List>
          <div className="palette__footer">
            <span><CornerDownLeft size={12} /> to open</span>
            <span>↑↓ to move</span>
            <span style={{ marginLeft: 'auto' }}>{PALETTE_SHORTCUT} anywhere</span>
          </div>
        </Command>
      </div>
    </div>,
    document.body,
  );
};
