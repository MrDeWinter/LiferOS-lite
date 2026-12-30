/**
 * A world's relation trees: a family, an organisation, an army, a court. Pure.
 *
 * People are nodes (a card, or just a name); ties join them, each of a kind the tree names for itself ("Parent of",
 * "Reports to", "Sworn to"). Kinds have a shape: `partner` (side by side, with a dot in the line that children can hang
 * from), `down` (the one above to the one below) or `side` (any other tie). A tie's `from` is a person or, for a child
 * of a pair, the partnership tie it hangs from. A tree can have versions (before the war, after the war): each has its
 * own people and ties. Each tie between two cards is also a link between them, for the world graph and a card's
 * Relations.
 */

import { mapId } from './maps';

export type TieShape = 'partner' | 'down' | 'side';
export type TieStyle = 'solid' | 'dashed' | 'dotted';

export interface TieKind {
  id: string;
  /** How it reads from the first to the second ("Parent of"). */
  name: string;
  shape: TieShape;
  style: TieStyle;
}

export interface TreeNode {
  id: string;
  cardId?: string;
  name?: string;
  x: number;
  y: number;
  deceased?: boolean;
}

export interface Tie {
  id: string;
  kindId: string;
  /** A person, or (for a child of a pair) the partnership tie. */
  from: string;
  to: string;
  label?: string;
  style?: TieStyle;
}

export interface TreeVersion {
  id: string;
  name: string;
  nodes: TreeNode[];
  ties: Tie[];
}

export const TREE_PRESETS = ['family', 'organisation', 'military', 'court', 'blank'] as const;
export type TreePreset = (typeof TREE_PRESETS)[number];

export interface RelationTree {
  id: string;
  worldId: string;
  kind: 'tree';
  name: string;
  preset: TreePreset;
  tieKinds: TieKind[];
  versions: TreeVersion[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  by?: string;
}

export const PRESET_NAMES: Record<TreePreset, { name: string; says: string }> = {
  family: { name: 'Family', says: 'Parents, partners and children; children hang from the pair.' },
  organisation: { name: 'Organisation', says: 'Who reports to whom, and who works together.' },
  military: { name: 'Military', says: 'The chain of command, and who serves beside whom.' },
  court: { name: 'Court', says: 'Who is sworn to whom, marriages, advisers and rivals.' },
  blank: { name: 'Blank', says: 'Ties you name yourself.' },
};

export function presetKinds(preset: TreePreset): TieKind[] {
  const k = (id: string, name: string, shape: TieShape, style: TieStyle = 'solid'): TieKind => ({ id, name, shape, style });
  switch (preset) {
    case 'family':
      return [k('partner', 'Partner of', 'partner'), k('parent', 'Parent of', 'down'), k('sibling', 'Sibling of', 'side', 'dotted')];
    case 'organisation':
      return [k('leads', 'Leads', 'down'), k('works-with', 'Works with', 'side', 'dashed')];
    case 'military':
      return [k('commands', 'Commands', 'down'), k('serves-beside', 'Serves beside', 'side', 'dashed')];
    case 'court':
      return [k('liege', 'Liege of', 'down'), k('married', 'Married to', 'partner'), k('advises', 'Advises', 'side', 'dashed'), k('rival', 'Rival of', 'side', 'dotted')];
    default:
      return [k('linked', 'Linked to', 'side')];
  }
}

export const TREE_LIMITS = { name: 120, versions: 12, nodes: 600, ties: 1500, kinds: 20, label: 60 } as const;
export const NODE_W = 168;
export const NODE_H = 56;
export const GRID = 20;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(v);
const iso = (v: unknown, fallback: string) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : fallback);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.max(-100_000, Math.min(100_000, v))) : 0);
const STYLES: TieStyle[] = ['solid', 'dashed', 'dotted'];
const SHAPES: TieShape[] = ['partner', 'down', 'side'];

function cleanVersion(raw: unknown, kinds: Set<string>): TreeVersion | null {
  const r = raw as Record<string, unknown>;
  if (!isId(r?.id)) return null;
  const nodes: TreeNode[] = [];
  for (const n of Array.isArray(r.nodes) ? r.nodes : []) {
    const nn = n as Record<string, unknown>;
    const name = str(nn?.name, 120);
    if (!isId(nn?.id) || nodes.some((x) => x.id === nn.id) || (!isId(nn.cardId) && !name)) continue;
    nodes.push({ id: nn.id, ...(isId(nn.cardId) ? { cardId: nn.cardId } : {}), ...(name && !isId(nn.cardId) ? { name } : {}), x: num(nn.x), y: num(nn.y), ...(nn.deceased === true ? { deceased: true } : {}) });
  }
  const nodeIds = new Set(nodes.map((n) => n.id));
  const ties: Tie[] = [];
  const raws = (Array.isArray(r.ties) ? r.ties : []) as Record<string, unknown>[];
  const tieIds = new Set(raws.map((t) => t?.id).filter(isId));
  for (const t of raws) {
    if (!isId(t?.id) || ties.some((x) => x.id === t.id) || !isId(t.kindId) || !kinds.has(t.kindId)) continue;
    if (!isId(t.to) || !nodeIds.has(t.to) || !isId(t.from) || (!nodeIds.has(t.from) && !tieIds.has(t.from)) || t.from === t.to) continue;
    const label = str(t.label, TREE_LIMITS.label);
    ties.push({ id: t.id, kindId: t.kindId, from: t.from, to: t.to, ...(label ? { label } : {}), ...(STYLES.includes(t.style as TieStyle) ? { style: t.style as TieStyle } : {}) });
  }
  // A child hangs only from a tie that's there (and isn't a child's own).
  const kept = ties.filter((t) => nodeIds.has(t.from) || ties.some((p) => p.id === t.from && nodeIds.has(p.from)));
  return { id: r.id, name: str(r.name, 60) || 'Now', nodes: nodes.slice(0, TREE_LIMITS.nodes), ties: kept.slice(0, TREE_LIMITS.ties) };
}

export function cleanTree(raw: unknown): RelationTree | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = str(r.name, TREE_LIMITS.name);
  if (!isId(r.id) || !isId(r.worldId) || !name) return null;
  const preset = TREE_PRESETS.includes(r.preset as TreePreset) ? (r.preset as TreePreset) : 'blank';
  const tieKinds: TieKind[] = [];
  for (const k of Array.isArray(r.tieKinds) ? r.tieKinds : []) {
    const kk = k as Record<string, unknown>;
    const kname = str(kk?.name, 40);
    if (!isId(kk?.id) || !kname || tieKinds.some((x) => x.id === kk.id)) continue;
    tieKinds.push({ id: kk.id, name: kname, shape: SHAPES.includes(kk.shape as TieShape) ? (kk.shape as TieShape) : 'side', style: STYLES.includes(kk.style as TieStyle) ? (kk.style as TieStyle) : 'solid' });
  }
  const kinds = tieKinds.length ? tieKinds.slice(0, TREE_LIMITS.kinds) : presetKinds(preset);
  const kindIds = new Set(kinds.map((k) => k.id));
  const versions = (Array.isArray(r.versions) ? r.versions : []).map((v) => cleanVersion(v, kindIds)).filter((v): v is TreeVersion => v !== null);
  const now = new Date().toISOString();
  return {
    id: r.id,
    worldId: r.worldId,
    kind: 'tree',
    name,
    preset,
    tieKinds: kinds,
    versions: (versions.length ? versions : [{ id: 'version-1', name: 'Now', nodes: [], ties: [] }]).slice(0, TREE_LIMITS.versions),
    createdAt: iso(r.createdAt, now),
    createdBy: str(r.createdBy, 80),
    updatedAt: iso(r.updatedAt, now),
    updatedBy: str(r.updatedBy, 80),
    ...(str(r.by, 80) ? { by: str(r.by, 80) } : {}),
  };
}

export function newTree(input: { id: string; worldId: string; name: string; preset: TreePreset; by: string; at: string }): RelationTree {
  return { id: input.id, worldId: input.worldId, kind: 'tree', name: input.name, preset: input.preset, tieKinds: presetKinds(input.preset), versions: [{ id: 'version-1', name: 'Now', nodes: [], ties: [] }], createdAt: input.at, createdBy: input.by, updatedAt: input.at, updatedBy: input.by };
}

// ---- Changing a version -------------------------------------------------------------------------------------------------

export const versionOf = (tree: RelationTree, versionId?: string | null) => tree.versions.find((v) => v.id === versionId) ?? tree.versions[0]!;
export const withVersion = (tree: RelationTree, version: TreeVersion): RelationTree => ({ ...tree, versions: tree.versions.map((v) => (v.id === version.id ? version : v)) });
export const kindOf = (tree: RelationTree, kindId: string) => tree.tieKinds.find((k) => k.id === kindId);
export const snap = (n: number) => Math.round(n / GRID) * GRID;

const overlaps = (v: TreeVersion, x: number, y: number, skip?: string) => v.nodes.some((n) => n.id !== skip && Math.abs(n.x - x) < NODE_W + 12 && Math.abs(n.y - y) < NODE_H + 12);

/** A free place near (x, y): moved sideways in steps until nothing is in the way. */
export function freeSpot(v: TreeVersion, x: number, y: number, skip?: string): { x: number; y: number } {
  for (let i = 0; i < 60; i += 1) {
    const dx = i === 0 ? 0 : Math.ceil(i / 2) * (NODE_W + 32) * (i % 2 ? 1 : -1);
    if (!overlaps(v, x + dx, y, skip)) return { x: snap(x + dx), y: snap(y) };
  }
  return { x: snap(x), y: snap(y + NODE_H * 2) };
}

/** Where a tie's dot is: the middle of a partnership line (children hang from it). */
export function junctionOf(v: TreeVersion, tieId: string): { x: number; y: number } | null {
  const t = v.ties.find((x) => x.id === tieId);
  const a = t && v.nodes.find((n) => n.id === t.from);
  const b = t && v.nodes.find((n) => n.id === t.to);
  if (!a || !b) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export type Side = 'up' | 'down' | 'left' | 'right';

/**
 * A relative added from a person's handle: above (their parent, their boss), below (their child, their report; a child
 * of someone with one partner hangs from the pair), or beside (a partner, else a tie of the first side kind). Answers
 * the version with the new person placed where there's room, and their id.
 */
export function addRelative(tree: RelationTree, version: TreeVersion, fromId: string, side: Side, who: { cardId?: string; name?: string }, ids = { node: mapId('node'), tie: mapId('tie') }): { version: TreeVersion; nodeId: string } {
  const from = version.nodes.find((n) => n.id === fromId);
  if (!from) throw new Error('That person isn’t in this tree any more.');
  const down = tree.tieKinds.find((k) => k.shape === 'down');
  const partner = tree.tieKinds.find((k) => k.shape === 'partner');
  const sideKind = tree.tieKinds.find((k) => k.shape === 'side');
  const gapY = NODE_H + 84;
  let spot: { x: number; y: number };
  let tie: Tie;
  if (side === 'up') {
    const kind = down ?? sideKind ?? tree.tieKinds[0]!;
    spot = freeSpot(version, from.x, from.y - gapY);
    tie = { id: ids.tie, kindId: kind.id, from: ids.node, to: from.id };
  } else if (side === 'down') {
    const kind = down ?? sideKind ?? tree.tieKinds[0]!;
    const pairs = partner ? version.ties.filter((t) => t.kindId === partner.id && (t.from === from.id || t.to === from.id)) : [];
    const pair = pairs.length === 1 ? pairs[0]! : null;
    const under = pair ? junctionOf(version, pair.id) ?? from : from;
    spot = freeSpot(version, under.x, from.y + gapY);
    tie = { id: ids.tie, kindId: kind.id, from: pair && kind.shape === 'down' ? pair.id : from.id, to: ids.node };
  } else {
    const kind = partner ?? sideKind ?? tree.tieKinds[0]!;
    spot = freeSpot(version, from.x + (side === 'right' ? 1 : -1) * (NODE_W + 72), from.y);
    tie = side === 'right' ? { id: ids.tie, kindId: kind.id, from: from.id, to: ids.node } : { id: ids.tie, kindId: kind.id, from: ids.node, to: from.id };
  }
  const node: TreeNode = { id: ids.node, x: spot.x, y: spot.y, ...(who.cardId ? { cardId: who.cardId } : { name: (who.name ?? '').trim() || 'Someone' }) };
  return { version: { ...version, nodes: [...version.nodes, node], ties: [...version.ties, tie] }, nodeId: ids.node };
}

/** Takes a person out, with every tie to them (and children hanging from their partnerships, which go to the other). */
export function removeNode(version: TreeVersion, nodeId: string): TreeVersion {
  const gone = new Set(version.ties.filter((t) => t.from === nodeId || t.to === nodeId).map((t) => t.id));
  const ties: Tie[] = [];
  for (const t of version.ties) {
    if (gone.has(t.id)) continue;
    if (gone.has(t.from)) {
      // A child of a pair that's no longer a pair: tied to the parent who's still there.
      const pair = version.ties.find((p) => p.id === t.from)!;
      const other = pair.from === nodeId ? pair.to : pair.from;
      if (other !== nodeId) ties.push({ ...t, from: other });
      continue;
    }
    ties.push(t);
  }
  return { ...version, nodes: version.nodes.filter((n) => n.id !== nodeId), ties };
}

export function removeTie(version: TreeVersion, tieId: string): TreeVersion {
  const tie = version.ties.find((t) => t.id === tieId);
  if (!tie) return version;
  return {
    ...version,
    ties: version.ties.filter((t) => t.id !== tieId).map((t) => (t.from === tieId ? { ...t, from: tie.from } : t)),
  };
}

export function connect(version: TreeVersion, from: string, to: string, kindId: string, id = mapId('tie')): TreeVersion {
  if (from === to) throw new Error('A tie joins two people.');
  if (version.ties.some((t) => t.kindId === kindId && ((t.from === from && t.to === to) || (t.from === to && t.to === from)))) return version;
  return { ...version, ties: [...version.ties, { id, kindId, from, to }] };
}

/** A new version, starting as a copy of another. */
export function copyVersion(tree: RelationTree, fromId: string, name: string, id = mapId('version')): RelationTree {
  if (tree.versions.length >= TREE_LIMITS.versions) throw new Error(`A tree can have ${TREE_LIMITS.versions} versions.`);
  const from = versionOf(tree, fromId);
  return { ...tree, versions: [...tree.versions, { ...structuredClone(from), id, name: name.trim().slice(0, 60) || 'Another time' }] };
}

// ---- Reading it -----------------------------------------------------------------------------------------------------------

export const nodeName = (n: Pick<TreeNode, 'cardId' | 'name'>, cardName: (id: string) => string | undefined) => (n.cardId && cardName(n.cardId)) || n.name || 'Someone';

/** The two people a tie joins (a child of a pair is joined to both parents). */
export function tieEnds(version: TreeVersion, tie: Tie): { from: TreeNode[]; to: TreeNode | undefined } {
  const to = version.nodes.find((n) => n.id === tie.to);
  const direct = version.nodes.find((n) => n.id === tie.from);
  if (direct) return { from: [direct], to };
  const pair = version.ties.find((t) => t.id === tie.from);
  return { from: pair ? [pair.from, pair.to].map((id) => version.nodes.find((n) => n.id === id)).filter((n): n is TreeNode => !!n) : [], to };
}

export interface Relation {
  tree: RelationTree;
  version: TreeVersion;
  /** "Parent of", "Partner of", …, read from the card's side ("Child of" for the other end of Parent of). */
  says: string;
  other: TreeNode;
  /** The versions it holds in (all of them when it's the same in every version). */
  versions: string[];
}

const reverse: Record<string, string> = { 'Parent of': 'Child of', Leads: 'Led by', Commands: 'Commanded by', 'Liege of': 'Sworn to', Advises: 'Advised by' };

/** What a card is to others in the world's trees: each once, with the versions it holds in (the first version's place first). */
export function relationsOf(trees: RelationTree[], cardId: string): Relation[] {
  const out: Relation[] = [];
  const seen = new Map<string, Relation>();
  const push = (r: Omit<Relation, 'versions'>) => {
    const key = `${r.tree.id}|${r.says}|${r.other.cardId ?? `name:${r.other.name}`}`;
    const was = seen.get(key);
    if (was) {
      if (!was.versions.includes(r.version.name)) was.versions.push(r.version.name);
      return;
    }
    const rel = { ...r, versions: [r.version.name] };
    seen.set(key, rel);
    out.push(rel);
  };
  for (const tree of trees) {
    for (const version of tree.versions) {
      const mine = version.nodes.filter((n) => n.cardId === cardId).map((n) => n.id);
      if (!mine.length) continue;
      for (const tie of version.ties) {
        const kind = kindOf(tree, tie.kindId);
        if (!kind) continue;
        const { from, to } = tieEnds(version, tie);
        if (!to) continue;
        const name = tie.label || kind.name;
        if (from.some((n) => mine.includes(n.id))) push({ tree, version, says: name, other: to });
        if (mine.includes(to.id)) for (const f of from) push({ tree, version, says: kind.shape === 'partner' || kind.shape === 'side' ? name : reverse[kind.name] ?? `${name} (from)`, other: f });
      }
    }
  }
  return out;
}

/** Ties between cards (each once), for the world graph. */
export function treeLinks(trees: RelationTree[]): { from: string; to: string }[] {
  const seen = new Set<string>();
  const out: { from: string; to: string }[] = [];
  for (const tree of trees) {
    for (const version of tree.versions) {
      for (const tie of version.ties) {
        const { from, to } = tieEnds(version, tie);
        for (const f of from) {
          if (!f.cardId || !to?.cardId || f.cardId === to.cardId) continue;
          const key = [f.cardId, to.cardId].sort().join('|');
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ from: f.cardId, to: to.cardId });
        }
      }
    }
  }
  return out;
}
