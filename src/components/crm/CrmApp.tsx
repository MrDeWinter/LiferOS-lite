import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CloudUpload } from 'lucide-react';
import type { CrmRecord, PersonId } from '../../types/crm';
import { accessTo, activeSpace, dismissError, ensurePersonalSpace, switchCrmSource, useCrmState } from '../../lib/crm/store';
import { useMyCrm } from '../../lib/crm/useMyCrm';
import { localActiveId, usePeople } from '../../lib/people';
import { localCrmSummary, moveLocalCrmOnline, wasMovedOnline, type LocalSummary } from '../../lib/crm/moveOnline';
import { CrmDialog, DialogButtons } from './forms';
import { recordTypesFor, spaceKind } from '../../lib/crm/schema';
import { checkSavedSearches } from '../../lib/jobs/jobSearch';
import { useCoachAnswers } from './jobs/useCoachAnswers';
import { useCrmRoute } from '../../lib/crm/route';
import { openSettings } from '../../lib/settings';
import { CrmContext, type CrmContextValue, type CrmPerson } from './CrmContext';
import { CrmAppSidebar } from './CrmAppSidebar';
import { ListPage } from './ListPage';
import { RecordPage } from './RecordPage';
import { NotesPage, TasksPage } from './NotesTasksPages';
import { DashboardPage } from './DashboardPage';
import { DiscoverPage } from './jobs/DiscoverPage';
import { JobProfilePage } from './jobs/JobProfilePage';
import { CvsPage } from './jobs/CvsPage';
import { JobInsightsPage } from './jobs/JobInsightsPage';
import { CareerCoachPage } from './jobs/CareerCoachPage';
import { TemplatesPage } from './TemplatesPage';
import { CustomisePage } from './CustomisePage';
import { CampaignPage, CampaignsPage } from './CampaignsPage';
import { MessagesPage } from './MessagesPage';
import './crm.css';

/**
 * Workspace → CRM: a complete CRM in its own frame, laid out like Frappe CRM —
 * its own sidebar (spaces, sections, pinned views) beside the page you're on
 * (the dashboard, a list, a record, Notes or Tasks). Every page has a link in the address bar.
 *
 * Where it lives: in this browser, or — once an online account is set up in
 * Settings and you've signed in to LiferOS — online (Supabase), where sharing
 * works across devices. Who you are is whoever is using LiferOS (usePeople).
 */
export const CrmApp: React.FC = () => {
  const crm = useCrmState();
  const [route, navigate] = useCrmRoute();
  const { mode, me, people: everyone, client } = usePeople();
  const online = mode === 'online';
  const personId: PersonId = me.id;
  const people = useMemo(() => Object.fromEntries(everyone.map((p) => [p.id, { name: p.name, avatar: p.avatar }])) as Record<string, CrmPerson>, [everyone]);
  // The profile this browser's own CRM belongs to (moved online on request).
  const localPersonId = online ? localActiveId() : me.id;

  // Load from wherever the CRM lives now (and again after signing in or out).
  const loadedFrom = useMyCrm();

  // Online, offer to bring the CRM from this browser along (once).
  const [toMove, setToMove] = useState<LocalSummary | null>(null);
  const [moving, setMoving] = useState<'ask' | 'busy' | { done: string } | null>(null);
  useEffect(() => {
    if (!online || wasMovedOnline(localPersonId)) {
      setToMove(null);
      return;
    }
    let alive = true;
    localCrmSummary(localPersonId).then((s) => alive && setToMove(s));
    return () => {
      alive = false;
    };
  }, [online, localPersonId]);
  const moveOnline = async () => {
    if (!online || !client) return;
    setMoving('busy');
    try {
      const result = await moveLocalCrmOnline(localPersonId, me.id, client);
      await switchCrmSource({ kind: 'local' });
      await switchCrmSource({ kind: 'online', userId: me.id, client });
      setToMove(null);
      setMoving({
        done: `Moved ${result.moved.spaces} space${result.moved.spaces === 1 ? '' : 's'}, ${result.moved.records} records and ${result.moved.files} files.${result.skipped.length ? ` Not moved: ${result.skipped.slice(0, 5).join('; ')}${result.skipped.length > 5 ? '…' : ''}` : ''}`,
      });
    } catch (error) {
      setMoving({ done: `Moving stopped: ${error instanceof Error ? error.message : String(error)}` });
    }
  };

  // Only data from where the CRM lives now counts (a load from before signing in is ignored).
  const ready = loadedFrom !== null;

  // Everyone keeps a private space of their own (first visit, after leaving or deleting spaces).
  useEffect(() => {
    if (ready) ensurePersonalSpace(personId);
  }, [ready, crm.spaces, personId]);

  // Switching LiferOS profile: go back to a list, since the open record may not be theirs.
  const lastPerson = useRef(personId);
  useEffect(() => {
    if (lastPerson.current === personId) return;
    lastPerson.current = personId;
    navigate({ page: 'list', type: route.page === 'list' || route.page === 'record' ? route.type : 'lead' }, { replace: true });
  }, [personId, route, navigate]);

  const space = activeSpace(crm, personId);
  const kind = space ? spaceKind(space) : 'sales';

  // Each kind of space has its own pages: a job search has no leads or dashboard, a sales space no Discover.
  const fits =
    !space ||
    route.page === 'notes' ||
    route.page === 'tasks' ||
    route.page === 'templates' ||
    route.page === 'messages' ||
    route.page === 'customise' ||
    route.page === 'connections' ||
    ((route.page === 'campaigns' || route.page === 'campaign') && kind === 'sales') ||
    route.page === 'dashboard' ||
    ((route.page === 'discover' || route.page === 'profile' || route.page === 'cvs' || route.page === 'coach') && kind === 'jobs') ||
    ((route.page === 'list' || route.page === 'record') && recordTypesFor(space).includes(route.type));
  useEffect(() => {
    if (!fits) navigate(kind === 'jobs' ? { page: 'discover' } : { page: 'list', type: 'lead' }, { replace: true });
  }, [fits, kind, navigate]);
  // Connections cover all of LiferOS, so they're in Settings → AI connections: an old link opens them there.
  useEffect(() => {
    if (route.page !== 'connections') return;
    openSettings('connections');
    navigate(kind === 'jobs' ? { page: 'discover' } : { page: 'list', type: 'lead' }, { replace: true });
  }, [route.page, kind, navigate]);

  // Opening a job search checks its saved searches for new jobs (each at most twice a day).
  const jobSpaceId = space && kind === 'jobs' && accessTo(space, personId) !== 'viewer' ? space.id : null;
  useEffect(() => {
    if (jobSpaceId) checkSavedSearches(personId, jobSpaceId).catch(() => undefined);
  }, [jobSpaceId, personId]);
  // …and picks up the Career coach's answers while it's open.
  useCoachAnswers(jobSpaceId, personId, people);
  const context = useMemo((): CrmContextValue | null => {
    if (!space) return null;
    const lookup = new Map<string, CrmRecord>();
    crm.records.forEach((r) => r.spaceId === space.id && lookup.set(r.id, r));
    const access = accessTo(space, personId) ?? 'viewer';
    return {
      personId,
      people,
      space,
      access,
      canEdit: access !== 'viewer',
      canShare: access === 'owner' || access === 'admin',
      ctx: { space, lookup, people },
      navigate,
    };
  }, [space, crm.records, personId, people, navigate]);

  if (!ready || !context) {
    return (
      <div className="crm-shell">
        <div className="crm-app hud-panel crm-app--message">
          <p className="t-subheadline">{crm.status === 'error' ? `The CRM couldn’t be opened: ${crm.error}` : 'Opening your CRM…'}</p>
        </div>
      </div>
    );
  }

  let page: React.ReactNode;
  switch (route.page) {
    case 'dashboard':
      page = kind === 'jobs' ? <JobInsightsPage /> : <DashboardPage />;
      break;
    case 'discover':
      page = <DiscoverPage />;
      break;
    case 'profile':
      page = <JobProfilePage />;
      break;
    case 'cvs':
      page = <CvsPage />;
      break;
    case 'coach':
      page = <CareerCoachPage />;
      break;
    case 'list':
      page = <ListPage key={`${route.type}:${route.viewId ?? ''}`} type={route.type} viewId={route.viewId} />;
      break;
    case 'record':
      page = <RecordPage key={route.id} type={route.type} id={route.id} tab={route.tab} />;
      break;
    case 'notes':
      page = <NotesPage />;
      break;
    case 'tasks':
      page = <TasksPage />;
      break;
    case 'templates':
      page = <TemplatesPage />;
      break;
    case 'campaigns':
      page = <CampaignsPage />;
      break;
    case 'campaign':
      page = <CampaignPage key={route.id} id={route.id} />;
      break;
    case 'messages':
      page = <MessagesPage />;
      break;
    case 'customise':
      page = <CustomisePage section={route.section} />;
      break;
  }

  return (
    <CrmContext.Provider value={context}>
      <div className="crm-shell">
        <div className="crm-app hud-panel">
          <CrmAppSidebar route={route} />
          <main className="crm-main">
            {toMove && (
              <div className="crm-banner" data-tone="info" role="status">
                <CloudUpload size={14} />
                Your CRM in this browser isn’t online yet ({toMove.spaces} space{toMove.spaces === 1 ? '' : 's'}, {toMove.records} records).
                <button type="button" className="btn-modern-secondary" style={{ marginLeft: 'auto' }} onClick={() => setMoving('ask')}>
                  Move it online
                </button>
              </div>
            )}
            {!crm.persistent && (
              <div className="crm-banner" role="status">
                <AlertTriangle size={14} />
                This browser isn’t letting LiferOS save data, so CRM changes will be lost when you close the tab.
              </div>
            )}
            {crm.error && (
              <div className="crm-banner" data-tone="error" role="alert">
                <AlertTriangle size={14} />
                {crm.error}
                <button type="button" className="btn-modern-ghost" style={{ marginLeft: 'auto', padding: '0.15rem 0.4rem' }} onClick={dismissError}>
                  Dismiss
                </button>
              </div>
            )}
            {page}
          </main>
          <CrmDialog
            open={moving !== null}
            onOpenChange={(o) => !o && moving !== 'busy' && setMoving(null)}
            title="Move your CRM online?"
            description={typeof moving === 'object' && moving ? moving.done : 'Copies the spaces you own in this browser (not the sample pipeline) to your online account, with their records, notes, tasks, history and files. The copy in this browser stays as it is.'}
            width={520}
            onSubmit={moveOnline}
            footer={
              typeof moving === 'object' && moving ? (
                <button type="button" className="btn-modern-primary" onClick={() => setMoving(null)}>
                  Done
                </button>
              ) : (
                <DialogButtons onCancel={() => setMoving(null)} submitLabel={moving === 'busy' ? 'Moving…' : 'Move It Online'} disabled={moving === 'busy'} />
              )
            }
          >
            {moving === 'ask' && (
              <ul className="job-coach__sends" data-wide="">
                <li>Online, people have their own accounts, so the spaces arrive unshared. Share them again once the others have signed in.</li>
                <li>History and comments from other LiferOS profiles are kept, under your name.</li>
              </ul>
            )}
          </CrmDialog>
        </div>
      </div>
    </CrmContext.Provider>
  );
};
