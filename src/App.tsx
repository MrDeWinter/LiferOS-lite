import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { WorkspaceWing } from './components/wings/WorkspaceWing';
import { AcademyWing } from './components/wings/AcademyWing';
import { TempleWing } from './components/wings/TempleWing';
import { CrmApp } from './components/crm/CrmApp';
import { MailApp } from './components/mail/MailApp';
import { MailEverywhere } from './components/mail/MailEverywhere';
import { CalendarEverywhere } from './components/calendar/CalendarEverywhere';
import { CalendarApp } from './components/calendar/CalendarApp';
import { SocialApp } from './components/social/SocialApp';
import { SocialEverywhere } from './components/social/SocialEverywhere';
import { ChatHost } from './components/chat/ChatPanel';
import { DesktopOnlyWing } from './components/download/DesktopOnly';
import { DownloadPage } from './components/download/DownloadPage';
import { DOWNLOAD_HASH, OPEN_DOWNLOAD_EVENT, isWebEdition, needsDesktop } from './lib/edition';

import { DocumentNote, WingTab, Notebook, WorkspacePage } from './types';

import ClickSpark from './components/ClickSpark';
import ShapeGrid from './components/ShapeGrid';
import { TooltipProvider } from './components/ui/tooltip';
import { useWorkspaceData } from './lib/useWorkspaceData';
import { ThemeMode, ThemePreference, applyTheme, getInitialTheme, getThemePreference, onSystemThemeChange } from './lib/theme';
import { CommandPalette, WING_ITEMS } from './components/CommandPalette';
import { gsap, EASE, prefersReducedMotion, revealElements, useGSAP } from './lib/motion';
import { SettingsDialog } from './components/settings/SettingsDialog';
import { ConfirmDialogHost } from './components/ui/ConfirmDialogHost';
import { OPEN_SETTINGS_EVENT, OPEN_WING_EVENT, OPEN_WORKSPACE_PAGE_EVENT, openSettings, type SettingsSection } from './lib/settings';
import { localActiveId, setStayLocal, switchLocalPerson, type PeopleState } from './lib/people';
import { connectBoardsOnline, disconnectBoardsOnline, onBoardsProblem } from './lib/kanbanStore';
import { connectWorlds } from './lib/worlds/store';
import { setNavPerson } from './lib/worlds/nav';
import { connectAcademyOnline, disconnectAcademyOnline, setLocalAcademyPerson } from './lib/academyProgress';
import { connectPhoneTexts } from './lib/relay/phoneTexts';
import { TempleEverywhere } from './components/temple/TempleEverywhere';
import { VaultHost } from './components/vault/VaultHost';
import { GamesTogetherHost } from './components/games/GamesTogetherHost';
import { RitualHost } from './components/temple/RitualHost';
import { localWorkspaceSummary, moveWorkspaceOnline, wasWorkspaceMoved, type LocalWorkspaceSummary } from './lib/workspaceMove';
import { pageAccess } from './lib/pageAccess';
import { positionChanges } from './lib/notebooks';
import { InvestigateHost } from './components/workspace/InvestigateDialog';
import { isCase, saveToCase } from './lib/osint/cases';
import { CloudUpload, AlertTriangle, Building2, Zap } from 'lucide-react';
import { PartGate } from './components/download/PartSetup';
import { DesktopWelcome } from './components/download/DesktopWelcome';
import { CompanionHost } from './components/phone/CompanionHost';
import { isCompanionHost } from './lib/companion/host';
import { setActiveRegion } from './lib/region';
import { IdentityGate } from './components/account/IdentityGate';
import { PeopleColors } from './components/account/PeopleColors';
import { ErrorBoundary } from './components/ErrorBoundary';

// What runs on the person's computer loads when it's opened: Odin's globe, The Business's board and Automation are
// big, and the website (src/lib/edition.ts) never loads them, or the desktop's phone and AI-app hosts, at all.
const AutomationWing = lazy(() => import('./components/wings/AutomationWing').then((m) => ({ default: m.AutomationWing })));
const IntelligenceWing = lazy(() => import('./components/wings/IntelligenceWing').then((m) => ({ default: m.IntelligenceWing })));
const CompanyWing = lazy(() => import('./components/wings/CompanyWing').then((m) => ({ default: m.CompanyWing })));
const PhoneEverywhere = lazy(() => import('./components/phone/PhoneEverywhere').then((m) => ({ default: m.PhoneEverywhere })));
const ConnectorEverywhere = lazy(() => import('./components/connector/ConnectorEverywhere').then((m) => ({ default: m.ConnectorEverywhere })));

const WING_LOADING = <div className="hud-panel" style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>Opening…</div>;

const SIDEBAR_KEY = 'liferos.sidebar';
const WORKSPACE_PAGE_KEY = 'liferos.workspace.page';

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode: the choice just isn't remembered */
  }
}
const SIDEBAR_INSET_CLOSED = '12px';

/**
 * LiferOS: one sign-in for all of it (when the online account is set up),
 * then "Set up your profile" the first time, then the app as that person.
 * Without an online account it opens on this computer's own profiles.
 */
export const App: React.FC = () => (
  <IdentityGate>
    {(people) => (
      <>
        <PeopleColors people={people.people} />
        <LiferosApp people={people} />
      </>
    )}
  </IdentityGate>
);

const LiferosApp: React.FC<{ people: PeopleState }> = ({ people }) => {
  const { me, mode, client } = people;
  const online = mode === 'online' && client !== null;
  // Dates, weeks and currencies follow whoever is using LiferOS, and so does Academy progress on this computer.
  setActiveRegion(me.region);
  setLocalAcademyPerson(me.id);

  // Paperclip (The Company) keeps its pages in the address bar (/LIF/dashboard…),
  // so a reload on one of those reopens the Company wing; otherwise Workspace.
  const [activeTab, setActiveTabState] = useState<WingTab>(() =>
    window.location.pathname !== '/' && !isWebEdition ? 'company' : 'workspace'
  );

  // The Download page (#download): the desktop app and LiferCompanion. Going to any wing leaves it.
  const [showDownload, setShowDownload] = useState(() => window.location.hash === DOWNLOAD_HASH);
  const setActiveTab = useCallback((tab: WingTab) => {
    setShowDownload(false);
    setActiveTabState(tab);
  }, []);
  useEffect(() => {
    const onOpen = () => {
      setShowDownload(true);
      if (window.location.hash !== DOWNLOAD_HASH) window.history.pushState(null, '', `${window.location.pathname}${window.location.search}${DOWNLOAD_HASH}`);
    };
    const onHash = () => setShowDownload(window.location.hash === DOWNLOAD_HASH);
    window.addEventListener(OPEN_DOWNLOAD_EVENT, onOpen);
    window.addEventListener('hashchange', onHash);
    window.addEventListener('popstate', onHash);
    return () => {
      window.removeEventListener(OPEN_DOWNLOAD_EVENT, onOpen);
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('popstate', onHash);
    };
  }, []);
  useEffect(() => {
    if (!showDownload && window.location.hash === DOWNLOAD_HASH) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  }, [showDownload]);
  // Paperclip's pages are real URLs; once another wing is open, the address bar
  // is LiferOS's again (a reload there should reopen that wing, not Paperclip).
  useEffect(() => {
    if (activeTab !== 'company' && window.location.pathname !== '/') {
      window.history.replaceState(null, '', `/${window.location.search}${window.location.hash}`);
    }
  }, [activeTab]);
  // Workspace's sub-pages (Pages / CRM), remembered across reloads. A CRM link
  // in the address bar (#crm/…) opens the CRM directly.
  const [workspacePage, setWorkspacePage] = useState<WorkspacePage>(() => {
    if (window.location.hash.startsWith('#crm/')) return 'crm';
    const stored = readStored(WORKSPACE_PAGE_KEY);
    return stored === 'crm' || stored === 'mail' || stored === 'calendar' || stored === 'social' ? stored : 'pages';
  });
  useEffect(() => writeStored(WORKSPACE_PAGE_KEY, workspacePage), [workspacePage]);
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => getThemePreference());
  const [theme, setTheme] = useState<ThemeMode>(() => getInitialTheme());

  useEffect(() => {
    applyTheme(theme, themePreference);
  }, [theme, themePreference]);

  // Appearance changes cross-fade the whole window (View Transitions) rather
  // than snapping; Reduce Motion or older browsers just switch.
  const showTheme = useCallback((next: ThemeMode) => {
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (!doc.startViewTransition || prefersReducedMotion()) {
      setTheme(next);
      return;
    }
    doc.startViewTransition(() => {
      flushSync(() => setTheme(next));
      document.documentElement.classList.toggle('dark', next === 'dark');
    });
  }, []);

  // "Automatic" follows the computer as it switches between light and dark.
  useEffect(() => {
    if (themePreference !== 'system') return;
    return onSystemThemeChange(showTheme);
  }, [themePreference, showTheme]);

  const chooseTheme = useCallback(
    (preference: ThemePreference) => {
      setThemePreference(preference);
      const next = preference === 'system' ? (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : preference;
      if (next !== theme) showTheme(next);
    },
    [theme, showTheme],
  );

  // The toolbar button picks the other look (and stops following the computer).
  const toggleTheme = useCallback(() => chooseTheme(theme === 'dark' ? 'light' : 'dark'), [theme, chooseTheme]);

  // Sidebar: shown by default; hiding it gives the active wing the full width.
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) !== 'closed';
    } catch {
      return true;
    }
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('profile');

  // Settings opens from the toolbar, the profile menu, the palette, Ctrl/Cmd+, or
  // any feature that needs a key (openSettings('api')).
  useEffect(() => {
    const onOpen = (e: Event) => {
      const section = (e as CustomEvent<SettingsSection>).detail;
      if (section) setSettingsSection(section);
      setSettingsOpen(true);
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen(true);
      }
    };
    // Somewhere asked for a Workspace sub-page (e.g. Settings → Mail → Add a mailbox).
    const onWorkspacePage = (e: Event) => {
      setSettingsOpen(false);
      setActiveTab('workspace');
      setWorkspacePage((e as CustomEvent<WorkspacePage>).detail);
    };
    // Somewhere asked for a wing (e.g. an AI app showing something on Odin's globe).
    const onWing = (e: Event) => {
      setSettingsOpen(false);
      setActiveTab((e as CustomEvent<WingTab>).detail);
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpen);
    window.addEventListener(OPEN_WORKSPACE_PAGE_EVENT, onWorkspacePage);
    window.addEventListener(OPEN_WING_EVENT, onWing);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen);
      window.removeEventListener(OPEN_WORKSPACE_PAGE_EVENT, onWorkspacePage);
      window.removeEventListener(OPEN_WING_EVENT, onWing);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const sidebarPlaced = useRef(false);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const sidebar = container?.querySelector<HTMLElement>('.app-sidebar');
    if (!container || !sidebar) return;
    try {
      localStorage.setItem(SIDEBAR_KEY, sidebarOpen ? 'open' : 'closed');
    } catch {
      /* private mode: the choice just isn't remembered */
    }
    const instant = !sidebarPlaced.current || prefersReducedMotion();
    sidebarPlaced.current = true;
    const hiddenX = -(sidebar.offsetWidth + 24);
    // Measure the open inset in px so GSAP can interpolate the custom property.
    const openPx = sidebar.offsetWidth + 16;
    const vars = { '--sidebar-inset': sidebarOpen ? `${openPx}px` : SIDEBAR_INSET_CLOSED };
    const sidebarVars = { x: sidebarOpen ? 0 : hiddenX, autoAlpha: sidebarOpen ? 1 : 0 };
    if (instant) {
      gsap.set(container, vars);
      gsap.set(sidebar, sidebarVars);
      return;
    }
    gsap.to(container, { ...vars, duration: 0.42, ease: EASE.move, overwrite: 'auto' });
    gsap.to(sidebar, { ...sidebarVars, duration: 0.42, ease: EASE.move, overwrite: 'auto' });
  }, [sidebarOpen]);

  // Each wing arrives with its sections easing in one after another. The previous wing's reveal is reverted
  // when another opens: otherwise the context kept every reveal, and with it every wing ever opened (Odin's
  // closed globe included), for as long as LiferOS stayed open.
  useGSAP(
    () => {
      const root = stageRef.current?.firstElementChild as HTMLElement | null;
      if (!root) return;
      const parts = Array.from(root.children).slice(0, 10);
      revealElements(parts.length ? parts : root, { y: 12, stagger: 0.045 });
    },
    { dependencies: [activeTab, workspacePage, showDownload], scope: stageRef, revertOnUpdate: true }
  );

  // Pages and notebooks (online or in this browser), and the bridge AI apps change them through.
  const { documents, setDocuments, notebooks, setNotebooks, pagesStatus, pagesProblem, retryPages, workspaceError, setWorkspaceError } = useWorkspaceData(people, (docId) => {
    setSettingsOpen(false);
    setActiveTab('workspace');
    setWorkspacePage('pages');
    setActiveDocId(docId);
  });
  const [activeDocId, setActiveDocId] = useState<string | undefined>(documents[0]?.id);
  const onlineClient = online ? client : null;
  // Once the account's pages arrive, open the first one.
  useEffect(() => {
    if (!activeDocId && documents.length) setActiveDocId(documents[0].id);
  }, [activeDocId, documents]);

  // A board that couldn't be opened or saved online says so in the same banner as pages.
  useEffect(() => onBoardsProblem(setWorkspaceError, (message) => setWorkspaceError((current) => (current === message ? null : current))), []);

  // Worlds (Pages → Worlds): this person's place there, and their worlds, online or in this browser.
  useLayoutEffect(() => setNavPerson(me.id), [me.id]);
  useEffect(() => {
    void connectWorlds(me.id, onlineClient);
  }, [me.id, onlineClient]);

  // Boards and Academy progress follow the account too.
  useEffect(() => {
    if (!onlineClient) return;
    connectBoardsOnline(onlineClient, me.id);
    void connectAcademyOnline(onlineClient, me.id);
    // Texts the person's phone sends, written anywhere (relay/phoneTexts.ts).
    connectPhoneTexts(onlineClient, me.id);
    return () => {
      disconnectBoardsOnline();
      disconnectAcademyOnline();
      connectPhoneTexts(null, null);
    };
  }, [onlineClient, me.id]);

  // Offer once to bring the Workspace kept in this browser into the account.
  const localId = localActiveId();
  const [toMove, setToMove] = useState<LocalWorkspaceSummary | null>(() => (online && !wasWorkspaceMoved(localId) ? localWorkspaceSummary(localId) : null));
  const [moving, setMoving] = useState(false);
  const moveOnline = async () => {
    if (!onlineClient) return;
    setMoving(true);
    try {
      await moveWorkspaceOnline(localId, me.id, onlineClient);
      setToMove(null);
      // Read it all back from the account.
      window.location.reload();
    } catch (error) {
      setWorkspaceError(`Moving stopped: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setMoving(false);
    }
  };

  const currentUser = me;
  const users = Object.fromEntries(people.people.map((p) => [p.id, p]));

  // Online, what you make is yours (private until you share it).
  const owned = <T extends { ownerId?: string }>(item: T): T => (online && !item.ownerId ? { ...item, ownerId: me.id } : item);

  const handleAddDoc = (newDoc: DocumentNote) => {
    setDocuments(prev => [owned(newDoc), ...prev]);
  };

  const handleUpdateDoc = (docId: string, patch: Partial<DocumentNote>) => {
    // A page shared with you to view only stays as it is.
    setDocuments(prev => prev.map(d => d.id === docId && pageAccess(d, me.id, mode) !== 'viewer' ? { ...d, ...patch } : d));
  };

  const handleDeleteDoc = (docId: string) => {
    setDocuments(prev => prev.filter(d => d.id !== docId));
  };

  const handleAddNotebook = (notebook: Notebook) => {
    setNotebooks(prev => [...prev, owned(notebook)]);
  };

  const handleUpdateNotebook = (notebookId: string, patch: Partial<Omit<Notebook, 'id'>>) => {
    setNotebooks(prev => prev.map(n => n.id === notebookId ? { ...n, ...patch } : n));
  };

  const handleDeleteNotebook = (notebookId: string) => {
    setNotebooks(prev => prev.filter(n => n.id !== notebookId));
    setDocuments(prev => prev.map(d => d.notebookId === notebookId ? { ...d, notebookId: undefined, chapterId: undefined } : d));
  };

  // The person's own order of their notebooks: each one keeps its place (position), so it holds on every device.
  const handleReorderNotebooks = (orderedIds: string[]) => {
    setNotebooks(prev => {
      const byId = new Map(prev.map(n => [n.id, n]));
      const changes = positionChanges(orderedIds.flatMap(id => (byId.has(id) ? [byId.get(id)!] : [])));
      return changes.size === 0 ? prev : prev.map(n => (changes.has(n.id) ? { ...n, position: changes.get(n.id) } : n));
    });
  };

  // A chapter goes; its pages stay in the notebook.
  const handleDeleteChapter = (notebookId: string, chapterId: string) => {
    setNotebooks(prev => prev.map(n => n.id === notebookId ? { ...n, chapters: (n.chapters ?? []).filter(c => c.id !== chapterId) } : n));
    setDocuments(prev => prev.map(d => d.notebookId === notebookId && d.chapterId === chapterId ? { ...d, chapterId: undefined } : d));
  };

  const activeWing = WING_ITEMS.find((w) => w.value === activeTab) ?? WING_ITEMS[0];
  const inCrm = activeTab === 'workspace' && workspacePage === 'crm';
  const inMail = activeTab === 'workspace' && workspacePage === 'mail';
  const inSocial = activeTab === 'workspace' && workspacePage === 'social';
  const inCalendar = activeTab === 'workspace' && workspacePage === 'calendar';
  const inPages = activeTab === 'workspace' && workspacePage === 'pages';

  // The tab says where you are ("CRM · LiferOS"), which is also how the Temple's watch of time on this computer
  // tells work in LiferOS from the Temple or Odin (src/lib/temple/computerKinds.mjs).
  const tabName = showDownload ? 'Download' : inCrm ? 'CRM' : inMail ? 'Mail' : inCalendar ? 'Calendar' : inSocial ? 'Social' : inPages ? 'Pages' : activeWing.label;

  // A desktop wing on the website says what it is and offers the desktop app; in the desktop app it loads.
  const desktopWing = (tab: WingTab, wing: React.ReactNode) => (needsDesktop(tab) ? <DesktopOnlyWing tab={tab} /> : <Suspense fallback={WING_LOADING}>{wing}</Suspense>);
  useEffect(() => {
    document.title = `${tabName} · LiferOS`;
  }, [tabName]);

  return (
    <TooltipProvider>
    <ClickSpark sparkColor="#5e6ad2" sparkSize={8} sparkRadius={18} sparkCount={7} duration={350}>
    <div ref={containerRef} className="app-container-clean">
      {/* The first thing Tab reaches: straight to the open wing instead of through the sidebar. */}
      <button type="button" className="skip-link" onClick={() => stageRef.current?.focus()}>
        Skip to content
      </button>
      <Sidebar
        activeTab={activeTab}
        onTabSelect={setActiveTab}
        documents={documents}
        notebooks={notebooks}
        activeDocId={activeDocId}
        onSelectDoc={(docId) => {
          setShowDownload(false);
          setActiveDocId(docId);
        }}
        onAddDoc={handleAddDoc}
        onDeleteDoc={handleDeleteDoc}
        onAddNotebook={handleAddNotebook}
        onUpdateNotebook={handleUpdateNotebook}
        onDeleteNotebook={handleDeleteNotebook}
        onMoveDoc={(docId, notebookId, chapterId) => handleUpdateDoc(docId, { notebookId, chapterId })}
        onReorderNotebooks={handleReorderNotebooks}
        onDeleteChapter={handleDeleteChapter}
        pagesProblem={pagesProblem}
        workspacePage={workspacePage}
        onWorkspacePageChange={(page) => {
          setShowDownload(false);
          setWorkspacePage(page);
        }}
      />

      <div className="main-viewport-clean">
        {theme === 'dark' && (
          <ShapeGrid
            className="main-viewport-shapegrid"
            shape="hexagon"
            squareSize={40}
            direction="right"
            speed={0.1}
            borderColor="#111811"
            hoverFillColor="#1a1a1a"
            hoverTrailAmount={0}
          />
        )}
        <div className="main-viewport-content">
        <Header
          me={me}
          people={people.people}
          mode={mode}
          onSwitchPerson={switchLocalPerson}
          onSignOut={() => void people.signOut()}
          onSignIn={mode === 'local' && client ? () => setStayLocal(false) : undefined}
          activeWingName={showDownload ? 'Download' : inCrm ? 'CRM' : inMail ? 'Mail' : inCalendar ? 'Calendar' : inSocial ? 'Social' : activeWing.label}
          activeWingHint={showDownload ? 'The desktop app and LiferCompanion' : inCrm ? 'Leads, deals, contacts and organizations' : inMail ? 'Your mailboxes' : inCalendar ? 'Your calendar and meetings' : inSocial ? 'Posts to your social accounts' : activeWing.hint}
          theme={theme}
          onToggleTheme={toggleTheme}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((v) => !v)}
          onOpenSearch={() => setPaletteOpen(true)}
          onOpenSettings={() => openSettings()}
        />

        {(workspaceError || (toMove && inPages)) && (
          <div className="app-banners">
            {toMove && inPages && (
              <div className="app-banner" role="status">
                <CloudUpload size={14} />
                <span>
                  Your Workspace in this browser isn’t online yet ({toMove.pages} page{toMove.pages === 1 ? '' : 's'}, {toMove.notebooks} notebook{toMove.notebooks === 1 ? '' : 's'}, {toMove.boards} board{toMove.boards === 1 ? '' : 's'}).
                </span>
                <button type="button" className="btn-modern-secondary" onClick={() => void moveOnline()} disabled={moving}>
                  {moving ? 'Moving…' : 'Move it online'}
                </button>
              </div>
            )}
            {workspaceError && (
              <div className="app-banner" data-tone="error" role="alert">
                <AlertTriangle size={14} />
                <span>{workspaceError}</span>
                <button type="button" className="btn-modern-ghost" onClick={() => setWorkspaceError(null)}>
                  Dismiss
                </button>
              </div>
            )}
          </div>
        )}

        <div ref={stageRef} className="wing-stage" tabIndex={-1}>
        {/* A wing that fails while drawing says so here; the sidebar and toolbar keep working. */}
        <ErrorBoundary key={showDownload ? 'download' : inCrm ? 'crm' : inMail ? 'mail' : inCalendar ? 'calendar' : inSocial ? 'social' : activeTab} scope="wing" name={showDownload ? 'Download' : inCrm ? 'The CRM' : inMail ? 'Mail' : inCalendar ? 'The calendar' : inSocial ? 'Social' : activeWing.label}>

        {showDownload && <DownloadPage />}

        {!showDownload && <>
        {inCrm && <CrmApp />}

        {inMail && <MailApp />}

        {inCalendar && <CalendarApp />}

        {inSocial && <SocialApp />}

        {inPages && pagesStatus === 'loading' && (
          <div className="hud-panel" style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>Opening your pages…</div>
        )}

        {inPages && pagesStatus !== 'loading' && (
          <WorkspaceWing
            documents={documents}
            currentUser={currentUser}
            allUsers={users}
            activeDocId={activeDocId}
            onSelectDoc={setActiveDocId}
            onUpdateDoc={handleUpdateDoc}
            notebooks={notebooks}
            onAddDoc={handleAddDoc}
            onDeleteDoc={handleDeleteDoc}
            pagesProblem={pagesProblem}
            onRetryPages={retryPages}
          />
        )}

        {activeTab === 'academy' && (
          <AcademyWing key={me.id} />
        )}

        {/* The Business and Automation are parts of the desktop app, downloaded when switched on (PartGate). */}
        {activeTab === 'automation' &&
          desktopWing(
            'automation',
            <PartGate name="automation" icon={<Zap />}>
              <AutomationWing theme={theme} person={{ id: currentUser.id, name: currentUser.name }} />
            </PartGate>,
          )}

        {activeTab === 'intelligence' &&
          desktopWing(
            'intelligence',
            <IntelligenceWing
              cases={notebooks.filter((n) => isCase(n))}
              onSaveFinding={(caseId, source, at) => {
                // A search from clues, saved to an investigation: its page in Findings and a line in the log.
                const notebook = notebooks.find((n) => n.id === caseId);
                if (!notebook) return;
                const made = saveToCase(notebook, documents, source, at);
                handleAddDoc(made.add);
                if (made.logId && made.logContent) handleUpdateDoc(made.logId, { content: made.logContent });
              }}
            />,
          )}

        {activeTab === 'company' &&
          desktopWing(
            'company',
            <PartGate name="business" icon={<Building2 />}>
              <CompanyWing theme={theme} />
            </PartGate>,
          )}

        {activeTab === 'temple' && (
          <TempleWing currentUser={currentUser} />
        )}

        </>}
        </ErrorBoundary>
        </div>
        </div>
      </div>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        documents={documents}
        notebooks={notebooks}
        users={mode === 'local' ? users : {}}
        currentUserId={me.id}
        theme={theme}
        sidebarOpen={sidebarOpen}
        onGoToWing={setActiveTab}
        onOpenDoc={(docId) => {
          setActiveTab('workspace');
          setWorkspacePage('pages');
          setActiveDocId(docId);
        }}
        onToggleTheme={toggleTheme}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onSwitchUser={switchLocalPerson}
        onOpenSettings={(section) => openSettings(section)}
      />

      <SettingsDialog
        open={settingsOpen}
        section={settingsSection}
        onSectionChange={setSettingsSection}
        onClose={() => setSettingsOpen(false)}
        themePreference={themePreference}
        onSetTheme={chooseTheme}
        sidebarOpen={sidebarOpen}
        onSetSidebar={setSidebarOpen}
        onGoToWing={(wing) => {
          setSettingsOpen(false);
          setActiveTab(wing);
        }}
      />

      {/* Look something up for an investigation (a notebook that is a case), from its menu in Pages. */}
      <InvestigateHost
        documents={documents}
        notebooks={notebooks}
        onAddDoc={handleAddDoc}
        onUpdateDoc={handleUpdateDoc}
        onOpenDoc={(docId) => {
          setActiveTab('workspace');
          setWorkspacePage('pages');
          setActiveDocId(docId);
        }}
      />

      {/* Write email from a CRM record; emails with CRM people onto their timelines. */}
      <MailEverywhere />
      <CalendarEverywhere />
      {/* The schedule of posts to the person's social accounts, run wherever LiferOS is open. */}
      <SocialEverywhere />
      {/* On the person's computer only (the desktop app): WhatsApp, phones and AI apps' calls, run in this window. */}
      {!isWebEdition && (
        <Suspense fallback={null}>
          {/* WhatsApp messages with CRM people onto their timelines, while it's linked on this computer. */}
          <PhoneEverywhere />
          {/* AI apps' calls into the CRM (Settings → AI connections), run in this window while the person has connections. */}
          <ConnectorEverywhere />
        </Suspense>
      )}
      {/* The Temple's record: work done in LiferOS counted as XP, by one window per person. */}
      <TempleEverywhere />
      {/* Keys that follow the person's account, where the owner allows it (lib/vault). */}
      <VaultHost />
      {/* The Academy's games together: the rooms followed live, the person's numbers sent by one window. */}
      <GamesTogetherHost />
      {/* The Temple's Ritual Timer, above everything: it keeps running wherever the person goes. */}
      <RitualHost />
      <ChatHost />
      {/* LiferCompanion's own LiferOS (in the phone): answers the phone when the computer can't be reached. */}
      {isCompanionHost() && <CompanionHost me={me} />}
      {/* The desktop app's first opening on this computer: settings, its parts, the phone. */}
      {!isWebEdition && <DesktopWelcome onGoToWing={setActiveTab} />}

      <ConfirmDialogHost />
    </div>
    </ClickSpark>
    </TooltipProvider>
  );
};
