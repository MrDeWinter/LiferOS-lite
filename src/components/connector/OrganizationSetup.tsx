import React, { useEffect, useRef, useState } from 'react';
import { Bot, Loader2 } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { setUpOrganization } from '../../lib/connector/client';
import type { AreaId, AreaLevel } from '../../lib/connector/shared';
// Plain JavaScript, shared with the server.
import { SETUP_PARTS, specialistFor } from '../../lib/connector/team.mjs';
import { LEVEL_LABELS } from '../../lib/connector/areas.mjs';
import { SegmentedControl } from '../ui/SegmentedControl';
import { CrmDialog, FormField } from '../crm/forms';
import '../crm/crm.css';
import '../crm/customise.css';
import '../crm/connections.css';

/**
 * A new organization in The Business, set up in LiferOS before its lead agent's first task starts (Paperclip's
 * onboarding asks, `liferos:organization-setup`, core/paperclip/ui/src/liferos/organization-setup.ts): what it's for,
 * which parts of LiferOS it helps with and how far, and a specialist for each, with only that part. Not now leaves it
 * unconnected; Settings → AI connections connects it later.
 */

export interface OrganizationSetupRequest {
  companyId: string;
  companyName: string;
  leadAgentId: string;
  leadName: string;
  done: () => void;
}

type Purpose = 'personal' | 'business';
type Level = Exclude<AreaLevel, 'off' | 'custom'>;
interface Part {
  id: string;
  area: AreaId;
  label: string;
  says: string;
}
interface Specialist {
  kind: string;
  name: string;
  says: string;
}
const PARTS = SETUP_PARTS as Part[];
const specialistOf = (part: string) => specialistFor(part) as Specialist | null;
const LEVELS: Level[] = ['read', 'change', 'full'];
const LEVEL_SAYS: Record<Level, string> = {
  read: 'Looks; changes nothing.',
  change: 'Adds and changes; asks you before anything reaches other people.',
  full: 'Everything, sending and deleting included, without asking.',
};
const FOR_PURPOSE: Record<Purpose, string[]> = { business: ['crm', 'pages', 'mail', 'social', 'automation'], personal: ['jobs', 'pages', 'odin', 'academy', 'temple'] };

export const OrganizationSetupDialog: React.FC<{ request: OrganizationSetupRequest; onFinish: () => void }> = ({ request, onFinish }) => {
  const { me } = usePeople();
  const lead = request.leadName || 'its lead agent';
  const [purpose, setPurpose] = useState<Purpose>('business');
  const [picked, setPicked] = useState<Set<string>>(() => new Set(FOR_PURPOSE.business));
  const [levels, setLevels] = useState<Record<string, Level>>({});
  const [team, setTeam] = useState<Set<string>>(() => new Set(PARTS.map((p) => specialistOf(p.id)?.kind).filter(Boolean) as string[]));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [made, setMade] = useState<{ names: string[]; problem?: string } | null>(null);

  const choosePurpose = (next: Purpose) => {
    setPurpose(next);
    // What it's for suggests the parts, until the person picks their own.
    if (!touched) setPicked(new Set(FOR_PURPOSE[next]));
  };
  const toggle = (id: string, on: boolean) => {
    setTouched(true);
    setPicked((now) => {
      const next = new Set(now);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };
  const levelOf = (part: Part): Level => levels[part.id] ?? 'change';

  const submit = async () => {
    if (!picked.size) return;
    setBusy(true);
    setProblem(null);
    try {
      // An area two parts share (the CRM's sales and job search) goes as far as the furthest of them.
      const byArea: Partial<Record<AreaId, Level>> = {};
      for (const part of PARTS.filter((p) => picked.has(p.id))) {
        const level = levelOf(part);
        const was = byArea[part.area];
        if (!was || LEVELS.indexOf(level) > LEVELS.indexOf(was)) byArea[part.area] = level;
      }
      const done = await setUpOrganization(me.id, {
        companyId: request.companyId,
        companyName: request.companyName,
        actsFor: me.name,
        purpose,
        parts: [...picked],
        levels: byArea,
        team: PARTS.filter((p) => picked.has(p.id)).map((p) => specialistOf(p.id)?.kind).filter((kind): kind is string => Boolean(kind && team.has(kind))),
      });
      setMade({ names: done.team.map((t) => t.name), ...(done.problem ? { problem: done.problem } : {}) });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const footer = made ? (
    <button type="button" className="btn-modern-primary" onClick={onFinish}>
      Start with {lead}
    </button>
  ) : (
    <>
      <button type="button" className="btn-modern-secondary" onClick={onFinish} disabled={busy}>
        Not now
      </button>
      <button type="submit" className="btn-modern-primary" disabled={busy || !picked.size}>
        {busy ? 'Setting it up…' : 'Set it up'}
      </button>
    </>
  );

  return (
    <CrmDialog
      overSheet
      open
      onOpenChange={(open) => !open && !busy && onFinish()}
      title={made ? `${request.companyName} is ready` : `Set up ${request.companyName} in LiferOS`}
      description={
        made
          ? undefined
          : `Pick what it should help you with. LiferOS adds a specialist for each, with only that part of your LiferOS, so each one answers quickly. ${lead} leads them and can see all of it. You can change any of it later in Settings → AI connections, or just ask ${lead}.`
      }
      width={640}
      onSubmit={() => void submit()}
      footer={footer}
    >
      {made ? (
        <>
          <p className="crm-custom__note" data-wide="">
            {made.names.length
              ? `${lead} leads ${made.names.join(', ')}. Each may use only its own part of your LiferOS, and ${lead} can look at all of it and arrange the team.`
              : `${lead} can look at what you allowed and give its agents what each needs.`}
          </p>
          {made.problem && <p className="crm-custom__problem" data-wide="">Not everything worked: {made.problem} Settings → AI connections shows it, with Try again.</p>}
        </>
      ) : (
        <>
          <FormField label="What is it for?" wide>
            <SegmentedControl
              ariaLabel="What the organization is for"
              value={purpose}
              onChange={choosePurpose}
              options={[
                { value: 'business', label: 'A business' },
                { value: 'personal', label: 'My personal life' },
              ]}
            />
          </FormField>
          <div className="crm-form__field" data-wide="">
            <span className="crm-form__label">What it helps with</span>
            <div className="crm-conn__areas">
              {PARTS.map((part) => {
                const on = picked.has(part.id);
                const specialist = specialistOf(part.id);
                return (
                  <section key={part.id} className="crm-conn__area" data-off={on ? undefined : ''} aria-label={part.label}>
                    <div className="crm-conn__area-head">
                      <label className="crm-custom__check crm-conn__area-name">
                        <input type="checkbox" checked={on} onChange={(e) => toggle(part.id, e.target.checked)} disabled={busy} />
                        {part.label}
                      </label>
                      {on && (
                        <SegmentedControl
                          size="small"
                          ariaLabel={`${part.label}: how far`}
                          value={levelOf(part)}
                          onChange={(level) => setLevels((now) => ({ ...now, [part.id]: level }))}
                          options={LEVELS.map((l) => ({ value: l, label: LEVEL_LABELS[l] }))}
                        />
                      )}
                    </div>
                    <p className="crm-custom__note" data-wide="">
                      {part.says}
                      {on ? ` ${LEVEL_SAYS[levelOf(part)]}` : ''}
                    </p>
                    {on && specialist && (
                      <label className="crm-custom__check crm-conn__specialist">
                        <input
                          type="checkbox"
                          checked={team.has(specialist.kind)}
                          disabled={busy}
                          onChange={(e) =>
                            setTeam((now) => {
                              const next = new Set(now);
                              if (e.target.checked) next.add(specialist.kind);
                              else next.delete(specialist.kind);
                              return next;
                            })
                          }
                        />
                        <span>
                          <Bot size={13} aria-hidden="true" /> <strong>{specialist.name}</strong>: {specialist.says}
                        </span>
                      </label>
                    )}
                  </section>
                );
              })}
            </div>
          </div>
          <p className="crm-custom__note" data-wide="">It may use all your CRM spaces and mailboxes; narrow them in Settings → AI connections. It never sees your keys or passwords.</p>
          {busy && (
            <p className="crm-custom__note" data-wide="" role="status">
              <Loader2 size={13} className="spin" /> Adding the specialists and connecting each to your LiferOS. This takes a few seconds each.
            </p>
          )}
          {problem && <p className="crm-custom__problem" data-wide="">{problem}</p>}
        </>
      )}
    </CrmDialog>
  );
};

/**
 * Listens for Paperclip's onboarding asking LiferOS to set an organization up, and shows the dialog. The onboarding
 * waits until it's finished or skipped (or this goes away).
 */
export const OrganizationSetupHost: React.FC = () => {
  const [request, setRequest] = useState<OrganizationSetupRequest | null>(null);
  const pending = useRef<OrganizationSetupRequest | null>(null);
  useEffect(() => {
    const onSetup = (event: Event) => {
      const detail = (event as CustomEvent<OrganizationSetupRequest>).detail;
      if (!detail?.companyId || typeof detail.done !== 'function') return;
      event.preventDefault();
      // The board in fullscreen would hide LiferOS's dialog.
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      pending.current?.done();
      pending.current = detail;
      setRequest(detail);
    };
    window.addEventListener('liferos:organization-setup', onSetup);
    return () => {
      window.removeEventListener('liferos:organization-setup', onSetup);
      // Never leave the onboarding waiting.
      pending.current?.done();
      pending.current = null;
    };
  }, []);
  if (!request) return null;
  return (
    <OrganizationSetupDialog
      request={request}
      onFinish={() => {
        request.done();
        pending.current = null;
        setRequest(null);
      }}
    />
  );
};
