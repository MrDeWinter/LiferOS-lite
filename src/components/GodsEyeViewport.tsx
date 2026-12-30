import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import gevShellHtml from 'virtual:gev-shell-html';
import { createLiferOSGevApplication, releaseCameraVerbs } from '../lib/godsEyeEngine.js';
import { attachOdinMotion } from '../lib/odinMotion';
import { usePeople } from '../lib/people';
import { odinVoiceOf } from '../lib/odin/voice';
import { agentVoiceSession } from '../lib/odin/agentVoice';
import { attachScenePlayback, marketsInPersonsCurrency } from '../lib/odin/globeActions';
import { closeStory } from '../lib/odin/storyCard';
import '../../core/gods-eye-view/style.css';
// Odin skin (HIG + Odin brand), loaded after the fork's own styles.
import './odin/odinTheme.css';

type AppStatus = 'created' | 'starting' | 'ready' | 'failed' | 'destroying' | 'destroyed' | null;

/**
 * Mounts the real God's Eye View application natively — its actual DOM shell
 * (via the gev-shell-html virtual module, expanded from its own upstream
 * templates), its actual Cesium scene/data/controls/tools factories (via
 * godsEyeEngine.js) — inside LiferOS's own React tree and Vite bundle. No
 * iframe, no separate process: this *is* the app, running in-process, so
 * new functionality can be layered directly onto its real data layers and
 * DOM rather than reaching across an iframe boundary.
 */
export const GodsEyeViewport: React.FC = () => {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<AppStatus>(null);
  const [error, setError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // Whose voice choice Odin starts with (Settings → Odin), read when it opens.
  const { me } = usePeople();
  const personRef = useRef(me.id);
  personRef.current = me.id;

  useEffect(() => {
    let cancelled = false;
    let application: ReturnType<typeof createLiferOSGevApplication> | null = null;
    let rafId = 0;
    let watchdogId = 0;
    let resizeObserver: ResizeObserver | null = null;
    let detachMotion: (() => void) | null = null;
    let detachScenes: (() => void) | null = null;
    let debugViewer: unknown = null;
    let shownViewer: unknown = null;

    // Cesium's Viewer constructor sizes its canvas from #cesiumContainer's
    // current layout box the instant it's created. On first mount that box
    // can briefly report zero size — CSS (Tailwind's dev-mode injection in
    // particular) doesn't always finish attaching in the same tick React
    // commits this DOM — which crashes Cesium's first frame with "Expected
    // width to be greater than 0". Waiting for a real, non-zero box first
    // (rather than a fixed delay) makes this robust regardless of how long
    // that race actually takes on a given machine.
    const waitForLayout = () => {
      if (cancelled) return;
      const el = document.getElementById('cesiumContainer');
      const rect = el?.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        boot();
        return;
      }
      rafId = requestAnimationFrame(waitForLayout);
    };

    const boot = async () => {
      if (cancelled) return;
      // Odin's voice: OpenAI's realtime voice, or an agent in The Business (Settings → Odin).
      const voice = odinVoiceOf(personRef.current);
      application = createLiferOSGevApplication({
        allowQaRegistration: import.meta.env.DEV,
        ...(voice.mode === 'agent' && voice.agent ? { voice: { createSession: agentVoiceSession(voice) } } : {}),
      });
      application.subscribe((state: { status: string }) => {
        if (!cancelled) setStatus(state.status as AppStatus);
      });
      try {
        const components = await application.start();
        if (cancelled) return;
        // Odin motion (GSAP): the HUD eases in, panels cascade open.
        if (shellRef.current) detachMotion = attachOdinMotion(shellRef.current);
        // Market prices in the person's currency (until they pick another), and scenes that show each shot's
        // marks and story as they play, read out by Odin's voice when it's on (globeActions.ts).
        marketsInPersonsCurrency();
        detachScenes = attachScenePlayback((text) => (window as unknown as { __odinNarrate?: (t: string) => void }).__odinNarrate?.(text));
        const viewer = components?.scene?.viewer;
        shownViewer = viewer ?? null;
        // The one-time check above only covers the moment Cesium's Viewer is
        // constructed — a later reflow (e.g. the mission-control modal
        // closing, adding a batch of new layer entities, or any other
        // layout shift) can still hand Cesium's own render loop a
        // momentarily zero-size frame. When that happens Cesium's own
        // internal fail-safe catches the render error and permanently sets
        // useDefaultRenderLoop = false — it does NOT retry on its own, so
        // without recovery the globe just stays frozen from then on.
        // A ResizeObserver alone isn't enough to recover from that: it only
        // fires when the size *changes*, but after the crash the size isn't
        // changing again (it was already valid) — the observer would never
        // fire to flip the loop back on. A periodic watchdog checks
        // regardless of whether a resize event happens, so it recovers the
        // instant the container is confirmed valid again either way.
        if (viewer && !viewer.isDestroyed?.()) {
          const checkAndRecover = () => {
            if (viewer.isDestroyed?.()) return;
            const { clientWidth, clientHeight } = viewer.container;
            const validSize = clientWidth > 0 && clientHeight > 0;
            if (validSize && !viewer.useDefaultRenderLoop) {
              viewer.useDefaultRenderLoop = true;
              viewer.resize();
            } else if (!validSize && viewer.useDefaultRenderLoop) {
              viewer.useDefaultRenderLoop = false;
            }
          };
          resizeObserver = new ResizeObserver(checkAndRecover);
          resizeObserver.observe(viewer.container);
          watchdogId = window.setInterval(checkAndRecover, 750);
          if (import.meta.env.DEV) {
            (window as unknown as { __gevViewerDebug?: unknown }).__gevViewerDebug = viewer;
            debugViewer = viewer;
          }
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    };

    waitForLayout();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      window.clearInterval(watchdogId);
      resizeObserver?.disconnect();
      detachMotion?.();
      detachScenes?.();
      closeStory();
      // Once the globe is destroyed, the camera module lets go of it too (it kept the closed scene in memory).
      const closed = shownViewer;
      application
        ?.destroy()
        .catch(() => {})
        .finally(() => releaseCameraVerbs(closed));
      // The debugging handle goes with the globe: it kept the whole closed Cesium scene in memory.
      const debug = window as unknown as { __gevViewerDebug?: unknown };
      if (debugViewer && debug.__gevViewerDebug === debugViewer) delete debug.__gevViewerDebug;
    };
  }, []);

  useEffect(() => {
    const handler = () => setIsFullscreen(document.fullscreenElement === wrapperRef.current);
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      wrapperRef.current?.requestFullscreen().catch(() => {});
    }
  }, []);

  return (
    <div
      ref={wrapperRef}
      className="gev-native-wrapper"
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        // Establishes a containing block for the app's position:fixed HUD
        // overlays so they're confined to this panel instead of escaping to
        // the true page viewport — real Fullscreen mode does this natively
        // on its own, so this only matters for the inline (non-fullscreen) case.
        contain: 'layout paint',
        // Makes this panel the size reference for God's Eye View's own CSS:
        // its viewport units (vh/vw) are rewritten to container units at build
        // time (vite-plugins/gevContainerUnits.mjs), so "100vh" means "the
        // height of this panel" rather than the whole browser window.
        containerType: 'size',
        overflow: 'hidden',
        background: '#000',
        borderRadius: isFullscreen ? 0 : 'inherit',
      }}
    >
      <button
        onClick={toggleFullscreen}
        title={isFullscreen ? 'Exit full screen' : 'Full screen'}
        aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
        className="odin-fullscreen-btn"
      >
        {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
      </button>

      {(status === 'created' || status === 'starting') && (
        <div className="odin-viewport-state" role="status">
          Loading the globe…
        </div>
      )}

      {error && (
        <div className="odin-viewport-state odin-viewport-error" role="alert">
          <strong>Odin couldn’t start.</strong>
          <span>{error}</span>
        </div>
      )}

      <div ref={shellRef} style={{ width: '100%', height: '100%' }} dangerouslySetInnerHTML={{ __html: gevShellHtml }} />
    </div>
  );
};
