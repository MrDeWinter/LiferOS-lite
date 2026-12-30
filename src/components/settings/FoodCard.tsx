import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, KeyRound, Utensils } from 'lucide-react';
import { useSettings, openSettings } from '../../lib/settings';
import { addFoodReader, businessStatus, connectionName, setFastAgentModel, type BusinessStatus } from '../../lib/business';
import { READING_MODELS, readingModelOf, setReader, useReader, type ReadingModel } from '../../lib/food/reader';
import { SegmentedControl } from '../ui/SegmentedControl';
import { OFF_CREDIT } from '../../lib/food/barcode';

const GLOW = 'linear-gradient(145deg, #22c55e, #0ea5e9)';

/**
 * Settings → The Temple → Food: photo reading through The Business. LiferOS's Food reader is an agent on its
 * fast chat adapter (one vision call through OpenRouter, with the person's key kept as a secret in The Business). With
 * the computer off, photos wait on the phone until it's back.
 */
export const FoodCard: React.FC<{ personId: string }> = ({ personId }) => {
  const key = useSettings().openRouterKey;
  const reader = useReader(personId);
  const [status, setStatus] = useState<BusinessStatus | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => setStatus(await businessStatus(reader.agent?.companyId)), [reader.agent?.companyId]);
  useEffect(() => {
    void load();
  }, [load]);
  // The Food reader that's there reads for the person unless they chose another.
  useEffect(() => {
    const there = status?.foodReader;
    if (there && status?.companyId && reader.agent?.id !== there.id) setReader(personId, { agent: { id: there.id, companyId: status.companyId, name: there.name } });
  }, [status, reader.agent?.id, personId]);

  const add = async () => {
    if (!status?.companyId || !key) return;
    setBusy(true);
    setProblem(null);
    setNote(null);
    try {
      const made = await addFoodReader(status.companyId, key);
      setReader(personId, { agent: { id: made.agentId, companyId: status.companyId, name: status.foodReader?.name ?? 'Food reader' } });
      setNote(made.created ? 'The Food reader is in The Business now. Take a photo of your next meal.' : 'It has your current OpenRouter key now.');
      await load();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const choose = async (value: ReadingModel) => {
    const pick = READING_MODELS.find((m) => m.value === value);
    if (!status?.companyId || !pick || busy) return;
    setBusy(true);
    setProblem(null);
    setNote(null);
    try {
      await setFastAgentModel(status.companyId, 'food-reader', pick.model);
      setNote(`It reads with ${pick.name} from your next photo.`);
      await load();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const there = status?.foodReader ?? null;
  const reading = readingModelOf(there?.model);
  return (
    <section className="settings-card" aria-label="Food">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: GLOW }}>
          <Utensils size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">Food</div>
          <div className="t-footnote">Reading meals from a photo or a line of words, for the Temple’s food log.</div>
        </div>
      </div>
      <ul className="phone-points">
        <li>A photo goes to your Food reader in The Business, which asks a vision model once (with your OpenRouter key) and answers with each thing’s amount, calories, protein, carbs and fat. You check it before it’s saved.</li>
        <li>Photos aren’t kept online: a small copy stays on your phone for your diary. With your computer off, a photo waits on the phone and is read when the computer is back.</li>
        <li>It reads better with your own meals beside it: each photo also carries your last dozen different meals as you saved them (names and numbers, no photos), so the same food comes out the same way. Correcting a reading before you save it teaches the next one.</li>
        <li>{OFF_CREDIT} Only the barcode is sent.</li>
      </ul>
      {status === undefined ? (
        <span className="settings-note">Looking for The Business…</span>
      ) : !status?.running || !status.companyId ? (
        <span className="settings-note">The Business runs in the LiferOS desktop app. Open it there to set up photo reading.</span>
      ) : (
        <>
          {there ? (
            <span className="settings-note" data-tone="ok">
              <CheckCircle2 size={12} /> {there.name} reads your meals, with {connectionName(there)}. Change its model or instructions there (The Company → {there.name}).
            </span>
          ) : (
            <span className="settings-note">The Food reader answers in a few seconds (Claude Haiku 5.5 through OpenRouter, a fraction of a cent a photo). Once it’s added, you can have it read more carefully.</span>
          )}
          {there && (
            <div className="settings-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
              <span className="t-subheadline">How carefully it reads</span>
              <SegmentedControl<ReadingModel | 'own'>
                ariaLabel="How carefully the Food reader reads"
                size="small"
                value={reading?.value ?? 'own'}
                onChange={(value) => value !== 'own' && void choose(value)}
                options={READING_MODELS.map((m) => ({ value: m.value, label: m.label, title: `${m.name}, ${m.cost}` }))}
              />
              <span className="t-footnote">
                {reading
                  ? `${reading.name}, ${reading.cost} through your OpenRouter account. ${reading.says}`
                  : `It reads with ${there.model ?? 'a model'} set in The Business. Pick one here to use LiferOS's choice again.`}
              </span>
            </div>
          )}
          {key ? (
            <div className="settings-row" style={{ justifyContent: 'flex-start' }}>
              <button type="button" className={there ? 'btn-modern-ghost' : 'btn-modern-secondary'} disabled={busy} onClick={() => void add()}>
                {there ? (
                  <>
                    <KeyRound size={13} /> {busy ? 'Giving it your key…' : 'Give it my current OpenRouter key'}
                  </>
                ) : busy ? (
                  'Adding the Food reader…'
                ) : (
                  'Add the Food reader to The Business'
                )}
              </button>
            </div>
          ) : (
            <span className="settings-note">
              <KeyRound size={12} /> It reads with your OpenRouter key, kept as a secret in The Business.{' '}
              <button type="button" className="settings-link" onClick={() => openSettings('api')}>
                Add a key in Keys &amp; connections
              </button>
            </span>
          )}
        </>
      )}
      {note && (
        <span className="settings-note" data-tone="ok">
          <CheckCircle2 size={12} /> {note}
        </span>
      )}
      {problem && (
        <span className="settings-note" data-tone="error">
          <AlertTriangle size={12} /> {problem}
        </span>
      )}
    </section>
  );
};
