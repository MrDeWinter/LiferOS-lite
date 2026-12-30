/**
 * Comments pinned to a spot on a map or a canvas: what someone says about a place, with the replies under
 * it, resolved once it's dealt with. Kept on the map's or canvas's own row (`comments`), each at a point in its units
 * (the map's picture pixels, the canvas's board units). Pure.
 */

export interface SpotReply {
  id: string;
  /** Who wrote it: a person's id, or an agent's name (`agent`). */
  by: string;
  agent?: string;
  at: string;
  text: string;
  editedAt?: string;
}

export interface SpotComment extends SpotReply {
  x: number;
  y: number;
  replies: SpotReply[];
  resolved?: { by: string; at: string };
}

export const SPOT_LIMITS = { comments: 200, replies: 60, text: 2000 } as const;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(v);
const iso = (v: unknown, fallback: string) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : fallback);
const finite = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v * 10) / 10)) : null);

function cleanReply(raw: unknown, now: string): SpotReply | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const text = str(r.text, SPOT_LIMITS.text);
  if (!isId(r.id) || !text || typeof r.by !== 'string' || !r.by) return null;
  return { id: r.id, by: str(r.by, 80), ...(str(r.agent, 80) ? { agent: str(r.agent, 80) } : {}), at: iso(r.at, now), text, ...(typeof r.editedAt === 'string' ? { editedAt: iso(r.editedAt, now) } : {}) };
}

/** Comments as kept: each once, with words, at a point within `reach` of the middle (a canvas is boundless). */
export function cleanSpotComments(raw: unknown, reach = 3_000_000): SpotComment[] {
  const now = new Date().toISOString();
  const out: SpotComment[] = [];
  for (const c of Array.isArray(raw) ? raw : []) {
    const head = cleanReply(c, now);
    const r = (c ?? {}) as Record<string, unknown>;
    const x = finite(r.x, -reach, reach);
    const y = finite(r.y, -reach, reach);
    if (!head || x === null || y === null || out.some((o) => o.id === head.id)) continue;
    const replies: SpotReply[] = [];
    for (const rr of Array.isArray(r.replies) ? r.replies : []) {
      const reply = cleanReply(rr, now);
      if (reply && !replies.some((q) => q.id === reply.id)) replies.push(reply);
    }
    const res = (r.resolved ?? null) as Record<string, unknown> | null;
    out.push({ ...head, x, y, replies: replies.slice(0, SPOT_LIMITS.replies), ...(res && typeof res.by === 'string' ? { resolved: { by: str(res.by, 80), at: iso(res.at, now) } } : {}) });
    if (out.length >= SPOT_LIMITS.comments) break;
  }
  return out;
}

let seq = 0;
export const spotId = (what = 'comment') => `${what}-${Date.now().toString(36)}${(seq++ % 1296).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** A new comment at a point. */
export function addSpotComment(list: readonly SpotComment[], input: { x: number; y: number; by: string; agent?: string; text: string; at: string; id?: string }): SpotComment[] {
  const text = input.text.trim().slice(0, SPOT_LIMITS.text);
  if (!text) throw new Error('Write something to comment.');
  if (list.length >= SPOT_LIMITS.comments) throw new Error(`There are ${SPOT_LIMITS.comments} comments here already: resolve and delete some first.`);
  return [...list, { id: input.id ?? spotId(), by: input.by, ...(input.agent ? { agent: input.agent } : {}), at: input.at, text, x: input.x, y: input.y, replies: [] }];
}

/** A reply under a comment. */
export function replyToSpot(list: readonly SpotComment[], commentId: string, input: { by: string; agent?: string; text: string; at: string; id?: string }): SpotComment[] {
  const text = input.text.trim().slice(0, SPOT_LIMITS.text);
  if (!text) throw new Error('Write something to reply.');
  const c = list.find((x) => x.id === commentId);
  if (!c) throw new Error('That comment isn’t here any more.');
  if (c.replies.length >= SPOT_LIMITS.replies) throw new Error('That conversation is long enough: start a new comment.');
  return list.map((x) => (x.id === commentId ? { ...x, replies: [...x.replies, { id: input.id ?? spotId('reply'), by: input.by, ...(input.agent ? { agent: input.agent } : {}), at: input.at, text }], ...(x.resolved ? { resolved: undefined } : {}) } : x)).map(stripUndefined);
}

const stripUndefined = (c: SpotComment): SpotComment => {
  if (c.resolved) return c;
  const { resolved: _r, ...rest } = c;
  return rest as SpotComment;
};

/** Resolved (dealt with), or open again. */
export const resolveSpot = (list: readonly SpotComment[], commentId: string, by: string | null, at: string): SpotComment[] =>
  list.map((x) => (x.id !== commentId ? x : by ? { ...x, resolved: { by, at } } : stripUndefined({ ...x, resolved: undefined })));

/** Words changed by whoever wrote them. */
export function editSpot(list: readonly SpotComment[], commentId: string, replyId: string | null, text: string, at: string): SpotComment[] {
  const words = text.trim().slice(0, SPOT_LIMITS.text);
  if (!words) throw new Error('A comment needs words: delete it instead.');
  return list.map((x) => {
    if (x.id !== commentId) return x;
    if (!replyId) return { ...x, text: words, editedAt: at };
    return { ...x, replies: x.replies.map((r) => (r.id === replyId ? { ...r, text: words, editedAt: at } : r)) };
  });
}

/** A comment (with its replies) or one reply taken away. */
export const removeSpot = (list: readonly SpotComment[], commentId: string, replyId: string | null = null): SpotComment[] =>
  replyId ? list.map((x) => (x.id === commentId ? { ...x, replies: x.replies.filter((r) => r.id !== replyId) } : x)) : list.filter((x) => x.id !== commentId);

/** A comment moved to another point. */
export const moveSpot = (list: readonly SpotComment[], commentId: string, x: number, y: number): SpotComment[] => list.map((c) => (c.id === commentId ? { ...c, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 } : c));

/** Who may change or delete a comment or reply: its writer; and the owner of the map's world deletes any. */
export const maySpot = (item: Pick<SpotReply, 'by' | 'agent'>, me: string, isOwner: boolean) => ({ edit: !item.agent && item.by === me, remove: (!item.agent && item.by === me) || isOwner });
