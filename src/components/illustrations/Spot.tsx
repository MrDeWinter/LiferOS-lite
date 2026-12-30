/**
 * Spot illustrations for LiferOS's empty states: a feature's interface abstracted to a few cards,
 * bars and one floating element, drawn as SVG on a 160 square and themed by `spot.css`.
 *
 * The method and the layouts' geometry are Spotkit's (github.com/Devesh-Shirsath/spotkit,
 * MIT, © 2026 Devesh Shirsath): one 0.5 hairline in one colour, one shadow, one fade, fills for
 * hierarchy, no text. LiferOS's one change is the icons: Spotkit draws Phosphor glyphs, LiferOS
 * draws its own Lucide ones, so an illustration's icon is the same one the buttons beside it use.
 *
 * Decorative: the words next to an illustration say what it shows, so it's hidden from screen
 * readers. Nothing moves.
 *
 * Spotkit's notice, kept with the layouts taken from it:
 *
 *   MIT License
 *
 *   Copyright (c) 2026 Devesh Shirsath
 *
 *   Permission is hereby granted, free of charge, to any person obtaining a copy
 *   of this software and associated documentation files (the "Software"), to deal
 *   in the Software without restriction, including without limitation the rights
 *   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 *   copies of the Software, and to permit persons to whom the Software is
 *   furnished to do so, subject to the following conditions:
 *
 *   The above copyright notice and this permission notice shall be included in all
 *   copies or substantial portions of the Software.
 *
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 *   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 *   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 *   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 *   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 *   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 *   SOFTWARE.
 */
import { useId, type ReactNode } from 'react';
import {
  Bell,
  Bot,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronRight,
  CircleUserRound,
  FileText,
  Gem,
  Image as ImageIcon,
  Mail,
  MapPin,
  MessageCircle,
  Moon,
  Phone,
  Presentation,
  Search,
  Send,
  Sheet as SheetIcon,
  Sun,
  Sunrise,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import './spot.css';

export type SpotKind =
  | 'records'
  | 'search'
  | 'pages'
  | 'inbox'
  | 'chat'
  | 'pictures'
  | 'schedule'
  | 'connect'
  | 'calendar'
  | 'notifications'
  | 'worlds';

interface SpotProps {
  kind: SpotKind;
  /** The feature's own icon where the layout has one (a CRM record type's, say). */
  icon?: LucideIcon;
  size?: 'regular' | 'small';
  className?: string;
}

// ---- Tokens (fallbacks are the light look) ----------------------------------------------------

const LINE = 'var(--il-line, #c4c4cb)';
const GHOST = 'var(--il-ghost, #ececf0)';
const SURFACE = 'var(--il-surface, #ffffff)';
const STROKE = 'var(--il-stroke, #1d1d1f)';
const SOFT = 'var(--il-stroke-soft, #8e8e93)';
const FILL = 'var(--il-fill, #dedee4)';
const FILL_SOFT = 'var(--il-fill-soft, #eaeaef)';
const ACCENT = 'var(--il-accent, #5856d6)';
const TINTS = ['var(--il-tint-1, #096e90)', 'var(--il-tint-2, #1f7534)', 'var(--il-tint-3, #a64a00)', 'var(--il-tint-4, #ca0014)'];

const hair = { stroke: LINE, strokeWidth: 0.5 } as const;

interface Ids {
  panel: string;
  lift: string;
  liftL: string;
}

// ---- Primitives ---------------------------------------------------------------------------------

/** A placeholder bar: filled and fully rounded. Pairs are short over long, never equal. */
function Bar({ x, y, w, h, fill = FILL }: { x: number; y: number; w: number; h: number; fill?: string }) {
  return <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={fill} />;
}

/** A bar outlined instead of filled: a place where something would be, and isn't. */
function HollowBar({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return <rect x={x} y={y} width={w} height={h} rx={h / 2} fill="none" {...hair} />;
}

/** A sheet: a backdrop (ghost) or a card (surface), always with the hairline. */
function Sheet({ x, y, w, h, r, fill = GHOST, filter }: { x: number; y: number; w: number; h: number; r: number; fill?: string; filter?: string }) {
  const rect = <rect x={x} y={y} width={w} height={h} rx={r} fill={fill} {...hair} />;
  return filter ? <g filter={filter}>{rect}</g> : rect;
}

/** The base panel that fades out: rounded top, open bottom. */
function FadePanel({ x, w, ids }: { x: number; w: number; ids: Ids }) {
  return <path d={`M${x} 18a10 10 0 0 1 10 -10h${w - 20}a10 10 0 0 1 10 10V160H${x}z`} fill={ids.panel} {...hair} />;
}

/** One of LiferOS's own icons, placed at (x, y) and `size` units wide. */
function Glyph({ icon: Icon, x, y, size, color = SOFT }: { icon: LucideIcon; x: number; y: number; size: number; color?: string }) {
  return <Icon x={x} y={y} size={size} color={color} strokeWidth={1.5} aria-hidden="true" focusable="false" />;
}

function Kebab({ x, y }: { x: number; y: number }) {
  return (
    <>
      <circle cx={x} cy={y} r={1.15} fill={SOFT} />
      <circle cx={x} cy={y + 3.6} r={1.15} fill={SOFT} />
      <circle cx={x} cy={y + 7.2} r={1.15} fill={SOFT} />
    </>
  );
}

function Rule({ x, y, w, opacity = 0.8 }: { x: number; y: number; w: number; opacity?: number }) {
  return <rect x={x} y={y} width={w} height={0.5} fill={LINE} opacity={opacity} />;
}

function Upright({ x, y, h, opacity = 0.55 }: { x: number; y: number; h: number; opacity?: number }) {
  return <rect x={x} y={y} width={0.5} height={h} fill={LINE} opacity={opacity} />;
}

/** A dot: filled is yes, hollow is no. */
function Dot({ x, y, on }: { x: number; y: number; on: boolean }) {
  return on ? <circle cx={x} cy={y} r={3} fill={FILL} /> : <circle cx={x} cy={y} r={3} fill="none" {...hair} />;
}

// ---- Layouts (Spotkit's numbering) --------------------------------------------------------------

type Drawing = { fade: ReactNode; float: ReactNode };

/** L1 Header + rows: many of one thing. A CRM list. */
function records(ids: Ids, icon: LucideIcon = Users): Drawing {
  return {
    fade: (
      <>
        <Sheet x={11} y={18} w={138} h={152} r={15} />
        <Sheet x={16} y={13} w={128} h={152} r={12} />
        <FadePanel x={21} w={118} ids={ids} />
        {[60, 81, 102].map((y) => (
          <g key={y}>
            <Glyph icon={CircleUserRound} x={33} y={y} size={15} />
            <Bar x={57} y={y + 0.5} w={28} h={4.2} />
            <Bar x={57} y={y + 7.9} w={52} h={5.2} />
          </g>
        ))}
      </>
    ),
    float: (
      <>
        <Sheet x={11} y={24} w={138} h={27} r={8} fill={SURFACE} filter={ids.liftL} />
        <Glyph icon={icon} x={27} y={29.5} size={16} color={STROKE} />
        <Bar x={52} y={30.3} w={29} h={4.8} />
        <Bar x={52} y={38.7} w={58} h={6} />
      </>
    ),
  };
}

/** L3 Tab bar: one filter chosen from several, and the rows it left empty. */
function search(ids: Ids, icon: LucideIcon = FileText): Drawing {
  return {
    fade: (
      <>
        <Sheet x={17} y={12} w={126} h={158} r={16} />
        <FadePanel x={24} w={112} ids={ids} />
        {[62, 84, 106].map((y) => (
          <g key={y} opacity={0.75}>
            <Glyph icon={icon} x={34} y={y} size={13} />
            <HollowBar x={54} y={y - 0.5} w={30} h={4.2} />
            <HollowBar x={54} y={y + 6.9} w={54} h={5.2} />
          </g>
        ))}
      </>
    ),
    float: (
      <>
        <Sheet x={11} y={24} w={138} h={24} r={8} fill={SURFACE} filter={ids.liftL} />
        <Glyph icon={Search} x={21} y={29.5} size={13} color={STROKE} />
        <rect x={40} y={30.5} width={22} height={11} rx={5.5} fill="none" {...hair} />
        <Bar x={45} y={34.6} w={12} h={2.8} />
        <rect x={66} y={30.5} width={26} height={11} rx={5.5} fill={FILL_SOFT} />
        <Bar x={71} y={34.6} w={16} h={2.8} fill={SOFT} />
        <rect x={96} y={30.5} width={20} height={11} rx={5.5} fill="none" {...hair} />
        <Bar x={101} y={34.6} w={10} h={2.8} />
        <rect x={120} y={30.5} width={18} height={11} rx={5.5} fill="none" {...hair} />
        <Bar x={125} y={34.6} w={8} h={2.8} />
      </>
    ),
  };
}

/** L5 Corner chips: a notebook of pages of three kinds. */
function pages(ids: Ids): Drawing {
  const kinds = [FileText, SheetIcon, Presentation, FileText];
  return {
    fade: (
      <>
        <Sheet x={36} y={16} w={104} h={152} r={10} />
        <FadePanel x={28} w={104} ids={ids} />
        <Bar x={96} y={20} w={18} h={4.6} />
        <Kebab x={124} y={18.9} />
        <Rule x={28} y={34} w={104} opacity={0.5} />
        {[46, 65, 84, 103].map((y, i) => (
          <g key={y}>
            <Glyph icon={kinds[i]} x={38} y={y} size={12} />
            <Bar x={56} y={y - 0.5} w={24} h={4} />
            <Bar x={56} y={y + 6.7} w={52} h={5} />
          </g>
        ))}
      </>
    ),
    float: (
      <>
        <Sheet x={13} y={12} w={58} h={21} r={8} fill={SURFACE} filter={ids.lift} />
        <Glyph icon={FileText} x={22} y={16.5} size={12} color={STROKE} />
        <Bar x={39} y={20.4} w={24} h={4.6} />
        <Sheet x={91} y={94} w={58} h={21} r={8} fill={SURFACE} filter={ids.lift} />
        <Glyph icon={Presentation} x={100} y={98.5} size={12} />
        <Bar x={117} y={102.4} w={24} h={4.6} />
      </>
    ),
  };
}

/** L8 Notifications: emails arriving, the newest on top. */
function inbox(ids: Ids): Drawing {
  return {
    fade: (
      <>
        <Sheet x={34} y={38} w={108} h={100} r={10} />
        <Sheet x={26} y={30} w={108} h={100} r={10} fill={ids.panel} />
        <Sheet x={38} y={80} w={92} h={32} r={10} fill={SURFACE} />
        <circle cx={53} cy={96} r={9.5} fill={TINTS[1]} opacity={0.5} />
        <Bar x={69} y={89} w={34} h={4.8} />
        <Bar x={69} y={98.5} w={50} h={5.4} />
      </>
    ),
    float: (
      <>
        <Sheet x={16} y={44} w={112} h={34} r={10} fill={SURFACE} filter={ids.liftL} />
        <circle cx={33} cy={61} r={10} fill={TINTS[0]} opacity={0.18} />
        <Glyph icon={Mail} x={27} y={55} size={12} color={STROKE} />
        <Bar x={50} y={53} w={40} h={5} />
        <Bar x={50} y={63} w={62} h={5.6} />
      </>
    ),
  };
}

/** L7 Fanned: a person and an agent on either side, the conversation chosen between them. */
function chat(ids: Ids): Drawing {
  const side = (x: number, tint: string, who: LucideIcon) => (
    <g>
      <Sheet x={x} y={54} w={46} h={50} r={9} fill={SURFACE} />
      <circle cx={x + 23} cy={70} r={9.5} fill={tint} opacity={0.2} />
      <Glyph icon={who} x={x + 17} y={64} size={12} />
      <Bar x={x + 11} y={86} w={24} h={4.2} />
      <Bar x={x + 8} y={93} w={30} h={4.2} />
    </g>
  );
  return {
    fade: (
      <>
        <rect x={16} y={44} width={128} height={92} rx={10} fill={ids.panel} {...hair} />
        {side(22, TINTS[0], UserRound)}
        {side(92, TINTS[1], Bot)}
        <Bar x={48} y={112} w={64} h={5} />
        <Bar x={58} y={121} w={44} h={4.4} />
      </>
    ),
    float: (
      <>
        <Sheet x={55} y={32} w={50} h={60} r={11} fill={SURFACE} filter={ids.liftL} />
        <circle cx={80} cy={52} r={12} fill={ACCENT} opacity={0.14} />
        <Glyph icon={MessageCircle} x={72.5} y={44.5} size={15} color={ACCENT} />
        <Bar x={65} y={70} w={30} h={4.8} />
        <Bar x={61} y={78.5} w={38} h={4.8} />
      </>
    ),
  };
}

/** L7 Fanned, with pictures: a library with one picked. */
function pictures(ids: Ids): Drawing {
  const side = (x: number, tint: string) => (
    <g>
      <Sheet x={x} y={54} w={46} h={50} r={9} fill={SURFACE} />
      <rect x={x + 6} y={60} width={34} height={22} rx={5} fill={tint} opacity={0.16} />
      <Glyph icon={ImageIcon} x={x + 17} y={65} size={12} />
      <Bar x={x + 11} y={88} w={24} h={4.2} />
    </g>
  );
  return {
    fade: (
      <>
        <rect x={16} y={44} width={128} height={92} rx={10} fill={ids.panel} {...hair} />
        {side(22, TINTS[0])}
        {side(92, TINTS[2])}
        <Bar x={48} y={112} w={64} h={5} />
        <Bar x={58} y={121} w={44} h={4.4} />
      </>
    ),
    float: (
      <>
        <Sheet x={55} y={32} w={50} h={60} r={11} fill={SURFACE} filter={ids.liftL} />
        <rect x={61} y={40} width={38} height={26} rx={6} fill={ACCENT} opacity={0.14} />
        <Glyph icon={ImageIcon} x={72.5} y={45.5} size={15} color={ACCENT} />
        <Bar x={65} y={71} w={30} h={4.8} />
        <Bar x={61} y={79.5} w={38} h={4.8} />
      </>
    ),
  };
}

/** L11 Timeline: posts in the order they go out, the next one marked. */
function schedule(ids: Ids, icon: LucideIcon = CalendarClock): Drawing {
  return {
    fade: (
      <>
        <Sheet x={36} y={16} w={104} h={152} r={10} />
        <FadePanel x={28} w={104} ids={ids} />
        <Upright x={44} y={56} h={70} opacity={0.7} />
        {[56, 80, 104].map((y, i) => (
          <g key={y}>
            <circle cx={44} cy={y} r={3.6} fill={i === 0 ? ACCENT : FILL} />
            <Bar x={58} y={y - 7} w={22} h={4.2} />
            <Bar x={58} y={y + 0.4} w={50} h={5.2} />
          </g>
        ))}
        <Bar x={102} y={22} w={18} h={4.6} />
        <Kebab x={124} y={20.9} />
      </>
    ),
    float: (
      <>
        <Sheet x={18} y={14} w={74} h={22} r={8} fill={SURFACE} filter={ids.lift} />
        <Glyph icon={icon} x={27} y={19} size={12} color={STROKE} />
        <Bar x={44} y={22.4} w={34} h={4.6} />
      </>
    ),
  };
}

/** L9 Constellation: other services joined to one hub. */
function connect(ids: Ids, icon: LucideIcon = Send): Drawing {
  const tile = (x: number, y: number, tint: string) => <rect x={x} y={y} width={16} height={16} rx={5} fill={tint} opacity={0.7} />;
  const link = (d: string) => <path d={d} fill="none" {...hair} strokeDasharray="2.4 3" strokeLinecap="round" />;
  return {
    fade: (
      <>
        <Sheet x={14} y={12} w={132} h={158} r={16} />
        <FadePanel x={21} w={118} ids={ids} />
        {link('M44 42C53.5 42 53.5 63 63 63')}
        {link('M44 90C53.5 90 53.5 63 63 63')}
        {link('M112 42C104.5 42 104.5 63 97 63')}
        {link('M112 90C104.5 90 104.5 63 97 63')}
        {tile(28, 34, TINTS[0])}
        {tile(28, 82, TINTS[1])}
        {tile(112, 34, TINTS[2])}
        {tile(112, 82, TINTS[3])}
        <Bar x={52} y={104} w={56} h={5} />
        <Bar x={62} y={114} w={36} h={4.4} />
      </>
    ),
    float: (
      <>
        <Sheet x={63} y={46} w={34} h={34} r={11} fill={SURFACE} filter={ids.lift} />
        <Glyph icon={icon} x={71} y={54} size={18} color={STROKE} />
      </>
    ),
  };
}

/** L10 Matrix: days against the parts of a day, nearly all of it free. */
function calendar(ids: Ids): Drawing {
  const busy = [
    [false, true, false],
    [false, false, false],
    [true, false, false],
    [false, false, false],
  ];
  return {
    fade: (
      <>
        <FadePanel x={21} w={118} ids={ids} />
        {[84, 100, 116, 132].map((x) => (
          <Upright key={x} x={x} y={48} h={76} />
        ))}
        <Glyph icon={Sunrise} x={86.5} y={50} size={11} />
        <Glyph icon={Sun} x={102.5} y={50} size={11} />
        <Glyph icon={Moon} x={118.5} y={50} size={11} />
        <Rule x={30} y={66} w={102} />
        {[69.5, 82.5, 95.5, 108.5].map((y, row) => (
          <g key={y}>
            <Glyph icon={CalendarDays} x={31} y={y} size={13} />
            <Bar x={48} y={y + 4} w={26} h={5} />
            {[92, 108, 124].map((x, col) => (
              <Dot key={x} x={x} y={y + 6.5} on={busy[row][col]} />
            ))}
          </g>
        ))}
      </>
    ),
    float: (
      <>
        <Sheet x={13} y={16} w={62} h={22} r={8} fill={SURFACE} filter={ids.lift} />
        <Glyph icon={CalendarDays} x={22} y={21} size={12} color={STROKE} />
        <Bar x={39} y={24.4} w={26} h={4.6} />
      </>
    ),
  };
}

/** L2 Cascade: the newest notice raised, older ones receding. */
function notifications(ids: Ids): Drawing {
  return {
    fade: (
      <>
        <Sheet x={33} y={16} w={110} h={152} r={10} />
        <FadePanel x={25} w={110} ids={ids} />
        <g opacity={0.7}>
          <rect x={35} y={84} width={90} height={16} rx={6.5} fill={SURFACE} {...hair} />
          <Glyph icon={Mail} x={42} y={87} size={10} />
          <Bar x={56} y={89.9} w={52} h={4.2} />
          <Glyph icon={ChevronRight} x={110} y={87.5} size={9} />
        </g>
        <g opacity={0.4}>
          <rect x={45} y={106} width={70} height={13} rx={6.5} fill={SURFACE} {...hair} />
          <Glyph icon={Phone} x={52} y={107.5} size={10} />
          <Bar x={66} y={110.4} w={32} h={4.2} />
          <Glyph icon={ChevronRight} x={100} y={108} size={9} />
        </g>
      </>
    ),
    float: (
      <>
        <circle cx={80} cy={33} r={14} fill={SURFACE} {...hair} />
        <Glyph icon={Bell} x={72.5} y={25.5} size={15} color={STROKE} />
        <Sheet x={13} y={56} w={134} h={21} r={7} fill={SURFACE} filter={ids.liftL} />
        <Glyph icon={UserRound} x={24} y={61} size={11} />
        <Bar x={41} y={64.7} w={62} h={4.6} />
        <Glyph icon={ChevronRight} x={129} y={61.5} size={10} />
      </>
    ),
  };
}

/** L4 Toolbar: a world's kinds of card above its pictures and its cards. */
function worlds(ids: Ids): Drawing {
  const kinds: LucideIcon[] = [UserRound, MapPin, Users, Gem];
  return {
    fade: (
      <>
        <FadePanel x={22} w={116} ids={ids} />
        {[41, 55.8, 70.6, 85.4].map((cx, i) => (
          <circle key={cx} cx={cx} cy={66} r={6.2} fill={TINTS[i]} opacity={0.45} />
        ))}
        <circle cx={100.2} cy={66} r={6.2} fill={FILL_SOFT} />
        <Bar x={97} y={64.6} w={6.4} h={2.8} fill={SOFT} />
        <Rule x={22} y={82} w={116} />
        {[84.5, 100.5, 116.5].map((y, i) => (
          <g key={y}>
            <Glyph icon={kinds[i]} x={32} y={y} size={11} />
            <Bar x={48} y={y + 3.3} w={54} h={4.4} />
            <Glyph icon={Check} x={119} y={y + 1} size={9} color={i === 0 ? ACCENT : FILL} />
          </g>
        ))}
      </>
    ),
    float: (
      <>
        <Sheet x={11} y={24} w={138} h={26} r={9} fill={SURFACE} filter={ids.liftL} />
        {[26, 49, 72, 95].map((x, i) => (
          <g key={x}>
            <rect x={x - 1.5} y={30} width={15} height={15} rx={4.5} fill={TINTS[i]} opacity={0.16} />
            <Glyph icon={kinds[i]} x={x + 1.5} y={33} size={9} color={TINTS[i]} />
          </g>
        ))}
        <Upright x={119} y={31} h={12} opacity={0.8} />
        <Glyph icon={Search} x={128} y={32} size={10} />
      </>
    ),
  };
}

const LAYOUTS: Record<SpotKind, (ids: Ids, icon?: LucideIcon) => Drawing> = {
  records,
  search,
  pages,
  inbox,
  chat,
  pictures,
  schedule,
  connect,
  calendar,
  notifications,
  worlds,
};

// ---- The frame ----------------------------------------------------------------------------------

export function Spot({ kind, icon, size = 'regular', className }: SpotProps) {
  // Every id is this drawing's own: two on one page would otherwise share masks and shadows.
  const id = `spot${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const ids: Ids = { panel: `url(#${id}-panel)`, lift: `url(#${id}-lift)`, liftL: `url(#${id}-liftL)` };
  const { fade, float } = LAYOUTS[kind](ids, icon);
  const shadow = { floodColor: 'var(--il-shadow-c, #1d1d2b)', floodOpacity: 'var(--il-shadow-o, 0.14)' };
  return (
    <svg
      viewBox="0 0 160 160"
      xmlns="http://www.w3.org/2000/svg"
      className={['spot', size === 'small' ? 'spot--small' : '', className ?? ''].filter(Boolean).join(' ')}
      data-spot={kind}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={`${id}-fadeG`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.7" stopColor="#fff" />
          <stop offset="0.82" stopColor="#000" />
        </linearGradient>
        <mask id={`${id}-fade`}>
          <rect width="160" height="160" fill={`url(#${id}-fadeG)`} />
        </mask>
        <linearGradient id={`${id}-panel`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--il-panel-top, #fcfcfd)' }} />
          <stop offset="1" style={{ stopColor: 'var(--il-panel, #f6f6f8)' }} />
        </linearGradient>
        <filter id={`${id}-lift`} x="-60%" y="-60%" width="220%" height="220%">
          <feDropShadow dx="0" dy="2" stdDeviation="2.6" style={shadow} />
        </filter>
        <filter id={`${id}-liftL`} x="-60%" y="-60%" width="220%" height="220%">
          <feDropShadow dx="0" dy="4" stdDeviation="5" style={shadow} />
        </filter>
      </defs>
      <g mask={`url(#${id}-fade)`}>{fade}</g>
      {float}
    </svg>
  );
}
