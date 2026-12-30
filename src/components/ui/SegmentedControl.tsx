import React, { useLayoutEffect, useRef } from 'react';
import { gsap, EASE, prefersReducedMotion } from '../../lib/motion';

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  /** Tooltip; also the accessible name when the label is icon-only. */
  title?: string;
  /** Small trailing count or dot. */
  badge?: React.ReactNode;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: 'regular' | 'small';
  shape?: 'rounded' | 'capsule';
  className?: string;
  style?: React.CSSProperties;
}

/**
 * HIG segmented control: mutually exclusive views or modes. The selection
 * thumb slides (GSAP) to the chosen segment, so the change reads as one
 * control changing state rather than two buttons swapping styles.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'regular',
  shape = 'rounded',
  className = '',
  style,
}: SegmentedControlProps<T>) {
  const rootRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const thumb = thumbRef.current;
    if (!root || !thumb) return;

    const place = (animate: boolean) => {
      const active = root.querySelector<HTMLElement>(`[data-value="${CSS.escape(value)}"]`);
      if (!active) {
        gsap.set(thumb, { autoAlpha: 0 });
        return;
      }
      const vars = { x: active.offsetLeft, width: active.offsetWidth, autoAlpha: 1 };
      if (!animate || !placed.current || prefersReducedMotion()) gsap.set(thumb, vars);
      else gsap.to(thumb, { ...vars, duration: 0.32, ease: EASE.out, overwrite: true });
      placed.current = true;
    };

    place(true);
    const ro = new ResizeObserver(() => place(false));
    ro.observe(root);
    return () => ro.disconnect();
  }, [value, options.length]);

  return (
    <div
      ref={rootRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`segmented ${className}`}
      data-size={size}
      data-shape={shape}
      style={style}
    >
      <span ref={thumbRef} className="segmented__thumb" aria-hidden="true" />
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="tab"
          data-value={opt.value}
          aria-selected={opt.value === value}
          aria-label={typeof opt.label === 'string' ? undefined : opt.title}
          title={opt.title}
          className="segmented__item"
          onClick={() => onChange(opt.value)}
        >
          {opt.icon}
          {opt.label}
          {opt.badge}
        </button>
      ))}
    </div>
  );
}
