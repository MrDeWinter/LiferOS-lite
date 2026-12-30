import { gsap, DURATION, EASE, prefersReducedMotion } from './motion';

/**
 * Motion for Odin (the God's Eye View globe), in LiferOS's GSAP language:
 * brief, decelerating, interruptible, and a plain fade under Reduce Motion.
 *
 * The globe's own code opens and closes its panels by toggling classes
 * (`collapsed`, `visible`) and attributes (`hidden`). Rather than patch that
 * code, this watches those changes and animates the content that appears:
 * - the HUD and controls ease in once when the globe is ready;
 * - an opening panel's contents cascade in (rows, not the panel's frame, so
 *   Odin's own layout measurements are never disturbed);
 * - dock trays rise from the dock;
 * - dialog rows follow their dialog in;
 * - the place line cross-fades when it changes.
 * Closing is left instant — people close things to get them out of the way.
 */

const MAX_STAGGERED = 14;

function fadeInItems(items: Element[], from: gsap.TweenVars = { y: -4 }, stagger = 0.018) {
  if (!items.length) return;
  const reduce = prefersReducedMotion();
  gsap.fromTo(
    items.slice(0, MAX_STAGGERED),
    { autoAlpha: 0, ...(reduce ? {} : from) },
    {
      autoAlpha: 1,
      x: 0,
      y: 0,
      scale: 1,
      duration: reduce ? 0.12 : 0.26,
      stagger: reduce ? 0 : stagger,
      ease: EASE.out,
      overwrite: 'auto',
      clearProps: 'opacity,visibility,transform',
    },
  );
}

/** The part of a rail panel that appears when it opens (never its header). */
function panelContents(panel: HTMLElement): Element[] {
  if (panel.id === 'pp-toggles') {
    return Array.from(panel.children).filter((el) => !el.classList.contains('pp-header-row'));
  }
  const inner = Array.from(panel.children).find((el) => !el.classList.contains('panel-glow'));
  if (!inner) return [];
  const items: Element[] = [];
  for (const child of Array.from(inner.children)) {
    if (child.classList.contains('panel-header')) continue;
    // A long list reads better cascading row by row.
    if (child.classList.contains('data-toggle-list')) items.push(...Array.from(child.children));
    else items.push(child);
  }
  return items.filter((el) => (el as HTMLElement).offsetParent !== null || el.getClientRects().length > 0);
}

function onPanelOpened(panel: HTMLElement) {
  const dockTray = panel.closest('#command-dock') ? panel.querySelector('.dock-popover-content') : null;
  if (dockTray) {
    fadeInItems([dockTray], { y: 10, scale: 0.98, transformOrigin: '50% 100%' }, 0);
    return;
  }
  fadeInItems(panelContents(panel));
}

/** Entrance once the globe is ready: brand first, then controls, then data. */
function revealChrome(root: HTMLElement) {
  const pick = (selectors: string[]) =>
    selectors
      .flatMap((selector) => Array.from(root.querySelectorAll(selector)))
      // Only what is actually showing: an inline `visibility` on a child of a
      // hidden HUD would flash it on screen for the length of the tween.
      .filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden");
  const reduce = prefersReducedMotion();
  const groups: Array<[Element[], gsap.TweenVars]> = [
    [pick(['#title-bar', '#intel-hud .odin-hud-place']), { y: -6 }],
    [pick(['#top-center-actions']), { y: -8 }],
    [pick(['#left-panel-stack > .panel-collapsible']), { x: -10 }],
    [pick(['#right-context-rail > .panel-collapsible']), { x: 10 }],
    [pick(['#command-dock', '#intel-hud .odin-hud-readout', '#key-setup-chip']), { y: 10 }],
  ];
  const timeline = gsap.timeline({ defaults: { ease: EASE.out, duration: reduce ? 0.15 : DURATION.slow } });
  groups.forEach(([targets, from], index) => {
    if (!targets.length) return;
    timeline.fromTo(
      targets,
      { autoAlpha: 0, ...(reduce ? {} : from) },
      { autoAlpha: 1, x: 0, y: 0, stagger: reduce ? 0 : 0.04, clearProps: 'opacity,visibility,transform' },
      reduce ? 0 : index * 0.06,
    );
  });
  return timeline;
}

/**
 * Starts Odin's motion on the mounted globe. Returns a cleanup function.
 * Safe to call more than once; each call tears down with its own cleanup.
 */
export function attachOdinMotion(root: HTMLElement): () => void {
  const entrance = revealChrome(root);
  const observers: MutationObserver[] = [];

  // Panels (left rail, right rail, dock trays) open by losing `collapsed`.
  const panelObserver = new MutationObserver((records) => {
    for (const record of records) {
      const el = record.target as HTMLElement;
      if (!el.classList?.contains('panel-collapsible')) continue;
      const wasCollapsed = (record.oldValue || '').split(/\s+/).includes('collapsed');
      if (wasCollapsed && !el.classList.contains('collapsed')) onPanelOpened(el);
    }
  });
  panelObserver.observe(root, { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
  observers.push(panelObserver);

  // Dialogs: key setup shows by gaining `visible`; first launch by losing `hidden`.
  const dialogObserver = new MutationObserver((records) => {
    for (const record of records) {
      const el = record.target as HTMLElement;
      if (el.id === 'key-setup' && record.attributeName === 'class') {
        const wasVisible = (record.oldValue || '').split(/\s+/).includes('visible');
        if (!wasVisible && el.classList.contains('visible')) {
          fadeInItems(Array.from(el.querySelectorAll('.key-setup-row')), { y: 6 }, 0.03);
        }
      }
      if (el.id === 'first-run-launcher' && record.attributeName === 'hidden' && !el.hidden) {
        fadeInItems(Array.from(el.querySelectorAll('.first-run-choices > button')), { y: 8 }, 0.05);
      }
    }
  });
  for (const id of ['key-setup', 'first-run-launcher']) {
    const el = root.querySelector(`#${id}`);
    if (el) dialogObserver.observe(el, { attributes: true, attributeFilter: ['class', 'hidden'], attributeOldValue: true });
  }
  observers.push(dialogObserver);

  // The place line cross-fades when what the view shows changes.
  const summary = root.querySelector('#hud-summary');
  if (summary) {
    let last = summary.textContent;
    const summaryObserver = new MutationObserver(() => {
      if (summary.textContent === last) return;
      last = summary.textContent;
      gsap.fromTo(
        summary,
        { autoAlpha: 0.25 },
        { autoAlpha: 1, duration: prefersReducedMotion() ? 0.12 : DURATION.base, ease: EASE.out, overwrite: 'auto', clearProps: 'opacity,visibility' },
      );
    });
    summaryObserver.observe(summary, { childList: true, characterData: true, subtree: true });
    observers.push(summaryObserver);
  }

  return () => {
    for (const observer of observers) observer.disconnect();
    entrance.kill();
  };
}
