import React, { useEffect, useRef, useState } from 'react';

interface OdinRavenProps {
  size?: number | string;
  isSpeaking?: boolean;
  interactive?: boolean;
  className?: string;
  showCrest?: boolean;
  theme?: 'dark' | 'light' | 'auto';
  glowIntensity?: number;
  onClick?: () => void;
}

// 99.49% precision geometry for idle (closed beak) and speaking (wide open caw beak)
const CLOSED_BEAK_D = `
  M 512,121 L 400,190 L 302,299 L 511,164 L 786,335 L 784,461 L 744,432 L 681,359 L 684,358 L 713,366 L 709,362 L 664,328 L 603,295 L 616,294 L 640,295 L 576,267 L 554,263 L 516,259 L 510,257 L 534,238 L 504,244 L 460,255 L 430,266 L 411,277 L 395,290 L 380,307 L 368,326 L 346,374 L 346,391 L 349,399 L 350,406 L 330,437 L 318,453 L 328,447 L 329,449 L 317,469 L 309,486 L 303,502 L 299,518 L 297,537 L 299,556 L 303,572 L 309,586 L 315,564 L 318,561 L 334,553 L 357,536 L 406,489 L 408,488 L 431,489 L 433,491 L 438,511 L 438,517 L 383,604 L 399,593 L 417,583 L 399,615 L 391,640 L 386,668 L 384,699 L 405,662 L 406,676 L 405,677 L 404,712 L 416,759 L 455,829 L 460,833 L 512,863 L 602,810 L 607,806 L 614,804 L 551,872 L 819,713 L 712,748 L 709,748 L 814,687 L 824,680 L 824,605 L 855,335 L 825,408 L 823,313 Z
  M 823,448 L 824,497 L 822,509 L 814,498 L 814,494 L 819,471 L 821,454 Z
`;

const SPEAKING_BEAK_D = `
  M 512,121 L 400,190 L 302,299 L 511,164 L 786,335 L 784,461 L 744,432 L 681,359 L 684,358 L 713,366 L 709,362 L 664,328 L 603,295 L 616,294 L 640,295 L 576,267 L 554,263 L 516,259 L 510,257 L 534,238 L 504,244 L 460,255 L 430,266 L 411,277 L 407,311 L 331,319 L 287,335 L 275,343 L 255,363 L 248,382 L 249,385 L 282,369 L 353,370 L 407,377 L 439,393 L 420,405 L 373,414 L 320,434 L 321,431 L 362,412 L 425,394 L 392,380 L 355,375 L 369,383 L 380,394 L 347,408 L 315,425 L 290,442 L 271,460 L 324,460 L 371,448 L 376,448 L 385,454 L 393,473 L 367,518 L 391,499 L 393,500 L 374,531 L 359,585 L 379,560 L 380,570 L 383,604 L 399,593 L 417,583 L 399,615 L 391,640 L 386,668 L 384,699 L 405,662 L 406,676 L 405,677 L 404,712 L 416,759 L 455,829 L 460,833 L 512,863 L 602,810 L 607,806 L 614,804 L 551,872 L 819,713 L 712,748 L 709,748 L 814,687 L 824,680 L 824,605 L 855,335 L 825,408 L 823,313 Z
  M 823,448 L 824,497 L 822,509 L 814,498 L 814,494 L 819,471 L 821,454 Z
`;

export const OdinRaven: React.FC<OdinRavenProps> = ({
  size = 64,
  isSpeaking = false,
  interactive = true,
  className = '',
  showCrest = true,
  theme = 'auto',
  glowIntensity = 1,
  onClick
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  // Head tilt is kept very subtle (±2.2deg max) to maintain predatory composure
  const [headTilt, setHeadTilt] = useState({ rot: 0, tx: 0, ty: 0 });
  // Eye flare offset: follows the cursor directly
  const [eyeShift, setEyeShift] = useState({ x: 0, y: 0 });
  const [speakingLocal, setSpeakingLocal] = useState(isSpeaking);

  useEffect(() => {
    setSpeakingLocal(isSpeaking);
  }, [isSpeaking]);

  useEffect(() => {
    (window as any).setOdinSpeaking = (speaking: boolean) => {
      window.dispatchEvent(new CustomEvent('odin:speech', { detail: { speaking } }));
    };
    const handleSpeech = (e: Event) => {
      const custom = e as CustomEvent<{ speaking: boolean }>;
      if (custom.detail) {
        setSpeakingLocal(Boolean(custom.detail.speaking));
      }
    };
    window.addEventListener('odin:speech', handleSpeech);
    return () => window.removeEventListener('odin:speech', handleSpeech);
  }, []);

  useEffect(() => {
    if (!interactive) return;

    let animId = 0;
    let targetX = 0;
    let targetY = 0;
    let currX = 0;
    let currY = 0;

    const handleMouseMove = (e: MouseEvent) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy);

      // Smooth gaze influence: max 16px displacement towards cursor
      const strength = Math.min(dist / 380, 1);
      const angle = Math.atan2(dy, dx);
      targetX = Math.cos(angle) * strength * 16;
      targetY = Math.sin(angle) * strength * 14;
      start();
    };

    const handleMouseLeave = () => {
      targetX = 0;
      targetY = 0;
      start();
    };

    // Runs only while the gaze is still moving toward the cursor; moving the mouse starts it again. Before, it
    // set state on every frame for as long as LiferOS was open, so each raven re-rendered 60-120 times a second.
    const start = () => {
      if (!animId) animId = requestAnimationFrame(loop);
    };

    const loop = () => {
      const easing = 0.14;
      currX += (targetX - currX) * easing;
      currY += (targetY - currY) * easing;
      const settled = Math.abs(targetX - currX) < 0.01 && Math.abs(targetY - currY) < 0.01;
      if (settled) {
        currX = targetX;
        currY = targetY;
      }

      // Subtle, predatory head tilt (clamped to max ±2.2 degrees)
      const clampedRot = Math.max(-2.2, Math.min(2.2, currX * 0.14));
      const clampedTx = Math.max(-1.5, Math.min(1.5, currX * 0.08));
      const clampedTy = Math.max(-1.2, Math.min(1.2, currY * 0.06));

      setHeadTilt({
        rot: clampedRot,
        tx: clampedTx,
        ty: clampedTy
      });

      // Eye flare offset: follows cursor directly (+dx -> +x, +dy -> +y)
      setEyeShift({
        x: currX * 0.45,
        y: currY * 0.40
      });

      animId = settled ? 0 : requestAnimationFrame(loop);
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('mouseleave', handleMouseLeave);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseleave', handleMouseLeave);
      if (animId) cancelAnimationFrame(animId);
    };
  }, [interactive]);

  return (
    <div
      ref={containerRef}
      className={`odin-raven-container ${speakingLocal ? 'odin-speaking' : ''} ${theme === 'light' ? 'light-mode' : ''} ${className}`}
      style={{
        width: size,
        height: size,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        cursor: onClick ? 'pointer' : 'default',
        userSelect: 'none'
      }}
      onClick={onClick}
    >
      <svg
        viewBox="0 0 1024 1024"
        width="100%"
        height="100%"
        style={{ overflow: 'visible' }}
      >
        <defs>
          {/* Intense Crimson Bloom Filter */}
          <filter id="odin-react-bloom-v2" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="blur1" />
            <feGaussianBlur in="SourceGraphic" stdDeviation="15" result="blur2" />
            <feMerge>
              <feMergeNode in="blur2" />
              <feMergeNode in="blur1" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          {/* Eye Halo Ambient Radial Glow */}
          <radialGradient id="odin-react-halo-v2" cx="440" cy="385" r="140" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ff264a" stopOpacity="0.9" />
            <stop offset="25%" stopColor="#ff052b" stopOpacity="0.75" />
            <stop offset="60%" stopColor="#e60026" stopOpacity="0.25" />
            <stop offset="100%" stopColor="#ff002f" stopOpacity="0" />
          </radialGradient>

          {/* Luminous Titanium Rim Lighting for Dark Mode Contrast */}
          <linearGradient id="odin-react-rim-v2" x1="15%" y1="10%" x2="85%" y2="90%">
            <stop offset="0%" stopColor="#c2d7f5" />
            <stop offset="25%" stopColor="#7a97c2" />
            <stop offset="55%" stopColor="#d4e4fc" />
            <stop offset="80%" stopColor="#6a86ad" />
            <stop offset="100%" stopColor="#9eb6db" />
          </linearGradient>

          {/* Volumetric Dark Obsidian Body Gradient */}
          <linearGradient id="odin-react-body-v2" x1="20%" y1="15%" x2="80%" y2="85%">
            <stop offset="0%" stopColor="#1e2535" />
            <stop offset="30%" stopColor="#141924" />
            <stop offset="70%" stopColor="#0a0d14" />
            <stop offset="100%" stopColor="#171e2c" />
          </linearGradient>

          {/* Crest Hexagonal Frame Gradient */}
          <linearGradient id="odin-react-crest-v2" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#1c2434" />
            <stop offset="45%" stopColor="#101520" />
            <stop offset="75%" stopColor="#090c13" />
            <stop offset="100%" stopColor="#161c28" />
          </linearGradient>

          <style>{`
            @keyframes odinReactEyePulse {
              0%, 100% { opacity: 0.85; transform: scale(1); }
              50% { opacity: 1; transform: scale(1.15); }
            }
            @keyframes odinReactShardPulse {
              0% { transform: translate(0, 0) scale(0.9); opacity: 0.5; }
              100% { transform: translate(-14px, -4px) scale(1.18); opacity: 1; }
            }
            .odin-beak-idle {
              display: block;
            }
            .odin-beak-speaking {
              display: none;
            }
            .odin-speaking .odin-beak-idle {
              display: none !important;
            }
            .odin-speaking .odin-beak-speaking {
              display: block !important;
            }
            .odin-speaking .odin-shard-react {
              opacity: 0.95 !important;
              animation: odinReactShardPulse 0.45s ease-in-out infinite alternate !important;
            }
            /* Light mode overrides */
            .light-mode .odin-react-silhouette,
            .light-mode .odin-react-crest {
              fill: #07090e !important;
              stroke: #07090e !important;
              stroke-width: 1px !important;
              filter: none !important;
            }
            .light-mode .odin-react-facet {
              stroke: rgba(255, 255, 255, 0.28) !important;
              opacity: 0.35 !important;
            }
          `}</style>
        </defs>

        {/* 1. Left Hexagon Crest Frame with Lightning Bolt Notch (99.49% Mockup Match) */}
        {showCrest && (
          <path
            className="odin-react-crest"
            d="M 199,408 L 168,659 L 198,586 L 199,665 L 201,682 L 307,746 L 409,831 L 453,866 L 379,746 L 239,661 L 238,393 L 200,545 Z"
            fill="url(#odin-react-crest-v2)"
            stroke="url(#odin-react-rim-v2)"
            strokeWidth="2.6"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* 2a. Integrated Crest Frame & Raven Silhouette (Idle / Closed Beak) */}
        <path
          className="odin-react-silhouette odin-beak-idle"
          fillRule="evenodd"
          d={CLOSED_BEAK_D}
          fill="url(#odin-react-body-v2)"
          stroke="url(#odin-react-rim-v2)"
          strokeWidth="2.6"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* 2b. Integrated Crest Frame & Raven Silhouette (Speaking / Open Cawing Beak Matching Mockup) */}
        <path
          className="odin-react-silhouette odin-beak-speaking"
          fillRule="evenodd"
          d={SPEAKING_BEAK_D}
          fill="url(#odin-react-body-v2)"
          stroke="url(#odin-react-rim-v2)"
          strokeWidth="2.6"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* 3. Internal Feather Facets & Beak Detail Lines (High Detail in Dark Mode) */}
        <path className="odin-react-facet odin-beak-idle" d="M 411,277 Q 360,330 320,440 T 298,549 L 309,586" fill="none" stroke="#96b2d6" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
        <path className="odin-react-facet odin-beak-idle" d="M 309,586 Q 340,550 370,520 L 406,489" fill="none" stroke="#96b2d6" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
        <path className="odin-react-facet odin-beak-speaking" d="M 368,326 Q 300,340 255,363" fill="none" stroke="#96b2d6" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
        <ellipse className="odin-react-facet odin-beak-speaking" cx="320" cy="340" rx="3.5" ry="1.8" transform="rotate(-25 320 340)" fill="#b8ceee" opacity="0.8" />
        <path className="odin-react-facet odin-beak-speaking" d="M 420,405 Q 350,430 271,460" fill="none" stroke="#96b2d6" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
        <path className="odin-react-facet odin-beak-speaking" d="M 271,460 L 324,460 L 371,448" fill="none" stroke="#96b2d6" strokeWidth="1.6" strokeLinecap="round" opacity="0.7" />
        <path className="odin-react-facet odin-beak-speaking" d="M 425,394 L 320,434" fill="none" stroke="#ff4d6d" strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />
        <path className="odin-react-facet" d="M 534,238 Q 500,280 460,320" fill="none" stroke="#96b2d6" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
        <path className="odin-react-facet" d="M 640,295 Q 590,320 540,350" fill="none" stroke="#96b2d6" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
        <path className="odin-react-facet" d="M 713,366 Q 650,380 600,400" fill="none" stroke="#96b2d6" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
        <path className="odin-react-facet" d="M 438,517 L 410,560 L 383,604" fill="none" stroke="#96b2d6" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
        <path className="odin-react-facet" d="M 417,583 L 405,620 L 386,668" fill="none" stroke="#96b2d6" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
        <path className="odin-react-facet" d="M 455,829 Q 490,780 500,720" fill="none" stroke="#96b2d6" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />

        {/* 4. Articulated Head Overlay (Subtle Predatory Tilt ±2.2 deg) */}
        <g
          id="raven_head"
          style={{
            transformOrigin: '520px 390px',
            transform: `translate(${headTilt.tx}px, ${headTilt.ty}px) rotate(${headTilt.rot}deg)`,
            transition: 'transform 0.08s ease-out'
          }}
        >
          {/* 5. Glowing Crimson Eye & Vertical Razor Scar (Pulsing flare directly follows cursor) */}
          <g
            id="raven_eye"
            style={{
              transformOrigin: '440px 385px',
              transform: `translate(${eyeShift.x}px, ${eyeShift.y}px)`,
              transition: 'transform 0.06s ease-out'
            }}
          >
            {/* Ambient Radial Halo Glow */}
            <circle
              id="raven_eye_glow"
              cx="440"
              cy="385"
              r={80 * glowIntensity}
              fill="url(#odin-react-halo-v2)"
              style={{
                mixBlendMode: 'screen',
                animation: 'odinReactEyePulse 3s ease-in-out infinite'
              }}
            />

            {/* Vertical Razor Lightning Scar (99.49% Mockup Match) */}
            <path
              id="raven_eye_scar"
              d="M 413,312 L 415,329 L 415,346 L 410,365 L 406,374 L 405,382 L 403,385 L 403,393 L 404,398 L 408,404 L 408,407 L 413,407 L 414,406 L 417,409 L 420,410 L 440,412 L 444,415 L 448,416 L 454,421 L 457,422 L 457,425 L 459,423 L 459,426 L 461,428 L 460,430 L 463,432 L 463,434 L 467,443 L 470,447 L 477,464 L 473,449 L 472,440 L 470,437 L 470,430 L 468,427 L 469,421 L 467,420 L 467,414 L 465,412 L 463,407 L 464,402 L 463,388 L 466,377 L 466,361 L 465,357 L 461,351 L 465,346 L 457,347 L 453,346 L 452,344 L 438,343 L 432,341 L 424,340 L 421,336 L 422,335 L 417,325 Z"
              fill="#ff2247"
              filter="url(#odin-react-bloom-v2)"
            />

            {/* Pupil Glint Hotspot Core */}
            <polygon
              id="raven_eye_pupil"
              points="438,375 448,385 438,395 428,385"
              fill="#ffffff"
              opacity="0.95"
              filter="url(#odin-react-bloom-v2)"
            />
          </g>

          {/* 6. Speech Acoustic Wave Shards (Radiate from beak on speech) */}
          <g id="raven_speech_shards">
            <path className="odin-shard-react" d="M 277,413 L 221,431 L 204,453 Z" fill="#ff2040" opacity="0" filter="url(#odin-react-bloom-v2)" />
            <path className="odin-shard-react" d="M 216,396 L 224,407 L 242,405 Z" fill="#ff2040" opacity="0" filter="url(#odin-react-bloom-v2)" style={{ animationDelay: '0.12s' }} />
            <path className="odin-shard-react" d="M 247,380 L 235,392 L 253,388 Z" fill="#ff2040" opacity="0" filter="url(#odin-react-bloom-v2)" style={{ animationDelay: '0.24s' }} />
          </g>
        </g>
      </svg>
    </div>
  );
};
