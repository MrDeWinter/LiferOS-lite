import React, { type ReactNode } from 'react';
import './BranchedMenu.css';

/**
 * One branch of the sidebar's tree: the same markup, classes and geometry as
 * BranchedMenu and the Notebooks tree (curved branch lines, the accent line
 * drawn to the active row), so menus added next to them look identical.
 * Place it inside a `.branched-menu__section[data-open]` within a `nav.branched-menu`.
 */
const ROW_HEIGHT = 36;
const PAD = 6;
const TRUNK = 14;
const RADIUS = 10;
const INDENT = 40;

const rowY = (k: number) => PAD + k * ROW_HEIGHT + ROW_HEIGHT / 2;
const r = Math.min(RADIUS, ROW_HEIGHT / 2 - 2);
const endX = INDENT - 8;
const branchPath = (k: number) => `M ${TRUNK} ${rowY(k) - r} A ${r} ${r} 0 0 0 ${TRUNK + r} ${rowY(k)} H ${endX}`;
const reachPath = (k: number) => `M ${TRUNK} 0 V ${rowY(k) - r} A ${r} ${r} 0 0 0 ${TRUNK + r} ${rowY(k)} H ${endX}`;
const pathLength = (k: number) => rowY(k) - r + (Math.PI * r) / 2 + (endX - TRUNK - r);

export interface SidebarTreeItem {
  id: string;
  label: string;
  icon?: ReactNode;
  /** Shown after the label, muted (e.g. a lock for private spaces). */
  trailing?: ReactNode;
}

interface SidebarTreeProps {
  items: SidebarTreeItem[];
  activeId: string | null;
  onSelect: (id: string) => void;
  /** Keyboard focus follows the fold: rows in a closed section aren't tabbable. */
  open?: boolean;
}

export const SidebarTree: React.FC<SidebarTreeProps> = ({ items, activeId, onSelect, open = true }) => {
  const bodyH = PAD * 2 + items.length * ROW_HEIGHT;
  return (
    <div className="branched-menu__body">
      <div className="branched-menu__fold">
        <div className="branched-menu__tree" style={{ height: bodyH }}>
          <svg className="branched-menu__lines" width={INDENT} height={bodyH} aria-hidden="true">
            <path className="branched-menu__base" d={`M ${TRUNK} 0 V ${rowY(items.length - 1) - r}`} />
            {items.map((item, k) => (
              <path key={item.id} className="branched-menu__base" d={branchPath(k)} />
            ))}
            {items.map((item, k) => (
              <path
                key={item.id}
                className="branched-menu__reach"
                d={reachPath(k)}
                style={{ strokeDasharray: pathLength(k), strokeDashoffset: item.id === activeId ? 0 : pathLength(k) }}
              />
            ))}
          </svg>
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className="branched-menu__item"
              aria-current={item.id === activeId ? 'page' : undefined}
              data-active={item.id === activeId ? '' : undefined}
              tabIndex={open ? 0 : -1}
              onClick={() => onSelect(item.id)}
            >
              {item.icon ? (
                <span className="branched-menu__icon" aria-hidden="true">
                  {item.icon}
                </span>
              ) : null}
              <span className="branched-menu__label" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {item.label}
              </span>
              {item.trailing ? <span className="sidebar-tree__trailing">{item.trailing}</span> : null}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
