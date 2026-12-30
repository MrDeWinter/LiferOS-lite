import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { gsap } from 'gsap';
import { Flip } from 'gsap/Flip';
import { useGSAP } from '@gsap/react';
import { getSettings } from './settings';

/**
 * LiferOS motion, built on GSAP and Apple's HIG motion guidance:
 * - purposeful: motion explains a change (where a card went, what opened),
 *   it is never decoration on things people do constantly;
 * - brief and precise: 0.18–0.45s, decelerating curves, nothing bounces;
 * - never blocking: every tween can be interrupted by the next action;
 * - optional: with the system's Reduce Motion setting, movement becomes a
 *   short cross-fade (and CSS transitions are cut in index.css).
 */
gsap.registerPlugin(useGSAP, Flip);

export { gsap, Flip, useGSAP };

export const DURATION = { fast: 0.18, base: 0.3, slow: 0.45 } as const;
export const EASE = {
  /** Default for things arriving or settling. */
  out: 'power3.out',
  /** Things moving from one place to another on screen. */
  move: 'power2.inOut',
  /** Popovers and sheets: a quick start, a long soft landing. */
  emphasized: 'expo.out',
  /** Things leaving. */
  exit: 'power2.in',
} as const;

gsap.defaults({ duration: DURATION.base, ease: EASE.out });

/** The computer's "reduce motion" setting, or LiferOS's own (Settings → Appearance). */
export function prefersReducedMotion(): boolean {
  if (getSettings().reduceMotion) return true;
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

/**
 * Entrance for a freshly shown view: its sections fade and rise into place
 * one after another. Returns the tween so callers can chain or kill it.
 */
export function revealElements(targets: gsap.TweenTarget, opts: { y?: number; stagger?: number; duration?: number } = {}) {
  const reduce = prefersReducedMotion();
  return gsap.fromTo(
    targets,
    { autoAlpha: 0, y: reduce ? 0 : opts.y ?? 10 },
    {
      autoAlpha: 1,
      y: 0,
      duration: reduce ? 0.15 : opts.duration ?? 0.42,
      stagger: reduce ? 0 : opts.stagger ?? 0.035,
      ease: EASE.out,
      clearProps: 'opacity,visibility,transform',
      overwrite: 'auto',
    },
  );
}

/**
 * Keeps an overlay (menu, popover, palette) mounted while it animates out.
 * `mounted` drives rendering; attach `ref` to the surface that should scale.
 */
export function useAnimatedPresence<T extends HTMLElement = HTMLDivElement>(
  open: boolean,
  opts: { from?: gsap.TweenVars; origin?: string } = {},
): { mounted: boolean; ref: RefObject<T> } {
  const [mounted, setMounted] = useState(open);
  const ref = useRef<T>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !mounted) return;
    const reduce = prefersReducedMotion();
    const { from = {}, origin = 'top center' } = optsRef.current;
    if (open) {
      gsap.fromTo(
        el,
        { autoAlpha: 0, scale: reduce ? 1 : 0.96, y: reduce ? 0 : -4, transformOrigin: origin, ...from },
        { autoAlpha: 1, scale: 1, y: 0, duration: reduce ? 0.12 : 0.24, ease: EASE.emphasized, overwrite: true },
      );
    } else {
      gsap.to(el, {
        autoAlpha: 0,
        scale: reduce ? 1 : 0.97,
        duration: reduce ? 0.1 : 0.14,
        ease: EASE.exit,
        overwrite: true,
        onComplete: () => setMounted(false),
      });
    }
  }, [open, mounted]);

  return { mounted, ref };
}

/** A number that glides to its new value (stat tiles, XP). */
export function useCountUp(value: number, duration = 0.6): number {
  const [display, setDisplay] = useState(value);
  const state = useRef({ v: value });
  useEffect(() => {
    if (prefersReducedMotion()) {
      state.current.v = value;
      setDisplay(value);
      return;
    }
    const tween = gsap.to(state.current, {
      v: value,
      duration,
      ease: EASE.out,
      onUpdate: () => setDisplay(Math.round(state.current.v)),
    });
    return () => {
      tween.kill();
    };
  }, [value, duration]);
  return display;
}

/**
 * FLIP for lists that re-order or move items between containers (Kanban
 * cards): call `capture()` right before the state change; the next render
 * animates every tracked element ([data-flip-id]) from where it was.
 */
export function useFlipOnChange(scope: RefObject<HTMLElement>, deps: unknown[]) {
  const pending = useRef<Flip.FlipState | null>(null);

  const capture = useCallback(() => {
    if (!scope.current || prefersReducedMotion()) return;
    pending.current = Flip.getState(scope.current.querySelectorAll('[data-flip-id]'));
  }, [scope]);

  useLayoutEffect(() => {
    const state = pending.current;
    if (!state || !scope.current) return;
    pending.current = null;
    Flip.from(state, {
      targets: scope.current.querySelectorAll('[data-flip-id]'),
      duration: 0.42,
      ease: EASE.move,
      absolute: false,
      nested: true,
      prune: true,
      onEnter: (els) => gsap.fromTo(els, { autoAlpha: 0, scale: 0.96 }, { autoAlpha: 1, scale: 1, duration: 0.3 }),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return capture;
}
