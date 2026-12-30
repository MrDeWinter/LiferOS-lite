import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Bike, CloudSun, Download, Dumbbell, Flower2, Footprints, Gauge, HeartPulse, Map as MapIcon, Mountain, MountainSnow, Table2, Trash2, Trophy, LineChart, Waves, Zap } from 'lucide-react';
import { useTemple } from '../../lib/temple/store';
import { syncHealthXp } from '../../lib/temple/healthStore';
import { dateLocale } from '../../lib/region';
import { confirmAction } from '../../lib/confirm';
import { deleteWorkout, useWorkouts } from '../../lib/training/workoutStore';
import { syncTrainingXp, xpOfWorkout } from '../../lib/training/sync';
import { loadTrack, tracksOnlineMissing } from '../../lib/training/trackStore';
import { activityView, athleteFor } from '../../lib/training/activityView';
import { FELT_WORDS, MILE, distanceWords, durationWords, paceWords, rateWords, speedWords, type TempleGear } from '../../lib/training/activity';
import { isDistanceSport, type Sport, type Track } from '../../lib/training/track';
import { setsWords, shownWeight } from '../../lib/training/plan';
import { useTraining } from '../../lib/training/actions';
import { workSets, workoutVolumeKg } from '../../lib/training/workout';
import type { Workout } from '../../lib/training/workout';
import { surfaceLines, weatherLine } from '../../lib/training/extras';
import { LookupProblem, lookUpGround, lookUpSurface, lookUpWeather } from '../../lib/training/activityExtras';
import { trackAsGpx } from '../../lib/training/activityFiles';
import { downloadBlob } from '../../lib/csv';
import { isWebEdition } from '../../lib/edition';
import { ActivityCharts, SamplesTable, metricsFor } from './ActivityCharts';

const ActivityMap = React.lazy(() => import('./ActivityMap'));

const SPORT_ICONS: Partial<Record<Sport, typeof Footprints>> = { ride: Bike, hike: Mountain, strength: Dumbbell, intervals: Zap, yoga: Flower2, swim: Waves, sport: Trophy, cardio: Gauge, other: HeartPulse };
export const sportIcon = (sport: string) => SPORT_ICONS[sport as Sport] ?? Footprints;

const SENSOR_WORDS: Record<string, string> = {
  gps: 'GPS',
  barometer: 'the phone’s barometer',
  steps: 'the phone’s step sensor',
  strap: 'a heart-rate strap',
  footpod: 'a footpod',
  bike: 'a bike sensor',
  meter: 'a power meter',
  watch: 'a watch',
  file: 'a file',
  ground: 'a map of the ground (Open-Meteo)',
  health: 'Health Connect',
};

/**
 * A run, walk, hike or ride as LiferOS works it out from its track: the route on the map, the
 * numbers, the graphs over the distance with one place picked on all of them and the map, the splits, laps,
 * heart-rate zones and best times, and what recorded it. Without its track (still being read, or offline) its numbers
 * stand on their own.
 */
export const ActivityPage: React.FC<{ workout: Workout; onBack: () => void }> = ({ workout, onBack }) => {
  const personId = useTemple((s) => s.personId) ?? '';
  const items = useTemple((s) => s.items);
  const gear = useMemo(() => items.filter((i): i is TempleGear => i.kind === 'gear'), [items]);
  const workouts = useWorkouts((s) => s.workouts);
  useTemple((s) => s.days);
  const [track, setTrack] = useState<Track | null | 'loading' | 'failed'>(workout.activity?.track ? 'loading' : null);
  const [picked, setPicked] = useState<number | null>(null);
  const [table, setTable] = useState(false);

  useEffect(() => {
    if (!workout.activity?.track) return;
    let gone = false;
    setTrack('loading');
    loadTrack(workout.id).then(
      (t) => !gone && setTrack(t),
      () => !gone && setTrack('failed'),
    );
    return () => {
      gone = true;
    };
    // The route is read again when it changed (the ground's height put in).
  }, [workout.id, workout.activity?.track, workout.activity?.sensors?.join()]);

  const view = useMemo(
    () => activityView(workout, typeof track === 'object' ? track : null, athleteFor(personId, workout.day), workouts, gear, 400),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workout, track, personId, workouts.length, gear],
  );
  // The place picked on the graphs, on the map: the route's point nearest that distance.
  const here = useMemoHere(view, picked);
  if (!view) return null;
  const a = view.summary;
  const unit = view.unit;
  const ride = view.sport === 'ride';
  const metrics = metricsFor(view.samples, view.sport, unit, Boolean(a.pwEstimated));
  const Icon = sportIcon(view.sport);
  const xp = xpOfWorkout(workout.id, workout.day);
  const start = new Date(workout.startedAt);

  const remove = async () => {
    if (!(await confirmAction({ title: `Delete ${workout.title}?`, description: `It goes from LiferOS with its route${xp ? `, and the ${xp} XP it earned` : ''}. A copy LiferCompanion put in Health Connect stays there; delete it on the phone to take that too.`, confirmLabel: 'Delete' }))) return;
    await deleteWorkout(workout.id);
    syncTrainingXp(personId);
    syncHealthXp(personId);
    onBack();
  };

  // A workout on the clock (strength, intervals, yoga…) has its time, heart and effort, but no distance or pace.
  const goes = isDistanceSport(view.sport);
  const facts: [string, string][] = goes
    ? [
        ['Distance', distanceWords(a.distanceM, unit)],
        ['Moving time', durationWords(a.movingS)],
        [ride ? 'Average speed' : 'Average pace', rateWords(view.sport, a.movingS, a.distanceM, unit)],
        ['Elapsed time', durationWords(a.elapsedS)],
      ]
    : [['Time', durationWords(a.movingS)], ...(a.elapsedS > a.movingS + 30 ? ([['With pauses', durationWords(a.elapsedS)]] as [string, string][]) : [])];
  if (a.ascentM !== undefined) facts.push(['Climbed', `${a.ascentM} m${a.descentM !== undefined ? `, down ${a.descentM} m` : ''}`]);
  if (a.gapS !== undefined && !ride) facts.push(['Grade-adjusted pace', paceWords(a.gapS, a.distanceM, unit)]);
  if (a.avgHr !== undefined) facts.push(['Heart rate', `${a.avgHr} bpm${a.maxHr ? `, up to ${a.maxHr}` : ''}`]);
  if (a.avgCad !== undefined) facts.push(['Cadence', `${a.avgCad} ${ride ? 'rpm' : 'steps a minute'}`]);
  if (a.avgPw !== undefined) facts.push(['Power', `${a.avgPw} W${a.pwEstimated ? ' (estimated)' : ''}`]);
  if (a.kcal !== undefined) facts.push(['Calories', `about ${a.kcal} kcal`]);
  if (a.effort !== undefined) facts.push(['Effort score', `${a.effort}${a.effortFrom === 'felt' ? ' (from how it felt)' : ''}`]);
  if (a.felt !== undefined) facts.push(['How it felt', `${a.felt} of 10, ${FELT_WORDS[a.felt]?.toLowerCase()}`]);

  const fastest = a.splits.filter((s) => s.m > 0 && s.s > 0).reduce((m, s) => Math.min(m, s.s / s.m), Infinity);
  const zoneTotal = (view.zones ?? []).reduce((n, z) => n + z.seconds, 0) || 1;

  return (
    <div className="activity-page">
      <div className="activity-page__head">
        <button type="button" className="temple-btn temple-btn--outline temple-small-btn" onClick={onBack}>
          <ArrowLeft size={13} /> Activities
        </button>
        <div className="activity-page__title">
          <h4>
            <Icon size={18} aria-hidden="true" /> {workout.title}
          </h4>
          <span>
            {start.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · {start.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })}
            {xp > 0 && <strong className="activity-page__xp"> · +{xp} XP</strong>}
          </span>
        </div>
        <button type="button" className="icon-btn" onClick={() => void remove()} aria-label={`Delete ${workout.title}`} title="Delete">
          <Trash2 size={14} />
        </button>
      </div>

      {track === 'loading' && <p className="training-note" role="status">Reading its route…</p>}
      {(track === 'failed' || (workout.activity?.track && track === null)) && (
        <p className="training-note training-note--problem" role="status">
          {tracksOnlineMissing() ? 'Its route is kept online once the activities setup has been run (Settings → Online setup). Its numbers are here.' : 'Its route couldn’t be read just now: its numbers are here, the map and graphs when it can be.'}
        </p>
      )}

      {view.route && view.route.coords.length >= 2 && (
        <div className="temple-glass activity-page__map">
          <Suspense fallback={<div className="activity-map activity-map--none">Loading the map…</div>}>
            <ActivityMap coords={view.route.coords} here={here} label={`The route of ${workout.title}, ${distanceWords(a.distanceM, unit)}`} />
          </Suspense>
          <p className="activity-credit">
            Map data ©{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
              OpenStreetMap contributors
            </a>{' '}
            · tiles by{' '}
            <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">
              OpenFreeMap
            </a>
          </p>
        </div>
      )}

      <div className="temple-glass activity-facts">
        {facts.map(([label, value]) => (
          <div key={label} className="activity-fact">
            <span className="activity-fact__value">{value}</span>
            <span className="activity-fact__label">{label}</span>
          </div>
        ))}
        {view.gear && (
          <p className="activity-facts__more">
            {ride ? 'Bike' : 'Shoes'}: {view.gear.title}, {distanceWords(view.gear.metres, unit, 0)} in all
          </p>
        )}
      </div>

      {workout.activity?.sport === 'strength' && workout.exercises.length > 0 && <StrengthSets workout={workout} />}

      {view.samples.length >= 2 && metrics.length > 0 && (
        <div className="temple-glass activity-section">
          <div className="activity-section__head">
            <h5>Along the way</h5>
            <button type="button" className="temple-btn temple-btn--outline temple-small-btn" onClick={() => setTable((t) => !t)} aria-pressed={table}>
              {table ? <LineChart size={12} /> : <Table2 size={12} />} {table ? 'Show as graphs' : 'Show as a table'}
            </button>
          </div>
          {table ? <SamplesTable samples={view.samples} metrics={metrics} unit={unit} /> : <ActivityCharts samples={view.samples} metrics={metrics} picked={picked} onPick={setPicked} unit={unit} />}
        </div>
      )}

      {a.splits.length > 0 && (
        <div className="temple-glass activity-section">
          <h5>Splits</h5>
          <div className="activity-table-wrap">
            <table className="activity-table">
              <thead>
                <tr>
                  <th scope="col">{unit}</th>
                  <th scope="col">{ride ? 'Speed' : 'Pace'}</th>
                  <th scope="col" aria-label="Pace compared with the fastest split" />
                  {!ride && a.splits.some((s) => s.gap !== undefined) && <th scope="col">Adjusted for hills</th>}
                  {a.splits.some((s) => s.up !== undefined) && <th scope="col">Up / down</th>}
                  {a.splits.some((s) => s.hr !== undefined) && <th scope="col">Heart rate</th>}
                  {a.splits.some((s) => s.cad !== undefined) && <th scope="col">Cadence</th>}
                  {a.splits.some((s) => s.pw !== undefined) && <th scope="col">Power</th>}
                </tr>
              </thead>
              <tbody>
                {a.splits.map((s) => (
                  <tr key={s.n}>
                    <td>{s.m < (unit === 'mi' ? MILE : 1000) - 1 ? (s.m / (unit === 'mi' ? MILE : 1000)).toFixed(2) : s.n}</td>
                    <td className="activity-table__strong">{ride ? speedWords(s.s, s.m, unit) : paceWords(s.s, s.m, unit)}</td>
                    <td className="activity-table__bar">
                      <span style={{ width: `${Math.max(5, Math.min(100, ((fastest * s.m) / s.s) * 100))}%` }} />
                    </td>
                    {!ride && a.splits.some((x) => x.gap !== undefined) && <td>{s.gap !== undefined ? paceWords(s.gap, s.m, unit) : '—'}</td>}
                    {a.splits.some((x) => x.up !== undefined) && (
                      <td>
                        +{s.up ?? 0} / −{s.down ?? 0} m
                      </td>
                    )}
                    {a.splits.some((x) => x.hr !== undefined) && <td>{s.hr ?? '—'}</td>}
                    {a.splits.some((x) => x.cad !== undefined) && <td>{s.cad ?? '—'}</td>}
                    {a.splits.some((x) => x.pw !== undefined) && <td>{s.pw !== undefined ? `${s.pw} W` : '—'}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {a.laps && a.laps.length > 1 && (
        <div className="temple-glass activity-section">
          <h5>Laps</h5>
          <table className="activity-table">
            <thead>
              <tr>
                <th scope="col">Lap</th>
                <th scope="col">Distance</th>
                <th scope="col">Time</th>
                <th scope="col">{ride ? 'Speed' : 'Pace'}</th>
                {a.laps.some((l) => l.hr !== undefined) && <th scope="col">Heart rate</th>}
              </tr>
            </thead>
            <tbody>
              {a.laps.map((l) => (
                <tr key={l.n}>
                  <td>{l.n}</td>
                  <td>{distanceWords(l.m, unit)}</td>
                  <td>{durationWords(l.s)}</td>
                  <td className="activity-table__strong">{rateWords(view.sport, l.s, l.m, unit)}</td>
                  {a.laps!.some((x) => x.hr !== undefined) && <td>{l.hr ?? '—'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {view.zones && (
        <div className="temple-glass activity-section">
          <h5>Heart-rate zones</h5>
          <ul className="activity-zones">
            {view.zones.map((z, i) => (
              <li key={z.words}>
                <span className="activity-zones__name">
                  Zone {i + 1} · {z.words}
                  <span className="activity-zones__bpm">{i === 0 ? `under ${view.zones![1]?.from ?? z.from} bpm` : `from ${z.from} bpm`}</span>
                </span>
                <span className="activity-zones__bar" aria-hidden="true">
                  <span style={{ width: `${(z.seconds / zoneTotal) * 100}%`, opacity: 0.3 + (0.7 * i) / 4 }} />
                </span>
                <span className="activity-zones__time">
                  {durationWords(z.seconds)} · {Math.round((z.seconds / zoneTotal) * 100)}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {view.bests.length > 0 && (
        <div className="temple-glass activity-section">
          <h5>Best times in it</h5>
          <ul className="activity-bests">
            {view.bests.map((b) => (
              <li key={b.key}>
                <span>{b.label}</span>
                {b.best && <span className="activity-bests__new">New best</span>}
                <strong>{durationWords(b.seconds)}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}

      <WorldSection workout={workout} personId={personId} track={typeof track === 'object' ? track : null} />

      {workout.notes && <p className="temple-glass activity-notes">{workout.notes}</p>}
      {a.sensors && a.sensors.length > 0 && <p className="activity-credit">Recorded with {a.sensors.map((s) => SENSOR_WORDS[s] ?? s).join(', ')}.</p>}
    </div>
  );
};

/** A strength session's sets, exercise by exercise (the workout's own; its page shows the clock and the heart beside them). */
const StrengthSets: React.FC<{ workout: Workout }> = ({ workout }) => {
  const unit = useTraining().unit;
  const volume = workoutVolumeKg(workout);
  return (
    <div className="temple-glass activity-section">
      <h5>
        {workSets(workout)} {workSets(workout) === 1 ? 'set' : 'sets'}
        {volume > 0 ? ` · ${Math.round(shownWeight(volume, unit)).toLocaleString()} ${unit} lifted` : ''}
      </h5>
      <ul className="activity-sets">
        {workout.exercises.map((e, i) => (
          <li key={`${e.exercise}-${i}`}>
            <span className="activity-sets__name">{e.name}</span>
            <span className="activity-sets__done">{setsWords(e.sets.map(({ rir: _rir, ...s }) => s), unit)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

/**
 * What an activity learned from the world: the weather when it started, the ground's height in place of the
 * GPS's, and the surface and kind of way; each asked for here (what goes where is said on the button's title), and the
 * route as GPX for any other app.
 */
const WorldSection: React.FC<{ workout: Workout; personId: string; track: Track | null }> = ({ workout, personId, track }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const a = workout.activity!;
  const outdoor = Boolean(a.track && !a.indoor);
  const ask = async (what: string, run: () => Promise<void>) => {
    setBusy(what);
    setProblem(null);
    try {
      await run();
    } catch (e) {
      setProblem(e instanceof LookupProblem ? e.message : 'That couldn’t be looked up just now. Try again in a moment.');
    } finally {
      setBusy(null);
    }
  };
  const gpx = () => {
    if (!track) return;
    const text = trackAsGpx(track, workout.title, a.sport);
    if (text) downloadBlob(new Blob([text], { type: 'application/gpx+xml' }), `${workout.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'activity'} ${workout.day}.gpx`);
  };
  const surface = a.surface ? surfaceLines(a.surface) : null;
  if (!outdoor && !a.weather) return null;
  return (
    <div className="temple-glass activity-section activity-world">
      <h5>Weather, ground and way</h5>
      <dl className="activity-world__facts">
        {a.weather && (
          <div>
            <dt>
              <CloudSun size={13} aria-hidden="true" /> Weather
            </dt>
            <dd>{weatherLine(a.weather)}</dd>
          </div>
        )}
        {surface && (
          <div>
            <dt>
              <MapIcon size={13} aria-hidden="true" /> Underfoot
            </dt>
            <dd>
              {surface.surface}
              <span>{surface.ways}</span>
            </dd>
          </div>
        )}
        {a.sensors?.includes('ground') && (
          <div>
            <dt>
              <MountainSnow size={13} aria-hidden="true" /> Climbing
            </dt>
            <dd>From a map of the ground, not the GPS.</dd>
          </div>
        )}
      </dl>
      <div className="activity-world__actions">
        {!a.weather && outdoor && (
          <button type="button" className="temple-btn temple-btn--outline temple-small-btn" disabled={busy !== null} onClick={() => void ask('weather', () => lookUpWeather(workout.id))} title="Sends where it started (to about a kilometre) and the hour to Open-Meteo.">
            <CloudSun size={12} /> {busy === 'weather' ? 'Asking…' : 'Look up the weather'}
          </button>
        )}
        {outdoor && !a.sensors?.includes('ground') && (
          <button type="button" className="temple-btn temple-btn--outline temple-small-btn" disabled={busy !== null} onClick={() => void ask('ground', () => lookUpGround(personId, workout.id))} title="Sends the route’s points to Open-Meteo and puts the ground’s height in place of the GPS’s (a phone’s barometer is better still).">
            <MountainSnow size={12} /> {busy === 'ground' ? 'Asking…' : 'Climbing from a map of the ground'}
          </button>
        )}
        {outdoor && !isWebEdition && (
          <button type="button" className="temple-btn temple-btn--outline temple-small-btn" disabled={busy !== null} onClick={() => void ask('surface', () => lookUpSurface(workout.id))} title="Asks OpenStreetMap (through Odin) about the ways within 20 m of the route.">
            <MapIcon size={12} /> {busy === 'surface' ? 'Asking OpenStreetMap…' : a.surface ? 'Look the surface up again' : 'Find the surface'}
          </button>
        )}
        {outdoor && track && (
          <button type="button" className="temple-btn temple-btn--outline temple-small-btn" onClick={gpx}>
            <Download size={12} /> Download GPX
          </button>
        )}
      </div>
      {problem && (
        <p className="training-note training-note--problem" role="status">
          {problem}
        </p>
      )}
      {(a.weather || a.sensors?.includes('ground') || a.surface) && (
        <p className="activity-credit">
          {[a.weather || a.sensors?.includes('ground') ? 'Weather and the ground’s height: Open-Meteo (CC BY 4.0; the ground is the Copernicus DEM GLO-90)' : '', a.surface ? 'Ways and surfaces: © OpenStreetMap contributors' : ''].filter(Boolean).join(' · ')}.
        </p>
      )}
    </div>
  );
};

/** The route's point nearest the distance picked on the graphs (the map's dot), or null. */
function useMemoHere(view: ReturnType<typeof activityView>, picked: number | null): [number, number] | null {
  return useMemo(() => {
    if (!view || picked === null || !view.route || !view.samples[picked]) return null;
    const d = view.samples[picked].d;
    const dist = view.route.dist;
    let best = 0;
    for (let i = 1; i < dist.length; i++) if (Math.abs(dist[i] - d) < Math.abs(dist[best] - d)) best = i;
    return view.route.coords[best] ?? null;
  }, [view, picked]);
}
