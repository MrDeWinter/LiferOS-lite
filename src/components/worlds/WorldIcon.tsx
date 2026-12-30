import React from 'react';
import {
  BookOpen,
  Building2,
  CalendarDays,
  Castle,
  Cpu,
  Crown,
  Flag,
  Gem,
  Globe2,
  Heart,
  Leaf,
  MapPin,
  PawPrint,
  Rocket,
  ScrollText,
  Shield,
  Sparkles,
  Swords,
  User,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { initialsOf, TYPE_COLOR_VAR, type Card, type CardType, type TypeIcon } from '../../lib/worlds/model';

const ICONS: Record<TypeIcon, LucideIcon> = {
  user: User,
  users: Users,
  'map-pin': MapPin,
  castle: Castle,
  shield: Shield,
  gem: Gem,
  calendar: CalendarDays,
  sparkles: Sparkles,
  book: BookOpen,
  flag: Flag,
  swords: Swords,
  leaf: Leaf,
  paw: PawPrint,
  scroll: ScrollText,
  building: Building2,
  rocket: Rocket,
  cpu: Cpu,
  heart: Heart,
  crown: Crown,
  globe: Globe2,
};

export const TypeGlyph: React.FC<{ icon: TypeIcon; size?: number }> = ({ icon, size = 14 }) => {
  const Icon = ICONS[icon] ?? Sparkles;
  return <Icon size={size} strokeWidth={1.8} aria-hidden />;
};

/** A type's name with its colour and icon (the colour is never the only sign). */
export const TypeChip: React.FC<{ type: CardType | undefined }> = ({ type }) =>
  type ? (
    <span className="world-typechip" style={{ ['--world-tone' as string]: TYPE_COLOR_VAR[type.color] }}>
      <TypeGlyph icon={type.icon} size={12} />
      {type.name}
    </span>
  ) : null;

/** A card's face: its picture, or its initials on its type's colour. */
export const CardFace: React.FC<{ card: Pick<Card, 'name' | 'picture'>; type: CardType | undefined; size?: number; shape?: 'round' | 'portrait' }> = ({ card, type, size = 24, shape = 'round' }) => {
  const tone = TYPE_COLOR_VAR[type?.color ?? 'grey'];
  const style: React.CSSProperties = {
    ['--world-tone' as string]: tone,
    width: size,
    height: shape === 'portrait' ? Math.round((size * 4) / 3) : size,
    fontSize: Math.max(8, Math.round(size * 0.36)),
  };
  return (
    <span className={`world-face${shape === 'portrait' ? ' world-face--portrait' : ''}`} style={style} aria-hidden="true">
      {card.picture ? <img src={card.picture} alt="" /> : initialsOf(card.name)}
    </span>
  );
};
