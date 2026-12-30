import React, { useCallback, useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '../../lib/motion';
import { enemyPicture, type EnemyId, type EnemyPose } from '../../lib/games/enemies';

/** How long an enemy keeps moving after it appears, a moment lands or the pointer comes over it; then it stands still. */
const AWAKE_MS = 30_000;

/** Each moving pose's bytes, fetched once: every play gets its own address from them, so it starts at its first frame. */
const poseBlobs = new Map<string, Promise<Blob | null>>();
function poseBlob(url: string): Promise<Blob | null> {
  let blob = poseBlobs.get(url);
  if (!blob) {
    blob = fetch(url)
      .then((r) => (r.ok ? r.blob() : null))
      .catch(() => null);
    poseBlobs.set(url, blob);
  }
  return blob;
}

/**
 * An enemy, whole and moving: its animations (enemies.ts' `enemyPicture`). Its still picture is always there
 * underneath, so nothing ever shows blank while a moving one loads. Over it, idle loops for half a minute after the
 * enemy appears, a moment lands (`play` changes) or the pointer comes over it, then it stands still again, because an
 * idle LiferOS leaves the computer idle. With `poses`, a hit or a strike plays from its first frame each time a moment
 * lands in it (a browser runs one animation per address, so each play is the pose's bytes at an address of its own)
 * and fades back to idle. With Reduce Motion everything is still: the pose shows as its strongest frame. `moving` off
 * (a beaten enemy) keeps it still. Goes inside a `.games-portrait`.
 */
export const EnemyArt: React.FC<{ enemy: EnemyId; pose?: EnemyPose; poses?: boolean; moving?: boolean; play?: number | string }> = ({ enemy, pose = 'idle', poses = false, moving = true, play }) => {
  const reduced = prefersReducedMotion();
  const [awake, setAwake] = useState(true);
  const sleep = useRef<number>();
  const wake = useCallback(() => {
    setAwake(true);
    window.clearTimeout(sleep.current);
    sleep.current = window.setTimeout(() => setAwake(false), AWAKE_MS);
  }, []);
  useEffect(() => {
    wake();
    return () => window.clearTimeout(sleep.current);
  }, [wake, enemy, play]);

  // The pose on show: its address (a fresh one per play, or the still), and whether it's on.
  const [shown, setShown] = useState<{ src: string; pose: EnemyPose; on: boolean } | null>(null);
  const address = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (address.current) URL.revokeObjectURL(address.current);
    },
    [],
  );
  useEffect(() => {
    if (!poses || reduced) return;
    void poseBlob(enemyPicture(enemy, 'hit', true));
    void poseBlob(enemyPicture(enemy, 'strike', true));
  }, [enemy, poses, reduced]);
  useEffect(() => {
    if (!poses) return;
    if (pose === 'idle') {
      setShown((s) => (s && s.on ? { ...s, on: false } : s));
      return;
    }
    const still = () => setShown({ src: enemyPicture(enemy, pose), pose, on: true });
    if (reduced || !moving) return still();
    let gone = false;
    void poseBlob(enemyPicture(enemy, pose, true)).then((blob) => {
      if (gone) return;
      if (!blob) return still();
      const before = address.current;
      address.current = URL.createObjectURL(blob);
      setShown({ src: address.current, pose, on: true });
      if (before) window.setTimeout(() => URL.revokeObjectURL(before), 2000);
    });
    return () => {
      gone = true;
    };
  }, [enemy, pose, play, poses, reduced, moving]);

  const loops = moving && !reduced && awake;
  return (
    <>
      <img src={enemyPicture(enemy)} alt="" onPointerEnter={moving ? wake : undefined} />
      {loops && <img className="games-idle" src={enemyPicture(enemy, 'idle', true)} alt="" decoding="async" onPointerEnter={wake} />}
      {shown && <img className="games-pose" src={shown.src} alt="" data-pose={shown.pose} data-on={shown.on ? '' : undefined} onPointerEnter={moving ? wake : undefined} />}
    </>
  );
};
