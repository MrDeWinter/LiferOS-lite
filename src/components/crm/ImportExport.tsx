import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import type { CrmRecord, CrmRecordType } from '../../types/crm';
import { canCustomiseSpace, importRecords, saveSpaceList, useCrmState } from '../../lib/crm/store';
import { RECORD_TYPES, fieldOf, recordTitle } from '../../lib/crm/schema';
import { displayValue, rawValue } from '../../lib/crm/display';
import { CITY, COUNTRY, FULL_NAME, allExportFields, csvBlob, csvRows, downloadBlob, excelBlob, exportTable, guessMapping, importTargets, planImport, readTable, type ImportOptions, type Table } from '../../lib/crm/importExport';
import { SegmentedControl } from '../ui/SegmentedControl';
import { CrmDialog, FormField } from './forms';
import { useCrm } from './CrmContext';
import './customise.css';

/**
 * Export (a list's records as a CSV or Excel file) and Import (records from
 * one), from a list's menu. lib/crm/importExport.ts does the reading, the
 * matching and the turning of values into fields.
 */

const today = () => new Date().toISOString().slice(0, 10);

export const ExportDialog: React.FC<{ type: CrmRecordType; records: CrmRecord[]; selected?: boolean; columns: string[]; onClose: () => void }> = ({ type, records, selected, columns, onClose }) => {
  const { space, ctx } = useCrm();
  const [which, setWhich] = useState<'shown' | 'all'>('shown');
  const [format, setFormat] = useState<'xlsx' | 'csv'>('xlsx');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const def = RECORD_TYPES[type];
  const fields = which === 'all' ? allExportFields(space, type) : columns.map((k) => fieldOf(type, k, space)).filter((f): f is NonNullable<typeof f> => Boolean(f));

  const run = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const table = exportTable(records, fields, type, ctx);
      const name = `${def.pluralLabel.toLowerCase()}-${today()}.${format}`;
      downloadBlob(format === 'csv' ? csvBlob(csvRows(table)) : await excelBlob(table), name);
      onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <CrmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Export ${records.length} ${records.length === 1 ? def.label.toLowerCase() : def.pluralLabel.toLowerCase()}`}
      description={selected ? 'The ones you selected.' : 'The ones in this list as it’s filtered now.'}
      onSubmit={() => void run()}
      width={480}
      footer={
        <>
          <button type="button" className="btn-modern-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-modern-primary" disabled={busy || records.length === 0}>
            <Download size={14} /> {busy ? 'Exporting…' : 'Export'}
          </button>
        </>
      }
    >
      <FormField label="Fields" wide>
        <SegmentedControl
          ariaLabel="Fields"
          value={which}
          onChange={(v) => setWhich(v as 'shown' | 'all')}
          options={[
            { value: 'shown', label: `The ${columns.length} columns shown` },
            { value: 'all', label: 'Every field' },
          ]}
        />
      </FormField>
      <FormField label="File" wide>
        <SegmentedControl
          ariaLabel="File"
          value={format}
          onChange={(v) => setFormat(v as 'xlsx' | 'csv')}
          options={[
            { value: 'xlsx', label: 'Excel' },
            { value: 'csv', label: 'CSV' },
          ]}
        />
      </FormField>
      {problem && (
        <p className="crm-custom__problem" role="alert">
          {problem}
        </p>
      )}
    </CrmDialog>
  );
};

// ---- Import --------------------------------------------------------------------------

type Done = { added: number; updated: number; companies: number; skipped: { line: number; why: string }[] };

export const ImportDialog: React.FC<{ type: CrmRecordType; onClose: () => void }> = ({ type, onClose }) => {
  const { space, personId, people, ctx } = useCrm();
  const crm = useCrmState();
  const def = RECORD_TYPES[type];
  const word = def.pluralLabel.toLowerCase();
  const [table, setTable] = useState<Table | null>(null);
  const [mapping, setMapping] = useState<string[]>([]);
  const [options, setOptions] = useState<ImportOptions>({ duplicates: 'skip', addCompanies: true });
  const [byRules, setByRules] = useState(true);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  const targets = useMemo(() => importTargets(space, type), [space, type]);
  const hasRules = (space.assignmentRules ?? []).some((r) => r.on && r.type === type);
  const linksCompanies = mapping.some((key) => key && fieldOf(type, key, space)?.linkTo === 'organization');

  const plan = useMemo(
    () => (table ? planImport(crm, space, personId, type, table, mapping, options, people) : null),
    [table, crm, space, personId, type, mapping, options, people],
  );
  const problems = plan ? plan.rows.flatMap((r) => r.problems.map((p) => `Line ${r.line}: ${p}`)) : [];
  const skippedWhy = plan
    ? Object.entries(plan.rows.filter((r) => !r.record && r.skipped).reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.skipped!]: (acc[r.skipped!] ?? 0) + 1 }), {}))
    : [];

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setProblem(null);
    try {
      const read = await readTable(file);
      setTable(read);
      setMapping(guessMapping(read.headers, targets, type));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The file couldn’t be read.');
    } finally {
      setReading(false);
    }
  };

  const run = () => {
    if (!plan || !table) return;
    // Companies the file named go in first, so its people and deals can join them.
    const companies = plan.companies.length ? importRecords(personId, space.id, plan.companies, [], people, { byRules: false }).added : 0;
    const created = plan.rows.filter((r) => r.record && !r.existing).map((r) => r.record!);
    const updated = plan.rows.filter((r) => r.record && r.existing).map((r) => r.record!);
    const result = importRecords(personId, space.id, created, updated, people, { byRules });
    // New sources and industries join the space's lists (when this person may change them).
    if (canCustomiseSpace(space, personId)) {
      for (const list of ['sources', 'industries', 'lostReasons'] as const) {
        const values = plan.newInLists.filter((n) => n.list === list).map((n) => n.value);
        if (values.length) saveSpaceList(personId, space.id, list, [...space[list], ...values]);
      }
    }
    setDone({ added: result.added, updated: result.changed, companies, skipped: plan.rows.filter((r) => !r.record).map((r) => ({ line: r.line, why: r.skipped ?? 'Skipped' })) });
  };

  const downloadSkipped = () => {
    if (!table || !done) return;
    const lines = new Map(done.skipped.map((s) => [s.line, s.why]));
    const rows = [[...table.headers, 'Why it was skipped'], ...table.rows.flatMap((row, i) => (lines.has(i + 2) ? [[...row.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : c === null ? '' : String(c))), lines.get(i + 2)!]] : []))];
    downloadBlob(csvBlob(rows), `${word}-skipped-${today()}.csv`);
  };

  // ---- Done
  if (done) {
    return (
      <CrmDialog
        open
        onOpenChange={(open) => !open && onClose()}
        title="Imported"
        width={520}
        footer={
          <button type="button" className="btn-modern-primary" onClick={onClose}>
            Done
          </button>
        }
      >
        <div className="crm-import__done" data-wide="">
          <CheckCircle2 size={18} aria-hidden="true" />
          <p>
            {done.added} {done.added === 1 ? def.label.toLowerCase() : word} added{done.updated ? `, ${done.updated} filled in from the file` : ''}
            {done.companies ? `, and ${done.companies} new ${done.companies === 1 ? 'organization' : 'organizations'}` : ''}.
          </p>
        </div>
        {done.skipped.length > 0 && (
          <div className="crm-import__skipped" data-wide="">
            <p>
              {done.skipped.length} {done.skipped.length === 1 ? 'row was' : 'rows were'} skipped.
            </p>
            <button type="button" className="btn-modern-secondary" onClick={downloadSkipped}>
              <Download size={13} /> Download them, with why
            </button>
          </div>
        )}
      </CrmDialog>
    );
  }

  // ---- Choosing a file
  if (!table || !plan) {
    return (
      <CrmDialog
        open
        onOpenChange={(open) => !open && onClose()}
        title={`Import ${word}`}
        description={`From a CSV or Excel file whose first row names the columns (up to 5,000 ${word} at a time).`}
        width={520}
        footer={
          <button type="button" className="btn-modern-secondary" onClick={onClose}>
            Cancel
          </button>
        }
      >
        <button
          type="button"
          className="crm-import__drop"
          data-wide=""
          onClick={() => pick.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void choose(e.dataTransfer.files[0]);
          }}
          disabled={reading}
        >
          <FileSpreadsheet size={22} aria-hidden="true" />
          <span>{reading ? 'Reading the file…' : 'Choose a file, or drop it here'}</span>
          <span className="crm-custom__note">.xlsx or .csv</span>
        </button>
        <input ref={pick} type="file" accept=".csv,.tsv,.txt,.xlsx,.xlsm,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => void choose(e.target.files?.[0])} />
        {problem && (
          <p className="crm-custom__problem" role="alert" data-wide="">
            {problem}
          </p>
        )}
      </CrmDialog>
    );
  }

  // ---- Matching columns, and what will happen
  const firstValue = (col: number) => {
    const cell = table.rows.find((r) => r[col] !== null && String(r[col] ?? '').trim() !== '')?.[col];
    return cell instanceof Date ? cell.toISOString().slice(0, 10) : cell === undefined || cell === null ? '' : String(cell);
  };
  const preview = plan.rows.filter((r) => r.record).slice(0, 5);
  // The first few fields the file fills (the name is the first column already; a city and a country are one place).
  const shownFields = [...new Set(mapping.filter((k) => k && k !== FULL_NAME).map((k) => (k === CITY || k === COUNTRY ? 'location' : k)))].slice(0, 3);
  // What a record will hold, as LiferOS shows it (a value that can't be used isn't in it).
  const newCompanies = new Map(plan.companies.map((o) => [o.id, o]));
  const shown = (record: CrmRecord, key: string): string => {
    const field = fieldOf(type, key, space);
    if (!field) return '';
    const value = rawValue(record, key);
    if (field.kind === 'link' && typeof value === 'string' && newCompanies.has(value)) return newCompanies.get(value)!.name;
    return displayValue(field, value, type, ctx);
  };

  return (
    <CrmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Import ${word} from ${table.name}`}
      description={`${table.rows.length} ${table.rows.length === 1 ? 'row' : 'rows'}${table.truncated ? ' (the first 5,000)' : ''}. Check which field each column fills in.`}
      onSubmit={run}
      width={760}
      footer={
        <>
          <button type="button" className="btn-modern-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-modern-primary" disabled={plan.added + plan.updated === 0}>
            <Upload size={14} /> {plan.updated ? `Add ${plan.added}, fill in ${plan.updated}` : `Add ${plan.added} ${plan.added === 1 ? def.label.toLowerCase() : word}`}
          </button>
        </>
      }
    >
      <div className="crm-import__map" data-wide="">
        <table>
          <thead>
            <tr>
              <th>Column</th>
              <th>For example</th>
              <th>Fills in</th>
            </tr>
          </thead>
          <tbody>
            {table.headers.map((header, col) => (
              <tr key={`${col}-${header}`}>
                <td>{header}</td>
                <td className="crm-import__example">{firstValue(col)}</td>
                <td>
                  <select
                    className="crm-input crm-select"
                    value={mapping[col] ?? ''}
                    onChange={(e) => setMapping((m) => table.headers.map((_, k) => (k === col ? e.target.value : m[k] === e.target.value && e.target.value ? '' : m[k] ?? '')))}
                    aria-label={`What “${header}” fills in`}
                  >
                    <option value="">Leave it out</option>
                    {targets.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <FormField label={`${type === 'organization' ? 'Organizations' : type === 'lead' || type === 'contact' ? 'People' : def.pluralLabel} already in this space`} wide>
        <SegmentedControl
          ariaLabel="Already in this space"
          value={options.duplicates}
          onChange={(v) => setOptions({ ...options, duplicates: v as ImportOptions['duplicates'] })}
          options={[
            { value: 'skip', label: 'Leave them as they are' },
            { value: 'update', label: 'Fill them in from the file' },
          ]}
        />
      </FormField>
      {linksCompanies && (
        <label className="crm-custom__check" data-wide="">
          <input type="checkbox" checked={options.addCompanies} onChange={(e) => setOptions({ ...options, addCompanies: e.target.checked })} />
          Add the companies that aren’t in this space yet{plan.companies.length ? ` (${plan.companies.length})` : ''}
        </label>
      )}
      {hasRules && (
        <label className="crm-custom__check" data-wide="">
          <input type="checkbox" checked={byRules} onChange={(e) => setByRules(e.target.checked)} />
          Give the new ones to people by this space’s assignment rules
        </label>
      )}
      <div className="crm-import__summary" data-wide="" aria-live="polite">
        <strong>{plan.added}</strong> to add · <strong>{plan.updated}</strong> to fill in · <strong>{plan.skipped}</strong> skipped
        {skippedWhy.length > 0 && <span className="crm-custom__note"> ({skippedWhy.map(([why, n]) => `${why}: ${n}`).join('; ')})</span>}
      </div>
      {preview.length > 0 && (
        <div className="crm-import__preview" data-wide="">
          <table>
            <thead>
              <tr>
                <th>{def.label}</th>
                {shownFields.map((key) => (
                  <th key={key}>{fieldOf(type, key, space)?.label ?? key}</th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {preview.map((row) => (
                <tr key={row.line}>
                  <td>{recordTitle(row.record!)}</td>
                  {shownFields.map((key) => (
                    <td key={key}>{shown(row.record!, key)}</td>
                  ))}
                  <td className="crm-custom__note">{row.existing ? 'fills in' : 'new'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {problems.length > 0 && (
        <div className="crm-import__problems" data-wide="">
          <p>
            <AlertTriangle size={13} aria-hidden="true" /> {problems.length} {problems.length === 1 ? 'value' : 'values'} can’t be used (the rest of {problems.length === 1 ? 'its row' : 'their rows'} still is):
          </p>
          <ul>
            {problems.slice(0, 8).map((p) => (
              <li key={p}>{p}</li>
            ))}
            {problems.length > 8 && <li>and {problems.length - 8} more</li>}
          </ul>
        </div>
      )}
    </CrmDialog>
  );
};
