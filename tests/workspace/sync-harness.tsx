// A page for tests/workspace/sync.e2e.mjs: useOnlineList (src/lib/workspaceOnline.ts) against a fake Supabase that
// can change rows WITHOUT telling the live connection, which is what a sleeping laptop or a dropped network does.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useOnlineList } from '../../src/lib/workspaceOnline';

interface Doc {
  id: string;
  ownerId: string;
  title: string;
}
interface Row {
  id: string;
  updated_at: string;
  data: Doc;
}

const db = {
  rows: new Map<string, Row>(),
  clock: 0,
  /** Rows whose contents were read (not just their stamps). */
  dataReads: [] as string[],
  /** Updates of rows that aren't yours do nothing, as when row-level security leaves a row alone. */
  refuse: false,
  /** The database isn't answering: every request gets PostgREST's 503 PGRST002, as Supabase gave on 2026-11-27. */
  down: new URLSearchParams(location.search).has('down'),
  /** Reads answer no rows, as row-level security does for a sign-in that lapsed. */
  blind: false,
  listeners: [] as ((payload: unknown) => void)[],
  stamp() {
    this.clock += 1;
    return `2026-11-02T00:00:${String(this.clock).padStart(2, '0')}Z`;
  },
  put(data: Doc) {
    const row = { id: data.id, updated_at: this.stamp(), data };
    this.rows.set(data.id, row);
    return row;
  },
  /** A change that reaches the database but not this window's live connection. */
  silentPut(data: Doc) {
    this.put(data);
  },
  silentDelete(id: string) {
    this.rows.delete(id);
  },
  /** A change that reaches the live connection too. */
  livePut(data: Doc) {
    const row = this.put(data);
    this.listeners.forEach((l) => l({ eventType: 'UPDATE', new: row }));
  },
};

// Just enough of supabase-js's query builder for workspaceOnline.ts.
function builder(table: string) {
  const q: { op: string; cols: string; ids?: string[]; eq?: [string, string]; payload?: any; returning: boolean; range?: [number, number] } = { op: 'select', cols: '', returning: false };
  const run = (): { data: any[] | null; error: { message: string; code?: string } | null; status: number } => {
    if (db.down) return { data: null, error: { code: 'PGRST002', message: 'Could not query the database for the schema cache. Retrying.' }, status: 503 };
    return { ...answer(), status: 200 };
  };
  const answer = (): { data: any[] | null; error: { message: string } | null } => {
    if (q.op === 'select') {
      let rows = db.blind ? [] : [...db.rows.values()].sort((a, b) => a.id.localeCompare(b.id));
      if (q.ids) rows = rows.filter((r) => q.ids!.includes(r.id));
      if (q.range) rows = rows.slice(q.range[0], q.range[1] + 1);
      if (q.cols.includes('data')) rows.forEach((r) => db.dataReads.push(r.id));
      return { data: rows.map((r) => (q.cols.includes('data') ? r : { id: r.id, updated_at: r.updated_at })), error: null };
    }
    if (q.op === 'upsert') {
      const out = (q.payload as { id: string; data: Doc }[]).map((r) => db.put(r.data));
      return { data: q.returning ? out.map((r) => ({ id: r.id, updated_at: r.updated_at })) : null, error: null };
    }
    if (q.op === 'update') {
      const row = db.rows.get(q.eq![1]);
      if (!row || db.refuse) return { data: [], error: null };
      const put = db.put(q.payload.data as Doc);
      return { data: [{ id: put.id, updated_at: put.updated_at }], error: null };
    }
    return { data: null, error: null };
  };
  const self: any = {
    select(cols: string) {
      if (q.op === 'select') q.cols = cols;
      else q.returning = true;
      return self;
    },
    order: () => self,
    range(from: number, to: number) {
      q.range = [from, to];
      return self;
    },
    in(_col: string, ids: string[]) {
      q.ids = ids;
      return self;
    },
    eq(col: string, value: string) {
      q.eq = [col, value];
      return self;
    },
    upsert(payload: unknown) {
      q.op = 'upsert';
      q.payload = payload;
      return self;
    },
    update(payload: unknown) {
      q.op = 'update';
      q.payload = payload;
      return self;
    },
    delete: () => self,
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  };
  void table;
  return self;
}

const client = {
  from: (table: string) => builder(table),
  channel() {
    const ch: any = {
      on(_type: string, _filter: unknown, callback: (payload: unknown) => void) {
        db.listeners.push(callback);
        return ch;
      },
      subscribe(callback?: (status: string) => void) {
        setTimeout(() => callback?.('SUBSCRIBED'), 0);
        return ch;
      },
    };
    return ch;
  },
  removeChannel: async () => 'ok',
  rpc: async () => ({ error: null }),
} as unknown as SupabaseClient;

const errors: string[] = [];
/** Refusals said earlier that a later save put right. */
const over: string[] = [];
let renders = 0;

function Harness() {
  const [items, setItems] = useState<Doc[]>([]);
  const { status, problem, retry } = useOnlineList<Doc>({ client, userId: 'me', table: 'ws_documents', items, setItems, onError: (m) => errors.push(m), onErrorOver: (m) => over.push(m) });
  renders += 1;
  (window as any).__ui = {
    items,
    status,
    problem,
    retry,
    renders,
    edit: (id: string, title: string) => setItems((cur) => cur.map((d) => (d.id === id ? { ...d, title } : d))),
    add: (doc: Doc) => setItems((cur) => [doc, ...cur]),
  };
  return <pre id="out">{JSON.stringify({ status, titles: items.map((d) => `${d.id}:${d.title}`) })}</pre>;
}

db.put({ id: 'a', ownerId: 'me', title: 'Mine' });
db.put({ id: 'b', ownerId: 'nora', title: 'Shared' });
(window as any).__db = db;
(window as any).__errors = errors;
(window as any).__over = over;
createRoot(document.getElementById('root')!).render(<Harness />);
