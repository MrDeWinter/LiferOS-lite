import React, { useEffect, useState } from 'react';
import { onAcademyViewRequest, saveAcademyView, savedAcademyView, takeRequestedView, type AcademyView } from '../../lib/academyView';
import { SegmentedControl } from '../ui/SegmentedControl';
import { AcademyFlashcards, useCardsDue } from '../academy/AcademyFlashcards';
import { AcademyGames } from '../games/GamesView';
import { LearningView } from '../academy/LearningView';

/**
 * The Academy, the hub of learning: its games (powered by the Temple), its flashcards, and Learning (the person's
 * learning apps, reading and focus over the weeks), switched in the header. Remembered in this browser; other wings can
 * open it on a view (academyView.ts). Its coding puzzles were taken out on 2026-12-10: XP they
 * earned stays in the Temple, and Learning took their place.
 */
export const AcademyWing: React.FC = () => {
  const [view, setView] = useState<AcademyView>(() => takeRequestedView() ?? savedAcademyView());
  useEffect(() => onAcademyViewRequest(setView), []);
  const due = useCardsDue();
  const switcher = (
    <SegmentedControl
      size="small"
      ariaLabel="The Academy’s views"
      value={view}
      onChange={(next) => {
        setView(next);
        saveAcademyView(next);
      }}
      options={[
        { value: 'games', label: 'Games' },
        { value: 'cards', label: 'Flashcards', badge: due ? <span className="academy-count">{due}</span> : undefined },
        { value: 'learning', label: 'Learning' },
      ]}
    />
  );
  if (view === 'cards') return <AcademyFlashcards switcher={switcher} />;
  if (view === 'learning') return <LearningView switcher={switcher} />;
  return <AcademyGames switcher={switcher} />;
};
