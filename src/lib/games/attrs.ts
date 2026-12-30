import { ATTRIBUTES, type AttributeKey, type SubKey } from '../temple/attributes';

/**
 * The games' five attributes. Traits, roles, bosses' weaknesses and gear are drawn from saved seeds over these lists, so
 * adding to them or changing their order would change raids and gear people already have.
 */
export type GameAttr = AttributeKey;

export const GAME_ATTRS: readonly GameAttr[] = ['vitality', 'knowledge', 'spirit', 'dexterity', 'endurance'];

export const isGameAttr = (value: unknown): value is GameAttr => GAME_ATTRS.includes(value as GameAttr);

export const GAME_ATTRIBUTES = ATTRIBUTES.filter((a) => isGameAttr(a.key));

/** The sixteen parts gear can name, in the order its seeds were drawn over. */
export const GAME_SUBS: readonly SubKey[] = GAME_ATTRIBUTES.flatMap((a) => a.subs.map((s) => s.key));
