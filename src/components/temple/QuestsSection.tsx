import React, { useState } from 'react';
import confetti from 'canvas-confetti';
import { CheckCircle2, Pencil, Plus, Sparkles, Wand2 } from 'lucide-react';
import { attributeColor, attributeOfSub, subOf } from '../../lib/temple/attributes';
import { dateOf } from '../../lib/temple/days';
import { QUEST_IDEAS, questLine, questProgress, unitOf, type QuestProgress } from '../../lib/temple/quests';
import type { TempleDay, TempleQuest } from '../../lib/temple/record';
import { acceptQuest, claimQuest, dismissQuest, newTempleId, saveQuest, undoQuestClaim } from '../../lib/temple/actions';
import { prefersReducedMotion } from '../../lib/motion';
import { SegmentedControl } from '../ui/SegmentedControl';
import { AttributeIcon } from './AttributeIcon';
import { shortDate } from './format';

const CONFETTI = ['#a78bfa', '#f472d0', '#67e8f9', '#fbbf24'];

/** The person's quests: to do (repeating ones until done for this week or month) and done. */
export const QuestsSection: React.FC<{
  quests: TempleQuest[];
  days: Record<string, TempleDay>;
  today: string;
  onNew: () => void;
  onEdit: (quest: TempleQuest) => void;
}> = ({ quests, days, today, onNew, onEdit }) => {
  const [view, setView] = useState<'open' | 'done'>('open');
  // Quests an agent suggested wait for the person's yes; nothing counts toward them until then.
  const suggested = quests.filter((q) => q.suggested).sort((a, b) => (b.suggested?.at ?? '').localeCompare(a.suggested?.at ?? ''));
  const withProgress = quests
    .filter((quest) => !quest.suggested)
    .map((quest) => ({ quest, progress: questProgress(quest, days, today) }))
    .sort((a, b) => b.quest.createdAt.localeCompare(a.quest.createdAt));
  // A one-off quest done is kept under Done; one that repeats stays to do, showing it's done for now.
  const open = withProgress.filter(({ quest, progress }) => !(quest.repeat === 'none' && progress.done));
  const done = withProgress.filter(({ quest, progress }) => quest.repeat === 'none' && progress.done);
  const shown = view === 'open' ? open : done;
  // Steps claimed today, so a mistaken claim can be taken back.
  const claimedToday = new Set(Object.values(days[today]?.entries ?? {}).filter((e) => e.kind === 'quest-step' && e.ref).map((e) => e.ref!));

  const claim = (quest: TempleQuest, progress: QuestProgress) => {
    if (progress.count + 1 >= quest.target && !prefersReducedMotion()) confetti({ particleCount: 90, spread: 75, origin: { y: 0.65 }, colors: CONFETTI });
    claimQuest(quest);
  };

  return (
    <section className="temple-quests" aria-labelledby="temple-quests-title">
      <header className="temple-quests__head">
        <div>
          <h3 id="temple-quests-title" className="temple-quests__title">
            Quests
          </h3>
          <p className="temple-quests__sub">Do it in real life and claim it, or let LiferOS count it. Each quest grows one part of an attribute.</p>
        </div>
        <div className="temple-quests__actions">
          <SegmentedControl
            ariaLabel="Quests to show"
            value={view}
            onChange={setView}
            options={[
              { value: 'open', label: 'To do', badge: <span className="temple-count">{open.length}</span> },
              { value: 'done', label: 'Done', badge: <span className="temple-count">{done.length}</span> },
            ]}
          />
          <button type="button" className="temple-btn temple-btn--outline" onClick={onNew}>
            <Plus size={14} /> New quest
          </button>
        </div>
      </header>

      {suggested.length > 0 && (
        <div className="temple-suggested" aria-label="Suggested quests">
          <p className="temple-suggested__lead">
            <Wand2 size={14} aria-hidden="true" /> Suggested for you. Nothing counts until you accept one.
          </p>
          <div className="temple-quest-grid">
            {suggested.map((quest) => {
              const attribute = attributeOfSub(quest.sub);
              return (
                <article key={quest.id} className="temple-glass temple-quest" data-suggested="" style={{ '--attr': attributeColor(attribute) } as React.CSSProperties}>
                  <div className="temple-quest__top">
                    <span className="temple-quest__icon">
                      <AttributeIcon attribute={attribute} size={18} />
                    </span>
                    <span className="temple-quest__attr">{subOf(quest.sub).label}</span>
                    <button type="button" className="icon-btn temple-quest__edit" onClick={() => onEdit(quest)} aria-label={`Change ${quest.title} before accepting`} title="Change it first">
                      <Pencil size={13} />
                    </button>
                  </div>
                  <h4 className="temple-quest__title">{quest.title}</h4>
                  <p className="temple-quest__line">
                    {questLine(quest)}
                    {quest.target > 1 || quest.track !== 'claim' ? ` · ${quest.target.toLocaleString()} ${unitOf(quest, quest.target)}` : ''}
                    {quest.track !== 'claim' ? ' · counts by itself' : ''}
                    {quest.due ? ` · by ${shortDate(dateOf(quest.due))}` : ''}
                  </p>
                  {quest.suggested?.why && <p className="temple-quest__why">{quest.suggested.why}</p>}
                  <div className="temple-quest__rewards">
                    <span className="temple-chip">
                      <Sparkles size={12} aria-hidden="true" /> +{quest.xp} XP
                    </span>
                    <span className="temple-chip">Suggested by {quest.suggested?.by}</span>
                  </div>
                  <div className="temple-quest__choice">
                    <button type="button" className="temple-btn" onClick={() => acceptQuest(quest)}>
                      <CheckCircle2 size={14} aria-hidden="true" /> Accept
                    </button>
                    <button type="button" className="btn-modern-ghost" onClick={() => dismissQuest(quest)}>
                      Not now
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {shown.length === 0 ? (
        view === 'open' ? (
          <div className="temple-glass temple-ideas-card">
            <p className="temple-ideas-card__lead">
              <Wand2 size={15} aria-hidden="true" /> No quests yet. Start with one of these, or make your own.
            </p>
            <div className="temple-ideas__list">
              {QUEST_IDEAS.map((idea) => (
                <button
                  key={idea.title}
                  type="button"
                  className="temple-idea"
                  style={{ '--attr': attributeColor(attributeOfSub(idea.sub)) } as React.CSSProperties}
                  onClick={() => saveQuest({ ...idea, kind: 'quest', id: newTempleId('quest'), createdAt: new Date().toISOString() })}
                >
                  <AttributeIcon attribute={attributeOfSub(idea.sub)} size={13} /> {idea.title}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="temple-glass temple-empty temple-empty--card">Quests you finish are kept here.</p>
        )
      ) : (
        <div className="temple-quest-grid">
          {shown.map(({ quest, progress }) => {
            const attribute = attributeOfSub(quest.sub);
            const many = quest.target > 1;
            const share = Math.min(1, progress.count / quest.target);
            return (
              <article
                key={quest.id}
                className="temple-glass temple-quest"
                data-done={progress.done ? '' : undefined}
                style={{ '--attr': attributeColor(attribute) } as React.CSSProperties}
              >
                <div className="temple-quest__top">
                  <span className="temple-quest__icon">
                    <AttributeIcon attribute={attribute} size={18} />
                  </span>
                  <span className="temple-quest__attr">{subOf(quest.sub).label}</span>
                  <button type="button" className="icon-btn temple-quest__edit" onClick={() => onEdit(quest)} aria-label={`Edit ${quest.title}`} title="Edit">
                    <Pencil size={13} />
                  </button>
                </div>
                <h4 className="temple-quest__title">{quest.title}</h4>
                <p className="temple-quest__line">
                  {questLine(quest)}
                  {quest.due && !progress.done ? ` · ${progress.late ? 'was due' : 'by'} ${shortDate(dateOf(quest.due))}` : ''}
                </p>
                {(many || quest.track !== 'claim') && (
                  <div className="temple-quest__progress">
                    <div className="temple-meter temple-meter--attr" role="progressbar" aria-label={`${quest.title}: progress`} aria-valuemin={0} aria-valuemax={quest.target} aria-valuenow={Math.min(progress.count, quest.target)}>
                      <span style={{ width: `${share * 100}%` }} />
                    </div>
                    <span className="tabular">
                      {Math.min(progress.count, quest.target).toLocaleString()} of {quest.target.toLocaleString()} {unitOf(quest, quest.target)}
                    </span>
                  </div>
                )}
                <div className="temple-quest__rewards">
                  <span className="temple-chip">
                    <Sparkles size={12} aria-hidden="true" /> +{quest.xp} XP
                  </span>
                  <span className="temple-chip">
                    <AttributeIcon attribute={attribute} size={12} /> {subOf(quest.sub).label}
                  </span>
                </div>
                {progress.done ? (
                  <span className="temple-quest__done">
                    <CheckCircle2 size={15} aria-hidden="true" />
                    {quest.repeat === 'week' ? 'Done this week' : quest.repeat === 'month' ? 'Done this month' : 'Done'}
                  </span>
                ) : quest.track === 'claim' ? (
                  <button type="button" className="temple-btn" onClick={() => claim(quest, progress)}>
                    <Sparkles size={14} aria-hidden="true" /> {many && progress.count + 1 < quest.target ? `Count one (${progress.count + 1} of ${quest.target})` : 'Claim XP'}
                  </button>
                ) : (
                  <span className="temple-quest__auto">Counts by itself</span>
                )}
                {quest.track === 'claim' && claimedToday.has(quest.id) && (
                  <button type="button" className="btn-modern-ghost temple-quest__undo" onClick={() => undoQuestClaim(quest)}>
                    Undo today’s claim
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
