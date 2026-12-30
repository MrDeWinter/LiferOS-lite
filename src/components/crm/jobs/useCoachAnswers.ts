import { useEffect, useRef } from 'react';
import type { Application, PersonId } from '../../../types/crm';
import type { DisplayContext } from '../../../lib/crm/display';
import { applyCoachAnswer, crmState } from '../../../lib/crm/store';
import { readCoachRequest } from '../../../lib/jobs/careerCoach';
import { applyProfileCoachAnswer } from '../../../lib/jobs/jobSearch';

const EVERY_MS = 20_000;

/**
 * While a job search is open, checks the Career coach's tasks in The Business
 * for answers and takes them into the applications. Quietly waits when The
 * Business isn't reachable (for example on the web version).
 */
export function useCoachAnswers(spaceId: string | null, personId: PersonId, people: DisplayContext['people']): void {
  const peopleRef = useRef(people);
  peopleRef.current = people;

  useEffect(() => {
    if (!spaceId) return;
    let stopped = false;
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        const waiting = crmState().records.filter(
          (r): r is Application => r.type === 'application' && r.spaceId === spaceId && (r.coach ?? []).some((q) => q.status === 'sent'),
        );
        // Profile requests (reading a CV).
        const space = crmState().spaces.find((s) => s.id === spaceId);
        for (const request of (space?.jobSearch?.coachRequests ?? []).filter((q) => q.status === 'sent')) {
          try {
            const reading = await readCoachRequest(request.issueId);
            if (stopped) return;
            if (reading.state === 'answered') applyProfileCoachAnswer(personId, spaceId, request.id, reading.answer);
            else if (reading.state === 'failed') applyProfileCoachAnswer(personId, spaceId, request.id, null, reading.reason);
          } catch (error) {
            console.warn('[career coach] couldn’t check a request yet:', error);
          }
        }
        for (const application of waiting.slice(0, 10)) {
          for (const request of (application.coach ?? []).filter((q) => q.status === 'sent')) {
            try {
              const reading = await readCoachRequest(request.issueId);
              if (stopped) return;
              if (reading.state === 'answered') applyCoachAnswer(personId, application.id, request.id, reading.answer, undefined, peopleRef.current);
              else if (reading.state === 'failed') applyCoachAnswer(personId, application.id, request.id, null, reading.reason, peopleRef.current);
            } catch (error) {
              // The Business isn't reachable right now: try again next time.
              console.warn('[career coach] couldn’t check a request yet:', error);
            }
          }
        }
      } finally {
        running = false;
      }
    };
    void tick();
    const timer = window.setInterval(tick, EVERY_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [spaceId, personId]);
}
