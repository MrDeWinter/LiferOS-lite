import React, { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import type { CrmRecord } from '../../types/crm';
import { useCrmState } from '../../lib/crm/store';
import { replyLabel, replyState } from '../../lib/crm/replies';
import { useCrm } from './CrmContext';

/**
 * Where a lead stands against the space's reply target (Customise → Reply
 * targets): when its reply is due, that it's overdue, or how long the reply
 * took. Nothing when the space doesn't measure replies.
 */
export const ReplyChip: React.FC<{ record: CrmRecord }> = ({ record }) => {
  const { space } = useCrm();
  const crm = useCrmState();
  // "Due by" turns into "was due" as time passes.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const state = replyState(space, record, crm.activities, now);
  if (!state) return null;
  const { text, tone } = replyLabel(state, now);
  return (
    <span className="crm-reply-chip" data-tone={tone} title={`This space’s reply target: ${space.replyTargets!.hours} working ${space.replyTargets!.hours === 1 ? 'hour' : 'hours'}`}>
      <Clock size={12} aria-hidden="true" /> {text}
    </span>
  );
};
