import { useCallback, useEffect, useState } from 'react';
import type { CrmRecordType } from '../../types/crm';

/**
 * Where you are inside the CRM, kept in the address bar's hash
 * (#crm/dashboard, #crm/deals, #crm/deals/<id>, #crm/deals?view=<id>, #crm/notes, #crm/tasks, #crm/templates,
 * #crm/campaigns, #crm/campaigns/<id>, #crm/messages, #crm/customise/<section>, #crm/connections)
 * so Back/Forward work and a reload reopens the same page.
 */
export type RecordTab = 'activity' | 'emails' | 'messages' | 'notes' | 'tasks' | 'files' | 'products' | 'interviews' | 'offer' | 'cvcheck' | 'coach';

/** The parts of Customise. */
export type CustomiseSection = 'fields' | 'lists' | 'layouts' | 'assignment' | 'replies';
const CUSTOMISE_SECTIONS: CustomiseSection[] = ['fields', 'lists', 'layouts', 'assignment', 'replies'];

export type CrmRoute =
  | { page: 'dashboard' }
  | { page: 'discover' }
  | { page: 'profile' }
  | { page: 'cvs' }
  | { page: 'coach' }
  | { page: 'list'; type: CrmRecordType; viewId?: string }
  | { page: 'record'; type: CrmRecordType; id: string; tab?: RecordTab }
  | { page: 'notes' }
  | { page: 'tasks' }
  | { page: 'templates' }
  | { page: 'campaigns' }
  | { page: 'campaign'; id: string }
  | { page: 'messages' }
  | { page: 'customise'; section?: CustomiseSection }
  | { page: 'connections' };

const SEGMENT: Record<CrmRecordType, string> = { lead: 'leads', deal: 'deals', contact: 'contacts', organization: 'organizations', application: 'applications' };
const TYPE_OF: Record<string, CrmRecordType> = { leads: 'lead', deals: 'deal', contacts: 'contact', organizations: 'organization', applications: 'application' };
const LAST_ROUTE_KEY = 'liferos.crm.lastRoute';
const TABS: RecordTab[] = ['activity', 'emails', 'messages', 'notes', 'tasks', 'files', 'products', 'interviews', 'offer', 'cvcheck', 'coach'];

export const DEFAULT_ROUTE: CrmRoute = { page: 'list', type: 'lead' };

export function parseCrmHash(hash: string): CrmRoute | null {
  const match = /^#crm\/([^?]*)(?:\?(.*))?$/.exec(hash);
  if (!match) return null;
  const parts = match[1].split('/').filter(Boolean).map(decodeURIComponent);
  const query = new URLSearchParams(match[2] ?? '');
  if (parts[0] === 'dashboard') return { page: 'dashboard' };
  if (parts[0] === 'discover') return { page: 'discover' };
  if (parts[0] === 'profile') return { page: 'profile' };
  if (parts[0] === 'cvs') return { page: 'cvs' };
  if (parts[0] === 'coach') return { page: 'coach' };
  if (parts[0] === 'notes') return { page: 'notes' };
  if (parts[0] === 'tasks') return { page: 'tasks' };
  if (parts[0] === 'templates') return { page: 'templates' };
  if (parts[0] === 'messages') return { page: 'messages' };
  if (parts[0] === 'connections') return { page: 'connections' };
  if (parts[0] === 'customise') return { page: 'customise', section: CUSTOMISE_SECTIONS.includes(parts[1] as CustomiseSection) ? (parts[1] as CustomiseSection) : undefined };
  if (parts[0] === 'campaigns') return parts[1] ? { page: 'campaign', id: parts[1] } : { page: 'campaigns' };
  const type = TYPE_OF[parts[0] ?? ''];
  if (!type) return null;
  if (parts[1]) {
    const tab = query.get('tab');
    return { page: 'record', type, id: parts[1], tab: TABS.includes(tab as RecordTab) ? (tab as RecordTab) : undefined };
  }
  return { page: 'list', type, viewId: query.get('view') ?? undefined };
}

export function crmHash(route: CrmRoute): string {
  switch (route.page) {
    case 'dashboard':
    case 'discover':
    case 'profile':
    case 'cvs':
    case 'coach':
    case 'notes':
    case 'tasks':
    case 'templates':
    case 'campaigns':
    case 'messages':
    case 'connections':
      return `#crm/${route.page}`;
    case 'campaign':
      return `#crm/campaigns/${encodeURIComponent(route.id)}`;
    case 'customise':
      return `#crm/customise${route.section && route.section !== 'fields' ? `/${route.section}` : ''}`;
    case 'list':
      return `#crm/${SEGMENT[route.type]}${route.viewId ? `?view=${encodeURIComponent(route.viewId)}` : ''}`;
    case 'record':
      return `#crm/${SEGMENT[route.type]}/${encodeURIComponent(route.id)}${route.tab && route.tab !== 'activity' ? `?tab=${route.tab}` : ''}`;
  }
}

/**
 * Puts a CRM page in the address bar from elsewhere in LiferOS (e.g. Mail
 * opening a contact); the CRM opens on it. Switch to the CRM afterwards.
 */
export function showInCrm(route: CrmRoute): void {
  const hash = crmHash(route);
  try {
    localStorage.setItem(LAST_ROUTE_KEY, hash);
  } catch {
    // not remembered
  }
  window.history.pushState(null, '', hash);
  // The CRM, if it's open, follows the address bar.
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function lastRoute(): CrmRoute {
  try {
    return parseCrmHash(localStorage.getItem(LAST_ROUTE_KEY) ?? '') ?? DEFAULT_ROUTE;
  } catch {
    return DEFAULT_ROUTE;
  }
}

/** The current CRM page and a way to go elsewhere (pushes a history entry unless `replace`). */
export function useCrmRoute(): [CrmRoute, (route: CrmRoute, options?: { replace?: boolean }) => void] {
  const [route, setRoute] = useState<CrmRoute>(() => parseCrmHash(window.location.hash) ?? lastRoute());

  useEffect(() => {
    // Opening the CRM without a CRM hash (e.g. from the sidebar) shows the last page used.
    if (!parseCrmHash(window.location.hash)) window.history.replaceState(null, '', crmHash(route));
    const onChange = () => {
      const next = parseCrmHash(window.location.hash);
      if (next) setRoute(next);
    };
    window.addEventListener('hashchange', onChange);
    window.addEventListener('popstate', onChange);
    return () => {
      window.removeEventListener('hashchange', onChange);
      window.removeEventListener('popstate', onChange);
      // Leaving the CRM: the address bar is LiferOS's again.
      if (parseCrmHash(window.location.hash)) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    };
    // Runs once per visit to the CRM.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const navigate = useCallback((next: CrmRoute, options?: { replace?: boolean }) => {
    const hash = crmHash(next);
    try {
      localStorage.setItem(LAST_ROUTE_KEY, hash);
    } catch {
      // not remembered
    }
    if (hash !== window.location.hash) {
      if (options?.replace) window.history.replaceState(null, '', hash);
      else window.history.pushState(null, '', hash);
    }
    setRoute(next);
  }, []);

  return [route, navigate];
}
