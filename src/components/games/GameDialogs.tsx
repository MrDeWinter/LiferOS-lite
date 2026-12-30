import React, { useEffect, useMemo, useState } from 'react';
import { Bot } from 'lucide-react';
import { CrmDialog, DialogButtons, FormField, SelectInput, TextInput } from '../crm/forms';
import { ATTRIBUTES, attributeColor, type SubKey } from '../../lib/temple/attributes';
import { DIFFICULTIES, difficultyOf, type Difficulty } from '../../lib/games/enemies';
import type { Setup, RulesSuggestion } from '../../lib/games/data';
import { MIX_KINDS, powerSays, type Power, type PowerKind } from '../../lib/games/powers';
import { LIFE_RULES, PRESETS, SIZES, presetOf, ruleText, type LifeRuleId, type Size, type StrikeRules } from '../../lib/games/strikeRules';
import { sharePercents, sharesText, wholeParts, type LevelShare } from '../../lib/games/feed';
import { RACE_LENGTHS, ghostSpeed, raceGold, raceReward, raceWords, type Race } from '../../lib/games/race';
import { RAID_GOLD, RALLY_SHARE, raidReward, raidWords, type Raid } from '../../lib/games/raid';
import { personBoards } from '../../lib/games/world';
import { gamesPerson } from '../../lib/games/play';
import type { ActivityKind } from '../../lib/temple/record';

// ---- What fights for you ---------------------------------------------------------------------------------

const POWER_KINDS: { kind: PowerKind; label: string }[] = [
  { kind: 'everything', label: 'Everything' },
  { kind: 'attribute', label: 'An attribute' },
  { kind: 'board', label: 'A board' },
  { kind: 'habits', label: 'Habits' },
  { kind: 'focus', label: 'Focus' },
  { kind: 'body', label: 'Body' },
  { kind: 'mix', label: 'Your own mix' },
];

export const PowerDialog: React.FC<{ open: boolean; power: Power; gameOpen: boolean; onClose: () => void; onSave: (power: Power) => void }> = ({ open, power, gameOpen, onClose, onSave }) => {
  const [draft, setDraft] = useState<Power>(power);
  useEffect(() => {
    if (open) setDraft(power);
  }, [open, power]);
  const boards = useMemo(() => (open ? personBoards(gamesPerson()) : []), [open]);
  const pickKind = (kind: PowerKind) => {
    if (kind === draft.kind) return;
    if (kind === 'attribute') setDraft({ kind, subs: ATTRIBUTES[0].subs.map((s) => s.key) });
    else if (kind === 'board') setDraft({ kind, boardId: null });
    else if (kind === 'mix') setDraft({ kind, kinds: ['card-done', 'habit-done'] });
    else setDraft({ kind });
  };
  const toggleSub = (sub: SubKey) => {
    if (draft.kind !== 'attribute') return;
    const subs = draft.subs.includes(sub) ? draft.subs.filter((s) => s !== sub) : [...draft.subs, sub];
    setDraft({ kind: 'attribute', subs });
  };
  const toggleKind = (kind: ActivityKind) => {
    if (draft.kind !== 'mix') return;
    const kinds = draft.kinds.includes(kind) ? draft.kinds.filter((k) => k !== kind) : [...draft.kinds, kind];
    setDraft({ kind: 'mix', kinds });
  };
  const empty = (draft.kind === 'attribute' && !draft.subs.length) || (draft.kind === 'mix' && !draft.kinds.length);
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="What fights for you"
      description={`What you do in LiferOS powers your games. Pick what counts.${gameOpen ? ' An open game keeps its own; this is for the next one.' : ''}`}
      width={600}
      onSubmit={() => !empty && onSave(draft)}
      footer={<DialogButtons onCancel={onClose} submitLabel="Save" disabled={empty} />}
    >
      <div className="games-dialog" data-wide="">
      <div className="games-choices" role="radiogroup" aria-label="What fights for you">
        {POWER_KINDS.map((k) => (
          <button key={k.kind} type="button" role="radio" aria-checked={draft.kind === k.kind} className="games-choice" onClick={() => pickKind(k.kind)}>
            {k.label}
          </button>
        ))}
      </div>
      <p className="games-dialog__says">{powerSays(draft)}</p>
      {draft.kind === 'attribute' && (
        <div className="games-attrs">
          {ATTRIBUTES.map((a) => (
            <fieldset key={a.key} className="games-attr" style={{ '--games-attr': attributeColor(a.key) } as React.CSSProperties}>
              <legend>
                <button type="button" className="games-attr__all" onClick={() => setDraft({ kind: 'attribute', subs: a.subs.map((s) => s.key) })}>
                  {a.label}
                </button>
              </legend>
              {a.subs.map((s) => (
                <label key={s.key} className="games-check">
                  <input type="checkbox" checked={draft.subs.includes(s.key)} onChange={() => toggleSub(s.key)} /> {s.label}
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      )}
      {draft.kind === 'board' && (
        <FormField label="Which board" hint={boards.length ? 'Cards count when they reach Done, with the XP their energy gives.' : 'You have no boards of your own yet: cards on any board you make will count.'}>
          <SelectInput
            value={draft.boardId ?? ''}
            onChange={(v) => {
              const b = boards.find((x) => x.id === v);
              setDraft(b ? { kind: 'board', boardId: b.id, boardName: b.title } : { kind: 'board', boardId: null });
            }}
            choices={[{ value: '', label: 'All my boards' }, ...boards.map((b) => ({ value: b.id, label: b.title }))]}
          />
        </FormField>
      )}
      {draft.kind === 'mix' && (
        <div className="games-mix">
          {MIX_KINDS.map((m) => (
            <label key={m.kind} className="games-check">
              <input type="checkbox" checked={draft.kinds.includes(m.kind)} onChange={() => toggleKind(m.kind)} /> {m.label}
            </label>
          ))}
        </div>
      )}
      <p className="t-footnote">Bosses and races are sized to your own pace in what you pick over the last two weeks, so every choice makes a fair game. The games never give XP back: what you earn is what powers them.</p>
      </div>
    </CrmDialog>
  );
};

// ---- What hurts you ---------------------------------------------------------------------------------------

const ruleNeedsTime = (id: LifeRuleId) => id === 'morning' || id === 'evening';

export const RulesDialog: React.FC<{
  open: boolean;
  setup: Setup;
  /** The open game shown (its rules start the dialog), and the open games' names ("your raid and your race"). */
  current: { rules: StrikeRules; label: string } | null;
  suggestion: RulesSuggestion | null;
  onClose: () => void;
  onSave: (rules: StrikeRules, forOpen: boolean) => void;
}> = ({ open, setup, current, suggestion, onClose, onSave }) => {
  const [rules, setRules] = useState<StrikeRules>(setup.rules);
  const gameOpen = Boolean(current);
  const [forOpen, setForOpen] = useState(true);
  useEffect(() => {
    if (!open) return;
    setRules(current ? current.rules : setup.rules);
    setForOpen(true);
  }, [open]);
  const preset = presetOf(rules);
  const life = (id: LifeRuleId, patch: Partial<StrikeRules['life'][LifeRuleId]>) => setRules((r) => ({ ...r, life: { ...r.life, [id]: { ...r.life[id], ...patch } } }));
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="What hurts you"
      description="Pick which misses count. In the Boss Raid a miss makes the boss rally (it heals); in the Foot Race it’s a stumble back."
      width={680}
      onSubmit={() => onSave(rules, gameOpen && forOpen)}
      footer={<DialogButtons onCancel={onClose} submitLabel="Save" />}
    >
      <div className="games-dialog" data-wide="">
      {suggestion && (
        <div className="games-suggestion">
          <Bot size={16} aria-hidden="true" />
          <div>
            <strong>{suggestion.by} suggests a setup.</strong> {suggestion.why}
          </div>
          <button type="button" className="btn-modern-secondary" onClick={() => setRules(suggestion.rules)}>
            Use it here
          </button>
        </div>
      )}
      <div className="games-presets" role="radiogroup" aria-label="Start from">
        {PRESETS.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={preset === p.id} className="games-preset" onClick={() => setRules(p.rules)}>
            <span className="t-headline">{p.label}</span>
            <span className="t-footnote">{p.says}</span>
          </button>
        ))}
        <div className="games-preset" aria-hidden={preset !== null} data-own={preset === null ? '' : undefined}>
          <span className="t-headline">Your own</span>
          <span className="t-footnote">{preset === null ? 'What you’ve picked below.' : 'Change anything below.'}</span>
        </div>
      </div>

      {(['life', 'body'] as const).map((group) => (
        <section key={group} className="games-rules">
          <h3 className="t-headline">{group === 'life' ? 'Your days' : 'Your body and fuel'}</h3>
          {LIFE_RULES.filter((r) => r.group === group).map(({ id, label }) => {
            const rule = rules.life[id];
            return (
              <div key={id} className="games-rule" data-on={rule.on ? '' : undefined}>
                <label className="games-check">
                  <input type="checkbox" checked={rule.on} onChange={(e) => life(id, { on: e.target.checked })} /> {label}
                </label>
                {rule.on && (
                  <div className="games-rule__controls">
                    <SelectInput aria-label={`How much a miss of “${label}” costs`} value={rule.size} onChange={(v) => life(id, { size: v as Size })} choices={SIZES.map((s) => ({ value: s.value, label: `${s.label} miss` }))} />
                    {ruleNeedsTime(id) && (
                      <label className="games-time">
                        by <TextInput type="time" value={rule.by} onChange={(e) => e.target.value && life(id, { by: e.target.value })} />
                      </label>
                    )}
                    {id === 'steps' && (
                      <label className="games-time">
                        at least <TextInput type="number" min={500} step={500} value={rule.least} onChange={(e) => life(id, { least: Math.max(500, Number(e.target.value) || 0) })} /> steps
                      </label>
                    )}
                    {id === 'sleep' && (
                      <label className="games-time">
                        at least <TextInput type="number" min={3} max={12} value={rule.hours} onChange={(e) => life(id, { hours: Math.min(12, Math.max(3, Number(e.target.value) || 7)) })} /> hours
                      </label>
                    )}
                    {id === 'calories' && (
                      <label className="games-time">
                        more than <TextInput type="number" min={0} max={100} value={rule.over} onChange={(e) => life(id, { over: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} /> % over
                      </label>
                    )}
                  </div>
                )}
                {rule.on && <p className="t-footnote games-rule__says">{ruleText(id, rule)}</p>}
              </div>
            );
          })}
        </section>
      ))}

      <p className="t-footnote">
        Misses are checked when the day ends (sleep at noon), and only count from the moment a rule is switched on. If LiferOS catches up later (a habit ticked for yesterday, steps the phone sent late), the miss is taken back.
      </p>
      <p className="t-footnote">
        The same rules play in every game. A day with nothing missed is a bonus hit in the Boss Raid and a boost in the Foot Race.
      </p>
      {current && (
        <label className="games-check games-check--strong">
          <input type="checkbox" checked={forOpen} onChange={(e) => setForOpen(e.target.checked)} /> Use these for {current.label} too (from now)
        </label>
      )}
      </div>
    </CrmDialog>
  );
};

// ---- What a win pays ---------------------------------------------------------------------------------------

/** How a raid's or a race's time splits between levels, and what a win pays for it (a bar per level, then the sum). */
export const GameMix: React.FC<{ game: Raid | Race }> = ({ game }) => {
  const isRaid = 'boss' in game;
  const reward = isRaid ? raidReward(game) : raceReward(game as Race);
  const goldOf = (l: Difficulty) => (isRaid ? RAID_GOLD[l] : raceGold(l, (game as Race).length));
  return <MixBox shares={reward.shares} goldOf={goldOf} total={reward.gold} ended={Boolean(game.ended)} says={`${game.ended ? 'So the win pays' : 'A win now would pay'} ${reward.gold} gold.`} label={isRaid ? 'This raid so far' : 'This race so far'} />;
};

const MixBox: React.FC<{ shares: LevelShare[]; goldOf: (level: Difficulty) => number; total: number; ended: boolean; says: string; label: string }> = ({ shares, goldOf, total, ended, says, label }) => {
  const pct = sharePercents(shares);
  const gold = wholeParts(shares.map((s) => s.share * goldOf(s.level)), total);
  return (
    <div className="games-mixbox">
      <span className="t-headline">{ended ? 'How you played it' : label}</span>
      <div className="games-mixbar" role="img" aria-label={sharesText(shares)}>
        {shares.map((s) => (
          <span key={s.level} data-level={s.level} style={{ flexGrow: Math.max(0.0001, s.share) }} title={`${difficultyOf(s.level).label}: ${sharePercents(shares)[shares.indexOf(s)]}%`} />
        ))}
      </div>
      <ul className="games-mixlist">
        {shares.map((s, i) => (
          <li key={s.level}>
            <i data-level={s.level} aria-hidden="true" />
            <span>
              {difficultyOf(s.level).label} · {pct[i]}% of the time
            </span>
            <span className="tabular t-footnote">
              {gold[i]} of {goldOf(s.level)} gold
            </span>
          </li>
        ))}
      </ul>
      <p className="t-footnote">{says}</p>
    </div>
  );
};

export const DIFFICULTY_OPTIONS = DIFFICULTIES.map((d) => ({ value: d.id, label: d.label, title: d.says }));

// ---- How hard ---------------------------------------------------------------------------------------------

/**
 * How hard a game is, now or for the next one: each level with what it changes in words and as small meters.
 */
export type GameKind = 'raid' | 'race';

const LEVEL_SAYS: Record<GameKind, { open: string; next: string; meters: [string, string]; badge: (l: Difficulty) => string; words: (l: Difficulty) => string }> = {
  raid: {
    open: 'How hard this raid is, from now. The boss keeps its share of health.',
    next: 'How hard your next raid is.',
    meters: ['Boss health', 'A miss heals it'],
    badge: (l) => `heals ${Math.round(RALLY_SHARE * difficultyOf(l).strikes * 100)}%`,
    words: raidWords,
  },
  race: {
    open: 'How hard this race is, from now: your ghost changes pace, and so do your stumbles.',
    next: 'How hard your next race is.',
    meters: ['Your ghost’s speed', 'A stumble costs'],
    badge: (l) => `ghost ${Math.round(ghostSpeed(l) * 100)}%`,
    words: raceWords,
  },
};

const payText = (game: GameKind, l: Difficulty) => {
  if (game === 'raid') return `A whole raid at ${difficultyOf(l).label} pays ${RAID_GOLD[l]} gold for a win.`;
  return `A whole race at ${difficultyOf(l).label} pays ${RACE_LENGTHS.map((r) => raceGold(l, r.id)).join(', ')} gold for a win (${RACE_LENGTHS.map((r) => r.label.toLowerCase()).join(', ')}).`;
};

export const DifficultyDialog: React.FC<{ open: boolean; level: Difficulty; game: GameKind; playing: Raid | Race | null; onClose: () => void; onSave: (level: Difficulty) => void }> = ({ open, level, game, playing, onClose, onSave }) => {
  const [pick, setPick] = useState<Difficulty>(level);
  useEffect(() => {
    if (open) setPick(level);
  }, [open, level]);
  const most = Math.max(...DIFFICULTIES.map((d) => Math.max(d.hp, d.strikes)));
  const says = LEVEL_SAYS[game];
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="How hard"
      description={playing ? says.open : says.next}
      width={600}
      onSubmit={() => onSave(pick)}
      footer={<DialogButtons onCancel={onClose} submitLabel={playing ? 'Use it from now' : 'Save'} />}
    >
      <div className="games-dialog" data-wide="">
        <div className="games-levels" role="radiogroup" aria-label="How hard">
          {DIFFICULTIES.map((d) => (
            <button key={d.id} type="button" role="radio" aria-checked={pick === d.id} className="games-level" onClick={() => setPick(d.id)}>
              <span className="games-level__name">
                <span className="t-headline">{d.label}</span>
                <span className="games-level__slips tabular">{says.badge(d.id)}</span>
              </span>
              <span className="t-footnote">{d.says}</span>
              <span className="games-level__meters" aria-hidden="true">
                <span className="games-level__meter" data-tone="enemy">
                  <span>{says.meters[0]}</span>
                  <i style={{ width: `${(d.hp / most) * 100}%` }} />
                </span>
                <span className="games-level__meter" data-tone="you">
                  <span>{says.meters[1]}</span>
                  <i style={{ width: `${(d.strikes / most) * 100}%` }} />
                </span>
              </span>
            </button>
          ))}
        </div>
        <p className="games-dialog__says">{says.words(pick)}</p>
        <p className="t-footnote">
          {payText(game, pick)}
          {playing ? ' Played at several levels, a win pays each level’s share by how long you played at it.' : ''}
        </p>
        {playing && <GameMix game={playing} />}
      </div>
    </CrmDialog>
  );
};
