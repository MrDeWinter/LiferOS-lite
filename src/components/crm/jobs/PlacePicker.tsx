import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Globe2, Search, X } from 'lucide-react';
import { COUNTRIES, REGIONS, countryName, loadCountries, type CountryOption } from '../../../lib/jobs/freehire';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover';

/**
 * Where to look: regions (Europe, anywhere in the world…) and any of the
 * countries freehire has jobs in, searchable, with how many jobs each has.
 * Several choices widen the search: "Europe or the United Kingdom".
 */

interface PlacePickerProps {
  regions: string[];
  countries: string[];
  onChange: (next: { regions: string[]; countries: string[] }) => void;
  /** "control" for toolbars, "field" for forms. */
  look?: 'control' | 'field';
  disabled?: boolean;
}

export function placeSummary(regions: string[], countries: string[]): string {
  const names = [...regions.map((r) => REGIONS.find((x) => x.value === r)?.label ?? r), ...countries.map(countryName)];
  if (names.length === 0) return 'Anywhere';
  if (names.length <= 2) return names.join(' or ');
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

export function useCountries(): CountryOption[] {
  const [list, setList] = useState<CountryOption[]>(() => [...COUNTRIES].sort((a, b) => a.label.localeCompare(b.label)));
  useEffect(() => {
    let alive = true;
    loadCountries().then((l) => alive && l.length && setList(l));
    return () => {
      alive = false;
    };
  }, []);
  return list;
}

export function PlacePicker({ regions, countries, onChange, look = 'control', disabled }: PlacePickerProps) {
  const all = useCountries();
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const shownCountries = useMemo(() => all.filter((c) => !needle || c.label.toLowerCase().includes(needle) || c.value === needle), [all, needle]);
  const shownRegions = REGIONS.filter((r) => !needle || r.label.toLowerCase().includes(needle));
  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  const active = regions.length + countries.length > 0;

  return (
    <Popover>
      <PopoverTrigger
        disabled={disabled}
        render={<button type="button" className={look === 'control' ? 'crm-control job-place__trigger' : 'crm-input job-place__field'} data-active={look === 'control' && active ? '' : undefined} />}
      >
        <Globe2 size={13} aria-hidden="true" />
        <span className="job-place__summary">{placeSummary(regions, countries)}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="start" className="crm-popover job-place" style={{ width: 340 }}>
        <label className="crm-search job-place__search">
          <Search size={13} aria-hidden="true" />
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a region or country" aria-label="Find a region or country" />
          {query && (
            <button type="button" className="crm-search__clear" onClick={() => setQuery('')} aria-label="Clear">
              <X size={12} />
            </button>
          )}
        </label>
        <div className="job-place__lists" role="group" aria-label="Places">
          {shownRegions.length > 0 && (
            <>
              <span className="job-place__heading">Regions</span>
              {shownRegions.map((r) => (
                <button key={r.value} type="button" className="job-place__option" aria-pressed={regions.includes(r.value)} onClick={() => onChange({ regions: toggle(regions, r.value), countries })}>
                  <span className="job-place__check">{regions.includes(r.value) && <Check size={12} />}</span>
                  {r.label}
                  {r.value === 'global' && <span className="job-place__hint">remote jobs open to everyone</span>}
                </button>
              ))}
            </>
          )}
          {shownCountries.length > 0 && (
            <>
              <span className="job-place__heading">Countries</span>
              {shownCountries.map((c) => (
                <button key={c.value} type="button" className="job-place__option" aria-pressed={countries.includes(c.value)} onClick={() => onChange({ regions, countries: toggle(countries, c.value) })}>
                  <span className="job-place__check">{countries.includes(c.value) && <Check size={12} />}</span>
                  {c.label}
                  {c.jobs !== undefined && <span className="job-place__count">{c.jobs.toLocaleString()}</span>}
                </button>
              ))}
            </>
          )}
          {shownRegions.length === 0 && shownCountries.length === 0 && <p className="job-note" style={{ padding: '0.5rem' }}>No place by that name.</p>}
        </div>
        <footer className="job-place__foot">
          <span>Several places widen the search.</span>
          {active && (
            <button type="button" className="btn-modern-ghost" onClick={() => onChange({ regions: [], countries: [] })}>
              Anywhere
            </button>
          )}
        </footer>
      </PopoverContent>
    </Popover>
  );
}
