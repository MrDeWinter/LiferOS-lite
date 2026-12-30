import React, { useState } from 'react';
import { Check, Plus, Target } from 'lucide-react';
import { CrmDialog, DialogButtons } from '../crm/forms';
import { dayKey } from '../../lib/temple/days';
import { newTempleId, saveQuest } from '../../lib/temple/actions';
import { questProgress, unitOf, WRITING_QUESTS } from '../../lib/temple/quests';
import type { TempleQuest } from '../../lib/temple/record';
import { useTemple } from '../../lib/temple/store';

/**
 * Writers' quests in Worlds' Writing tab: the person's Temple quests that count writing here (words in its
 * stories and cards, chapters that reached 500 words), with how far along they are, and ready-made ones to set. The
 * XP is the Temple's own rules: words already earn Output XP as they're typed, a chapter 15 XP once, and a quest its
 * reward when it's done. Opening the Temple shows them all.
 */

const WRITING = new Set(['world-words', 'chapters']);

export const WritingGoals: React.FC = () => {
  const status = useTemple((s) => s.status);
  const items = useTemple((s) => s.items);
  const days = useTemple((s) => s.days);
  const [picking, setPicking] = useState(false);
  if (status !== 'ready') return null;
  const today = dayKey();
  const quests = items.filter((i): i is TempleQuest => i.kind === 'quest' && WRITING.has(i.track) && !i.suggested);
  return (
    <section className="world-goals" aria-label="Writing goals">
      <Target size={14} aria-hidden="true" />
      {quests.length ? (
        quests.map((q) => {
          const p = questProgress(q, days, today);
          return (
            <span key={q.id} className="world-goal" data-done={p.done ? '' : undefined} title={`${q.title}: ${p.count.toLocaleString()} of ${p.target.toLocaleString()} ${unitOf(q, p.target)} · ${q.xp} XP in the Temple`}>
              {p.done && <Check size={12} aria-hidden="true" />}
              <span className="world-goal__title">{q.title}</span>
              <span className="world-goal__bar" aria-hidden="true">
                <span style={{ width: `${Math.min(100, (p.count / Math.max(1, p.target)) * 100)}%` }} />
              </span>
              <span className="t-footnote">
                {Math.min(p.count, p.target).toLocaleString()} / {p.target.toLocaleString()}
              </span>
            </span>
          );
        })
      ) : (
        <span className="t-footnote">No writing goals yet: set one, and the Temple counts your words and chapters toward it.</span>
      )}
      <button type="button" className="btn-modern-ghost" onClick={() => setPicking(true)}>
        <Plus size={12} /> A writing goal
      </button>
      <CrmDialog open={picking} onOpenChange={setPicking} title="A writing goal" description="A quest in your Temple that counts what you write in Worlds. Words already earn XP as you type; a goal adds its reward when it’s reached." width={520} onSubmit={() => setPicking(false)} footer={<DialogButtons onCancel={() => setPicking(false)} submitLabel="Done" />}>
        <div className="world-goals__ideas" data-wide="">
          {WRITING_QUESTS.map((idea) => {
            const has = quests.some((q) => q.title === idea.title);
            return (
              <button key={idea.title} type="button" className="world-tree__preset" disabled={has} onClick={() => saveQuest({ ...idea, kind: 'quest', id: newTempleId('quest'), createdAt: new Date().toISOString() })}>
                <strong>
                  {has && <Check size={12} />} {idea.title}
                </strong>
                <span className="t-footnote">
                  {idea.repeat === 'week' ? 'Every week' : idea.repeat === 'month' ? 'Every month' : 'Once'} · {idea.xp} XP
                </span>
              </button>
            );
          })}
        </div>
      </CrmDialog>
    </section>
  );
};
