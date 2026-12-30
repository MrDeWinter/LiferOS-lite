import { useEffect, useRef } from 'react';
import type { Person } from '../people';
import { useLeader } from '../leader';
import { answerCompanion, type CompanionJob } from './answers';
import type { Everyone } from './chat';

/**
 * The window that answers the person's LiferCompanion: it asks LiferOS for the phone's questions (a long wait
 * when there are none), answers each here (answers.ts) and hands the answer back, sealed on its way to the
 * phone. One window per person does it (Web Locks), as with AI connections' calls; with none open, the phone
 * is told LiferOS isn't open on the computer.
 */
export function useCompanionRunner(me: Person, people: Everyone): boolean {
  const leader = useLeader(`liferos-companion-${me.id}`);
  const meRef = useRef(me);
  meRef.current = me;
  const peopleRef = useRef(people);
  peopleRef.current = people;

  useEffect(() => {
    if (!leader) return;
    const personId = me.id;
    const controller = new AbortController();
    const post = (action: string, body: Record<string, unknown>) =>
      fetch(`/api/liferos/relay/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ person: personId, ...body }), signal: controller.signal });
    const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

    (async () => {
      let failures = 0;
      while (!controller.signal.aborted) {
        try {
          const response = await post('companion-work', {});
          // The web version, or not the computer phones are set up on: nothing to answer here.
          if (response.status === 403 || response.status === 404) return;
          if (!response.ok) throw new Error(`companion-work answered ${response.status}`);
          const { jobs } = (await response.json()) as { jobs: CompanionJob[] };
          failures = 0;
          for (const job of jobs) {
            const outcome = await answerCompanion(meRef.current, job, peopleRef.current);
            await post('companion-done', { id: job.id, outcome });
          }
        } catch {
          if (controller.signal.aborted) return;
          // LiferOS restarting, or gone: try again a little later.
          failures += 1;
          await pause(Math.min(30_000, 1500 * failures));
        }
      }
    })();
    return () => controller.abort();
  }, [leader, me.id]);
  return leader;
}
