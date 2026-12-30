import React from 'react';
import { PERSON_COLORS } from '../../lib/people';
import type { UserProfile } from '../../types';

/**
 * Gives every avatar marked data-person="<id>" (toolbar, CRM, boards, share
 * lists…) that person's own colour, from their profile, and their photo when
 * they added one (the avatar's letters or emoji stay for screen readers and
 * where the photo can't load).
 */
export const PeopleColors: React.FC<{ people: Pick<UserProfile, 'id' | 'color' | 'picture'>[] }> = ({ people }) => {
  const css = people
    .map((p) => {
      const c = PERSON_COLORS.find((x) => x.value === p.color) ?? PERSON_COLORS[0];
      const id = CSS.escape(p.id);
      const colours = `[data-person="${id}"]{--p1:${c.p1};--p2:${c.p2};}`;
      // A data URL of a picture has no quotes or brackets in it (people.ts takes nothing else).
      return p.picture && /^data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+$/.test(p.picture)
        ? `${colours}\n.person-avatar[data-person="${id}"]{background:center/cover no-repeat url("${p.picture}");color:transparent;}`
        : colours;
    })
    .join('\n');
  return <style>{css}</style>;
};
