import type { SupabaseClient } from '@supabase/supabase-js';
import type { CrmRecord } from '../../types/crm';
import type { CrmData } from './db';
import { openCrmBackend } from './db';
import { SupabaseBackend } from './supabaseBackend';

/**
 * Moving the CRM from this browser into the online account. Only spaces the
 * current LiferOS profile owns are moved (not the sample pipeline, to keep
 * the free tier lean). People are different online (they have their own
 * accounts), so spaces arrive unshared: share them again once the others
 * have signed in. The copy in this browser is left as it was.
 */

const MOVED_KEY = 'liferos.crm.movedOnline.';

export interface LocalSummary {
  spaces: number;
  records: number;
  files: number;
}

export function wasMovedOnline(localPersonId: string): boolean {
  try {
    return Boolean(localStorage.getItem(MOVED_KEY + localPersonId));
  } catch {
    return false;
  }
}

async function localData(localPersonId: string): Promise<CrmData | null> {
  const local = await openCrmBackend();
  if (!local.persistent) return null;
  const data = await local.loadAll();
  const spaces = data.spaces.filter((s) => s.ownerId === localPersonId && !s.sample);
  const ids = new Set(spaces.map((s) => s.id));
  const inSpace = <T extends { spaceId: string }>(list: T[]) => list.filter((i) => ids.has(i.spaceId));
  return {
    spaces,
    records: inSpace(data.records),
    activities: inSpace(data.activities),
    notes: inSpace(data.notes),
    tasks: inSpace(data.tasks),
    views: inSpace(data.views).filter((v) => v.ownerId === localPersonId),
    notifications: [],
    files: inSpace(data.files),
    campaigns: inSpace(data.campaigns ?? []).filter((c) => c.ownerId === localPersonId),
  };
}

/** What would be moved, or null when there's nothing of this profile's in this browser. */
export async function localCrmSummary(localPersonId: string): Promise<LocalSummary | null> {
  const data = await localData(localPersonId);
  if (!data || data.spaces.length === 0) return null;
  return { spaces: data.spaces.length, records: data.records.length, files: data.files.length };
}

export async function moveLocalCrmOnline(localPersonId: string, userId: string, client: SupabaseClient): Promise<{ moved: LocalSummary; skipped: string[] }> {
  const data = await localData(localPersonId);
  if (!data) return { moved: { spaces: 0, records: 0, files: 0 }, skipped: [] };
  const me = (id: string | undefined) => (id === localPersonId ? userId : undefined);
  const online = new SupabaseBackend(client, userId);
  const local = await openCrmBackend();
  const skipped: string[] = [];

  // Everything becomes this account's; other local profiles aren't online people.
  const spaces = data.spaces.map((s) => ({ ...s, ownerId: userId, members: [] }));
  // The space's own Person fields name local profiles too.
  const personFields = new Set(data.spaces.flatMap((s) => (s.customFields ?? []).filter((f) => f.kind === 'person').map((f) => f.id)));
  const people = (custom: CrmRecord['custom']) => {
    if (!custom || !Object.keys(custom).some((id) => personFields.has(id))) return custom;
    const next: CrmRecord['custom'] = {};
    for (const [id, value] of Object.entries(custom)) {
      if (!personFields.has(id)) next[id] = value;
      else if (typeof value === 'string' && me(value)) next[id] = me(value)!;
    }
    return next;
  };
  const records = data.records.map((r) => ({ ...r, ownerId: userId, assignedTo: r.assignedTo.map(me).filter((p): p is string => Boolean(p)), sharedWith: [], custom: people(r.custom) }));
  const activities = data.activities.map((a) => ({ ...a, actorId: userId, mentions: a.mentions?.map(me).filter((p): p is string => Boolean(p)) }));
  const notes = data.notes.map((n) => ({ ...n, ownerId: userId }));
  const tasks = data.tasks.map((t) => ({ ...t, ownerId: userId, assigneeId: me(t.assigneeId) }));
  const views = data.views.map((v) => ({ ...v, ownerId: userId }));
  const files = data.files.map((f) => ({ ...f, ownerId: userId }));

  await online.put('spaces', spaces);
  // Records one by one only if a batch is refused (e.g. a duplicate), so one bad row doesn't stop the rest.
  const movedRecords = new Set<string>();
  for (let i = 0; i < records.length; i += 200) {
    const batch = records.slice(i, i + 200);
    try {
      await online.put('records', batch);
      batch.forEach((r) => movedRecords.add(r.id));
    } catch {
      for (const r of batch) {
        try {
          await online.put('records', [r]);
          movedRecords.add(r.id);
        } catch (error) {
          skipped.push(`${'name' in r && r.name ? r.name : r.id}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
  }
  const kept = <T extends { recordId?: string }>(list: T[]) => list.filter((i) => !i.recordId || movedRecords.has(i.recordId));
  await online.put('activities', kept(activities));
  await online.put('notes', kept(notes));
  await online.put('tasks', kept(tasks));
  await online.put('views', views);
  // Campaigns: optional online (their table may not be set up yet).
  await online.put('campaigns', data.campaigns.map((c) => ({ ...c, ownerId: userId }))).catch((error: unknown) => skipped.push(`Campaigns: ${error instanceof Error ? error.message : String(error)}`));
  let movedFiles = 0;
  for (const file of kept(files)) {
    const blob = await local.getBlob(file);
    if (!blob) continue;
    try {
      await online.putBlob(file, blob);
      await online.put('files', [file]);
      movedFiles += 1;
    } catch (error) {
      skipped.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  try {
    localStorage.setItem(MOVED_KEY + localPersonId, userId);
  } catch {
    // not remembered; the offer just shows again
  }
  return { moved: { spaces: spaces.length, records: movedRecords.size, files: movedFiles }, skipped };
}
