import React from 'react';
import { BookOpen, Eye, HeartPulse, Shield, Zap, type LucideProps } from 'lucide-react';
import { attributeColor, type AttributeKey } from '../../lib/temple/attributes';

const ICONS: Record<AttributeKey, React.FC<LucideProps>> = {
  vitality: HeartPulse,
  knowledge: BookOpen,
  spirit: Eye,
  dexterity: Zap,
  endurance: Shield,
};

/** An attribute's icon in its own colour (the same everywhere an attribute shows). */
export const AttributeIcon: React.FC<{ attribute: AttributeKey; size?: number; color?: string }> = ({ attribute, size = 14, color }) => {
  const Icon = ICONS[attribute];
  return <Icon size={size} color={color ?? attributeColor(attribute)} aria-hidden="true" />;
};
