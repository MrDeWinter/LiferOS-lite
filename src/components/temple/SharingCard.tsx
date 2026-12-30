import React, { useMemo, useState } from 'react';
import { MapPin, Trash2, Users } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { useTemple } from '../../lib/temple/store';
import { useWorkouts } from '../../lib/training/workoutStore';
import { previewPoints } from '../../lib/training/activity';
import { ZONE_RADII, DEFAULT_ZONE_RADIUS } from '../../lib/training/sharing';
import { addZone, changeZone, crossingLines, removeZone, setSharing, suggestedHome, useSharing, zonesOf } from '../../lib/training/sharingStore';
import { confirmAction } from '../../lib/confirm';

/**
 * Sharing runs, walks, hikes and rides with the others in this LiferOS: crossed paths
 * and the shared heatmap, each switched on by the person (online only), the privacy zones that keep the area round home
 * (and any other place) out of anything shared, and the paths crossed lately. Off by default; switching off takes back
 * what was shared.
 */
export const SharingCard: React.FC<{ onOpen: (id: string) => void }> = ({ onOpen }) => {
  const { me, people } = usePeople();
  const online = useSharing((s) => s.online);
  const missing = useSharing((s) => s.missing);
  const shares = useSharing((s) => s.shares);
  const busy = useSharing((s) => s.busy);
  const problem = useSharing((s) => s.problem);
  useSharing((s) => s.crossings);
  const items = useTemple((s) => s.items);
  const workouts = useWorkouts((s) => s.workouts);
  const zones = useMemo(() => zonesOf(me.id), [me.id, items]); // eslint-disable-line react-hooks/exhaustive-deps
  const home = useMemo(() => suggestedHome(me.id), [me.id, workouts, items]); // eslint-disable-line react-hooks/exhaustive-deps
  const [error, setError] = useState<string | null>(null);
  const [startOf, setStartOf] = useState('');
  const own = shares[me.id] ?? { crossed: false, heatmap: false };
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name.split(' ')[0] || 'Someone';
  const others = Object.entries(shares).filter(([id, s]) => id !== me.id && (s.crossed || s.heatmap));
  const crossings = crossingLines(me.id, nameOf).slice(0, 8);
  const routed = workouts.filter((w) => w.activity?.track && !w.activity.indoor && previewPoints(w.activity).length).slice(0, 30);

  const flip = async (change: { crossed?: boolean; heatmap?: boolean }) => {
    setError(null);
    const turningOn = change.crossed || change.heatmap;
    if (turningOn && !zones.length && home) {
      const ok = await confirmAction({ title: 'Hide the area round your home first?', description: 'Most of your activities start and end in one place. A privacy zone keeps that area (400 m round it) out of anything shared.', confirmLabel: 'Hide it' });
      if (ok) addZone(me.id, 'Home', home.lat, home.lng, DEFAULT_ZONE_RADIUS);
    }
    try {
      await setSharing(me.id, change);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That couldn’t be changed just now.');
    }
  };

  if (!online && !missing) {
    return (
      <div className="temple-glass activities-sharing">
        <h4 className="temple-panel__title">
          <Users size={14} aria-hidden="true" /> Sharing with others
        </h4>
        <p className="temple-empty">Crossed paths and a shared heatmap work when LiferOS is online with the others (Settings → Online setup). Your activities stay yours either way.</p>
      </div>
    );
  }

  return (
    <div className="temple-glass activities-sharing">
      <h4 className="temple-panel__title">
        <Users size={14} aria-hidden="true" /> Sharing with others
      </h4>
      {missing && <p className="training-note training-note--problem">Sharing needs its setup run online first (Settings → Online setup, then Copy the setup).</p>}
      <label className="activities-sharing__switch">
        <input type="checkbox" checked={own.crossed} disabled={busy || !online} onChange={(e) => void flip({ crossed: e.target.checked })} />
        <span>
          <strong>Crossed paths</strong>
          <span>When you and someone else who shares pass the same place within a minute, you’re both told. LiferOS compares only a 100 m square and the minute, never your route, and nothing inside your privacy zones.</span>
        </span>
      </label>
      <label className="activities-sharing__switch">
        <input type="checkbox" checked={own.heatmap} disabled={busy || !online} onChange={(e) => void flip({ heatmap: e.target.checked })} />
        <span>
          <strong>Shared heatmap</strong>
          <span>Your routes, outside your privacy zones, join the heatmap of the others who share it, and you see theirs. Switching it off takes yours back.</span>
        </span>
      </label>
      <p className="activities-sharing__who">{others.length ? `Sharing now: ${others.map(([id, s]) => `${nameOf(id)} (${[s.crossed ? 'crossed paths' : '', s.heatmap ? 'heatmap' : ''].filter(Boolean).join(', ')})`).join(' · ')}` : 'Nobody else shares yet: it works between people who each switch it on.'}</p>

      <h5>Privacy zones</h5>
      <p className="activities-sharing__note">Nothing inside these is shared. Each circle’s middle is moved a little from the place itself, so where routes stop doesn’t point at your door.</p>
      <ul className="activities-sharing__zones">
        {zones.map((z) => (
          <li key={z.id}>
            <MapPin size={13} aria-hidden="true" />
            <input className="crm-input" defaultValue={z.name} aria-label="The zone’s name" onBlur={(e) => e.target.value !== z.name && changeZone(me.id, z.id, { name: e.target.value })} />
            <select className="crm-input crm-select" value={z.radiusM} onChange={(e) => changeZone(me.id, z.id, { radiusM: Number(e.target.value) })} aria-label={`How far round ${z.name}`}>
              {ZONE_RADII.map((r) => (
                <option key={r} value={r}>
                  {r >= 1000 ? `${r / 1000} km` : `${r} m`} round it
                </option>
              ))}
            </select>
            <button type="button" className="icon-btn" onClick={() => removeZone(me.id, z.id)} aria-label={`Remove ${z.name}`} title="Remove">
              <Trash2 size={13} />
            </button>
          </li>
        ))}
      </ul>
      <div className="activities-sharing__add">
        {home && (
          <button type="button" className="temple-btn temple-btn--outline temple-small-btn" onClick={() => addZone(me.id, zones.length ? `Place ${zones.length + 1}` : 'Home', home.lat, home.lng, DEFAULT_ZONE_RADIUS)}>
            <MapPin size={12} /> Hide where most of your activities start ({home.count})
          </button>
        )}
        {routed.length > 0 && (
          <span className="activities-sharing__from">
            <select className="crm-input crm-select" value={startOf} onChange={(e) => setStartOf(e.target.value)} aria-label="An activity whose start to hide">
              <option value="">Hide where an activity started…</option>
              {routed.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title} · {w.day}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="temple-btn temple-btn--outline temple-small-btn"
              disabled={!startOf}
              onClick={() => {
                const w = routed.find((x) => x.id === startOf);
                const p = w?.activity ? previewPoints(w.activity)[0] : undefined;
                if (p) addZone(me.id, `Place ${zones.length + 1}`, p[0], p[1], DEFAULT_ZONE_RADIUS);
                setStartOf('');
              }}
            >
              Hide it
            </button>
          </span>
        )}
      </div>

      {crossings.length > 0 && (
        <>
          <h5>Crossed paths lately</h5>
          <ul className="activities-sharing__crossings">
            {crossings.map((c) => (
              <li key={c.id}>
                <button type="button" className="activity-records__link" onClick={() => onOpen(c.activityId)}>
                  {c.line}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {(error || problem) && (
        <p className="training-note training-note--problem" role="status">
          {error ?? problem}
        </p>
      )}
    </div>
  );
};
