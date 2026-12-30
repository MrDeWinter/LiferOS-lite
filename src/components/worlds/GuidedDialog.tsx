import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Wand2 } from 'lucide-react';
import { CrmDialog, DialogButtons } from '../crm/forms';
import { addWorldHelper, businessStatus, createBusinessTask, readBusinessTask, resultBlock, type BusinessStatus } from '../../lib/business';
import { startBusiness } from '../../lib/chat/agents';
import { isWebEdition } from '../../lib/edition';
import { getSettings } from '../../lib/settings';
import { startDictation, type Dictation } from '../../lib/worlds/dictation';
import { answersAsSections, guidedBrief, guideFor, sectionsFrom, sectionsHtml, type Guide } from '../../lib/worlds/guided';
import { typeLine, type Card } from '../../lib/worlds/model';
import type { OpenWorld } from '../../lib/worlds/useWorld';

/**
 * A guided card: questions for the card's kind, answered by typing or speaking; the person's Worldbuilding
 * helper in The Business sorts their words into the card's sections without adding anything, or the answers go in as
 * they are. The answers are kept on this device until the card is filled in, so leaving halfway loses nothing; after
 * it's filled in, Back to the questions puts the card back as it was with the answers still there.
 */

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const ANSWERS = (cardId: string) => `liferos.worlds.guided.v1.${cardId}`;
const BEFORE = (cardId: string) => `liferos.worlds.guided.before.v1.${cardId}`;
const HELPER = (personId: string) => `liferos.worlds.helper.v1.${personId}`;

type Helper = { id: string; companyId: string; name: string };
const helperOf = (personId: string): Helper | null => {
  try {
    const h = JSON.parse(localStorage.getItem(HELPER(personId)) ?? 'null') as Helper | null;
    return h?.id && h.companyId ? h : null;
  } catch {
    return null;
  }
};

/** What the card was before its answers went in (for Back to the questions), this session. */
export const guidedBefore = (cardId: string): string | null => sessionStorage.getItem(BEFORE(cardId));

export const GuidedDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld; card: Card; personId: string; onApply: (html: string) => void }> = ({ open, onOpenChange, ow, card, personId, onApply }) => {
  const guide: Guide = guideFor(typeLine(ow.world.types, card.typeId).map((t) => t.name));
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [listening, setListening] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const [helper, setHelper] = useState<Helper | null>(null);
  const [status, setStatus] = useState<BusinessStatus | null>(null);
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState<{ heading: string; text: string }[] | null>(null);
  const dictation = useRef<Dictation | null>(null);

  useEffect(() => {
    if (!open) return;
    try {
      setAnswers(JSON.parse(localStorage.getItem(ANSWERS(card.id)) ?? '{}') as Record<string, string>);
    } catch {
      setAnswers({});
    }
    setHelper(helperOf(personId));
    setResult(null);
    setSaid('');
    setBusy('');
    if (!isWebEdition) void businessStatus().then(setStatus).catch(() => setStatus(null));
    return () => dictation.current?.stop();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const answer = (id: string, text: string) => {
    const next = { ...answers, [id]: text };
    setAnswers(next);
    try {
      localStorage.setItem(ANSWERS(card.id), JSON.stringify(next));
    } catch {
      // full storage: kept until the dialog closes
    }
  };
  const latest = useRef(answers);
  latest.current = answers;

  const listen = async (id: string) => {
    if (listening) {
      dictation.current?.stop();
      if (listening === id) return;
    }
    try {
      dictation.current = await startDictation(
        (text) => {
          const was = latest.current[id] ?? '';
          answer(id, was ? `${was.replace(/\s+$/, '')} ${text}` : text);
        },
        (state, words) => {
          setListening(state === 'idle' ? null : id);
          setSaid(words ?? (state === 'listening' ? 'Listening… press the square to stop.' : ''));
        },
      );
    } catch (e) {
      setSaid(errorText(e));
    }
  };

  const any = guide.questions.some((x) => answers[x.id]?.trim());
  const put = (sections: { heading: string; text: string }[]) => {
    sessionStorage.setItem(BEFORE(card.id), card.html);
    onApply(sectionsHtml(sections));
    try {
      localStorage.removeItem(ANSWERS(card.id));
      localStorage.setItem(`${ANSWERS(card.id)}.last`, JSON.stringify(answers));
    } catch {
      // nothing kept
    }
    onOpenChange(false);
  };

  const sort = async () => {
    if (!helper) return;
    setBusy('Asking ' + helper.name + '…');
    setResult(null);
    try {
      let s = await businessStatus(helper.companyId).catch(() => null);
      if (!s?.running) {
        setBusy('Starting The Business…');
        await startBusiness().catch(() => undefined);
        for (let i = 0; i < 90 && !s?.running; i += 1) {
          await new Promise((r) => setTimeout(r, 2000));
          s = await businessStatus(helper.companyId).catch(() => null);
        }
        if (!s?.running) throw new Error('The Business didn’t start. Try again in a moment, or put your answers in as they are.');
      }
      const type = typeLine(ow.world.types, card.typeId)[0]?.name ?? 'card';
      const task = await createBusinessTask(helper.companyId, helper.id, guidedBrief({ card: card.name, type, world: ow.world.name, guide, answers }));
      setBusy(`${helper.name} is sorting your words…`);
      const started = Date.now();
      while (Date.now() - started < 180_000) {
        await new Promise((r) => setTimeout(r, 1500));
        const t = await readBusinessTask(task.issueId).catch(() => null);
        if (!t) throw new Error('The task was deleted in The Business.');
        for (const c of t.comments) {
          const data = resultBlock(c);
          if (data) {
            const sections = sectionsFrom(data);
            if (sections.length) {
              setBusy('');
              return setResult(sections);
            }
          }
        }
        if (t.status === 'cancelled') throw new Error('The task was stopped in The Business.');
      }
      throw new Error(`${helper.name} didn’t answer within three minutes. Try again, or put your answers in as they are.`);
    } catch (e) {
      setBusy('');
      setSaid(errorText(e));
    }
  };

  const choose = (h: Helper | null) => {
    setHelper(h);
    try {
      if (h) localStorage.setItem(HELPER(personId), JSON.stringify(h));
      else localStorage.removeItem(HELPER(personId));
    } catch {
      // not kept
    }
  };

  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) dictation.current?.stop();
        if (!busy) onOpenChange(o);
      }}
      title={result ? `${card.name}, sorted` : `Tell me about ${card.name}`}
      description={result ? 'Your words, sorted into the card’s sections. Nothing was added: check it, then put it in the card.' : 'Answer what you like, typing or speaking; leave the rest. Your answers are kept on this device until the card is filled in.'}
      width={680}
      onSubmit={() => (result ? put(result) : helper ? void sort() : put(answersAsSections(guide, answers)))}
      footer={
        <div className="world-map__row" style={{ justifyContent: 'flex-end' }}>
          {!result && helper && any && (
            <button type="button" className="btn-modern-ghost" disabled={!!busy} onClick={() => put(answersAsSections(guide, answers))}>
              Put my answers in as they are
            </button>
          )}
          {result && (
            <button type="button" className="btn-modern-ghost" onClick={() => setResult(null)}>
              Back to my answers
            </button>
          )}
          <DialogButtons onCancel={() => onOpenChange(false)} submitLabel={result ? 'Put it in the card' : busy || (helper ? `Sort it with ${helper.name}` : 'Put my answers in')} disabled={!any || !!busy} />
        </div>
      }
    >
      {result ? (
        <div className="world-guided__result" data-wide="">
          {result.map((s) => (
            <section key={s.heading}>
              <h4>{s.heading}</h4>
              {s.text.split(/\n{2,}/).map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </section>
          ))}
        </div>
      ) : (
        <div className="world-guided" data-wide="">
          {guide.questions.map((x) => (
            <label key={x.id} className="world-guided__q">
              <span>
                {x.ask}
                {x.hint && <small className="t-footnote"> {x.hint}</small>}
              </span>
              <span className="world-guided__answer">
                <textarea className="crm-input" rows={2} value={answers[x.id] ?? ''} onChange={(e) => answer(x.id, e.target.value)} aria-label={x.ask} />
                <button type="button" className="icon-btn" aria-label={listening === x.id ? 'Stop listening' : 'Say it'} aria-pressed={listening === x.id} title={listening === x.id ? 'Stop' : 'Say it'} onClick={() => void listen(x.id)}>
                  {listening === x.id ? <Square size={13} /> : <Mic size={13} />}
                </button>
              </span>
            </label>
          ))}
          <div className="world-guided__who">
            <Wand2 size={13} aria-hidden="true" />
            <span className="t-footnote">Who sorts your words:</span>
            <select
              className="world-plain-select"
              aria-label="Who sorts your words"
              value={helper?.id ?? ''}
              onChange={(e) => {
                const a = [...(status?.agents ?? []), ...(status?.worldHelper ? [status.worldHelper] : [])].find((x) => x.id === e.target.value);
                choose(a && status?.companyId ? { id: a.id, companyId: status.companyId, name: a.name } : null);
              }}
            >
              <option value="">Nobody: my answers go in as they are</option>
              {helper && !status && <option value={helper.id}>{helper.name}</option>}
              {status?.worldHelper && <option value={status.worldHelper.id}>{status.worldHelper.name} (LiferOS’s)</option>}
              {(status?.agents ?? [])
                .filter((a) => a.id !== status?.worldHelper?.id)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
            {status?.running && status.companyId && !status.worldHelper && (
              <button
                type="button"
                className="btn-modern-ghost"
                onClick={async () => {
                  const key = getSettings().openRouterKey;
                  if (!key) return setSaid('LiferOS’s helper answers through OpenRouter: add your key in Settings → Keys & connections first, or pick one of your agents.');
                  try {
                    const made = await addWorldHelper(status.companyId!, key);
                    choose({ id: made.agentId, companyId: status.companyId!, name: 'Worldbuilding helper' });
                    setStatus(await businessStatus().catch(() => status));
                  } catch (e) {
                    setSaid(errorText(e));
                  }
                }}
              >
                Add LiferOS’s Worldbuilding helper
              </button>
            )}
          </div>
          {isWebEdition && <p className="t-footnote">Sorting goes through The Business on your computer; here your answers go in as they are.</p>}
        </div>
      )}
      {(said || busy) && (
        <p className="t-footnote" role="status">
          {busy || said}
        </p>
      )}
    </CrmDialog>
  );
};
