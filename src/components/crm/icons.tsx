import React from 'react';
import { Briefcase, Building2, CheckSquare, Compass, FileText, Handshake, IdCard, LayoutDashboard, Mails, Megaphone, MessageCircle, Plug, SlidersHorizontal, Sparkles, StickyNote, UserPlus, Users, type LucideIcon } from 'lucide-react';
import type { CrmRecordType } from '../../types/crm';

/** Each record type's icon, as a component (the empty list's illustration draws it too). */
export const RECORD_ICON_TYPES: Record<CrmRecordType, LucideIcon> = {
  lead: UserPlus,
  deal: Handshake,
  contact: Users,
  organization: Building2,
  application: Briefcase,
};

/** One icon per CRM area, used in the CRM sidebar, breadcrumbs and menus. */
export const RECORD_ICONS = Object.fromEntries(
  Object.entries(RECORD_ICON_TYPES).map(([type, Icon]) => [type, <Icon size={15} />]),
) as Record<CrmRecordType, React.ReactNode>;

export const DISCOVER_ICON = <Compass size={15} />;
export const PROFILE_ICON = <IdCard size={15} />;
export const CVS_ICON = <FileText size={15} />;
export const COACH_ICON = <Sparkles size={15} />;

export const DASHBOARD_ICON = <LayoutDashboard size={15} />;
export const NOTES_ICON = <StickyNote size={15} />;
export const TASKS_ICON = <CheckSquare size={15} />;
export const TEMPLATES_ICON = <Mails size={15} />;
export const CAMPAIGNS_ICON = <Megaphone size={15} />;
export const MESSAGES_ICON = <MessageCircle size={15} />;
export const CUSTOMISE_ICON = <SlidersHorizontal size={15} />;
export const CONNECTIONS_ICON = <Plug size={15} />;
