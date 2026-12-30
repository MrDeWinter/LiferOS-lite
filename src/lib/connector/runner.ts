import { useEffect, useRef } from 'react';
import type { PersonId } from '../../types/crm';
import { useLeader } from '../leader';
import { runJob, type ConnectorJob } from './executor';
// Plain JavaScript, shared with the server.
import { TOOLS } from './tools.mjs';

/** Whether a call needs the CRM open: the CRM's and Mail's tools (Mail's sends go on CRM timelines), and requests waiting for approval (they live there). */
const OWN_AREAS = new Set(['pages', 'odin', 'automation', 'temple', 'social', 'worlds']);
const needsCrm = (tool: string) => !OWN_AREAS.has((TOOLS as { name: string; area?: string }[]).find((t) => t.name === tool)?.area ?? '');

/**
 * The window that runs the person's connections' calls: it asks LiferOS for work (a long wait when there's
 * none), runs each call in LiferOS (executor.ts) and answers. One window per person does it (Web Locks):
 * the first to ask, until it closes and the next one takes over. Every window shows what changed at once,
 * as with any other change. It asks as soon as the window opens; the CRM's calls wait a moment for the CRM.
 */
export function useConnectorRunner(personId: PersonId, people: Record<string, { name: string }>, crmReady: boolean): void {
  const leader = useLeader(`liferos-connector-${personId}`);
  const peopleRef = useRef(people);
  peopleRef.current = people;
  const crmReadyRef = useRef(crmReady);
  crmReadyRef.current = crmReady;

  useEffect(() => {
    if (!leader) return;
    const controller = new AbortController();
    const post = (action: string, body: Record<string, unknown>) =>
      fetch(`/api/liferos/connector/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ person: personId, ...body }), signal: controller.signal });
    const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

    (async () => {
      let failures = 0;
      while (!controller.signal.aborted) {
        try {
          const response = await post('work', {});
          if (!response.ok) throw new Error(`work answered ${response.status}`);
          const { jobs } = (await response.json()) as { jobs: ConnectorJob[] };
          failures = 0;
          for (const job of jobs) {
            for (let waited = 0; needsCrm(job.tool) && !crmReadyRef.current && waited < 6000 && !controller.signal.aborted; waited += 100) await pause(100);
            const outcome = await runJob(personId, peopleRef.current, job);
            await post('done', { jobId: job.id, outcome });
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
  }, [leader, personId]);
}
