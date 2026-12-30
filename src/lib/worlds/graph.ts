/**
 * The world graph (Stage 3, on a world's Home): every card, linked by what names it (writing and reference
 * properties, backlinks.ts) and by the ties in its relation trees (trees.ts). Pure.
 *
 * The layout is worked out once for what's shown (a simple force layout: links pull, cards push apart, each type
 * gathers in its own direction), never left running, so nothing moves by itself. Cards the author dragged stay where
 * they were put (`pins`).
 */

export interface GraphNode {
  id: string;
  typeId: string;
  x: number;
  y: number;
  /** How many links it has. */
  degree: number;
}

export interface GraphLink {
  from: string;
  to: string;
  /** How many reasons join them (mentions, references, ties). */
  weight: number;
}

/** The links, each pair once, from any number of lists of joined pairs. */
export function mergeLinks(...lists: { from: string; to: string }[][]): GraphLink[] {
  const by = new Map<string, GraphLink>();
  for (const list of lists) {
    for (const l of list) {
      if (l.from === l.to) continue;
      const [a, b] = [l.from, l.to].sort() as [string, string];
      const key = `${a}|${b}`;
      const was = by.get(key);
      if (was) was.weight += 1;
      else by.set(key, { from: a, to: b, weight: 1 });
    }
  }
  return [...by.values()];
}

/** A number from a string that's the same every time (so a layout starts the same everywhere). */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

/**
 * Places the cards: each type in its own direction from the middle, the most linked nearer the middle, then pulled
 * together along links and pushed apart, `rounds` times. Pinned cards stay put and pull their neighbours.
 */
export function layoutGraph(cards: { id: string; typeId: string }[], links: GraphLink[], options: { pins?: Record<string, [number, number]>; typeOrder?: string[]; rounds?: number; spacing?: number } = {}): GraphNode[] {
  const spacing = options.spacing ?? 90;
  const pins = options.pins ?? {};
  const types = options.typeOrder?.length ? options.typeOrder : [...new Set(cards.map((c) => c.typeId))];
  const degree = new Map<string, number>();
  for (const l of links) {
    degree.set(l.from, (degree.get(l.from) ?? 0) + 1);
    degree.set(l.to, (degree.get(l.to) ?? 0) + 1);
  }
  const maxDegree = Math.max(1, ...degree.values());
  const radius = spacing * Math.max(2, Math.sqrt(cards.length) * 1.2);
  const nodes: GraphNode[] = cards.map((c) => {
    const pin = pins[c.id];
    if (pin) return { id: c.id, typeId: c.typeId, x: pin[0], y: pin[1], degree: degree.get(c.id) ?? 0 };
    const t = Math.max(0, types.indexOf(c.typeId));
    const angle = ((t + 0.15 + hash(c.id) * 0.7) / Math.max(1, types.length)) * Math.PI * 2;
    const d = radius * (0.35 + 0.65 * (1 - (degree.get(c.id) ?? 0) / maxDegree)) * (0.7 + hash(`${c.id}r`) * 0.3);
    return { id: c.id, typeId: c.typeId, x: Math.cos(angle) * d, y: Math.sin(angle) * d, degree: degree.get(c.id) ?? 0 };
  });
  relax(nodes, links, { pinned: new Set(Object.keys(pins)), rounds: options.rounds ?? 220, spacing });
  return nodes;
}

/** Pulls linked cards together and pushes all apart, in place. Pinned cards don't move. */
export function relax(nodes: GraphNode[], links: GraphLink[], options: { pinned?: Set<string>; rounds?: number; spacing?: number } = {}): void {
  const spacing = options.spacing ?? 90;
  const pinned = options.pinned ?? new Set<string>();
  const at = new Map(nodes.map((n) => [n.id, n]));
  const rounds = options.rounds ?? 60;
  for (let r = 0; r < rounds; r += 1) {
    const cool = 1 - r / (rounds + 1);
    const fx = new Map<string, number>();
    const fy = new Map<string, number>();
    const add = (id: string, x: number, y: number) => {
      fx.set(id, (fx.get(id) ?? 0) + x);
      fy.set(id, (fy.get(id) ?? 0) + y);
    };
    // Apart.
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const a = nodes[i]!;
        const b = nodes[j]!;
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1) {
          dx = hash(a.id + b.id) - 0.5;
          dy = hash(b.id + a.id) - 0.5;
          d2 = 1;
        }
        if (d2 > spacing * spacing * 16) continue;
        const f = (spacing * spacing) / d2;
        const d = Math.sqrt(d2);
        add(a.id, (dx / d) * f, (dy / d) * f);
        add(b.id, (-dx / d) * f, (-dy / d) * f);
      }
    }
    // Together along links.
    for (const l of links) {
      const a = at.get(l.from);
      const b = at.get(l.to);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.max(1, Math.hypot(dx, dy));
      const f = ((d - spacing * 1.4) / d) * 0.12 * Math.min(3, l.weight);
      add(a.id, dx * f, dy * f);
      add(b.id, -dx * f, -dy * f);
    }
    // A little towards the middle, so groups without links don't drift away.
    for (const n of nodes) add(n.id, -n.x * 0.004, -n.y * 0.004);
    for (const n of nodes) {
      if (pinned.has(n.id)) continue;
      const mx = Math.max(-spacing, Math.min(spacing, (fx.get(n.id) ?? 0) * cool));
      const my = Math.max(-spacing, Math.min(spacing, (fy.get(n.id) ?? 0) * cool));
      n.x += mx;
      n.y += my;
    }
  }
}

/** The cards one card is linked to. */
export function neighboursOf(links: GraphLink[], id: string): Set<string> {
  const out = new Set<string>();
  for (const l of links) {
    if (l.from === id) out.add(l.to);
    if (l.to === id) out.add(l.from);
  }
  return out;
}
