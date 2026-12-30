import type { CvResume } from '../../types/crm';
import { parseCsv } from '../csv';
import { readDate } from './cvDates';
import { cleanResume } from './resume';

/**
 * A CV in parts from the person's own LinkedIn data: the archive LinkedIn makes for them (Settings & Privacy →
 * Data privacy → Get a copy of your data), whose CSV files hold their profile, jobs, education, skills and more.
 * LiferOS never reads LinkedIn profiles itself (that breaks LinkedIn's terms); it reads only the files the
 * person downloaded and chose. Pure: the files come in as text.
 */

export interface NamedText {
  name: string;
  text: string;
}

/** The files LiferOS reads from the archive, and what each holds. */
export const LINKEDIN_FILES = ['Profile.csv', 'Positions.csv', 'Education.csv', 'Skills.csv', 'Languages.csv', 'Certifications.csv', 'Projects.csv', 'Honors.csv', 'Publications.csv', 'Volunteering.csv', 'Email Addresses.csv', 'PhoneNumbers.csv'];

const base = (name: string) => name.split(/[\\/]/).pop()!.toLowerCase();

/** A CSV's rows as objects by column name. LinkedIn puts notes above some files' headers: the header is found by its columns. */
function rowsOf(file: NamedText | undefined, mustHave: string): Record<string, string>[] {
  if (!file) return [];
  const lines = file.text.replace(/^﻿/, '').split(/\r?\n/);
  const at = lines.findIndex((l) => l.toLowerCase().includes(mustHave.toLowerCase()));
  if (at < 0) return [];
  const rows = parseCsv(lines.slice(at).join('\n'));
  const [header, ...rest] = rows;
  if (!header) return [];
  return rest.filter((r) => r.some((c) => c.trim())).map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

/** A description into a summary and points: lines starting with a bullet (or every line, when it's a list) are points. */
function pointsOf(text: string): { summary?: string; highlights: string[] } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const bullet = /^[•●▪\-–*]\s*/;
  const points = lines.filter((l) => bullet.test(l)).map((l) => l.replace(bullet, ''));
  const rest = lines.filter((l) => !bullet.test(l));
  return { ...(rest.length ? { summary: rest.join('\n') } : {}), highlights: points };
}

/** Whether these files look like (part of) LinkedIn's archive. */
export const isLinkedInArchive = (files: NamedText[]) => files.some((f) => ['positions.csv', 'profile.csv', 'education.csv', 'skills.csv'].includes(base(f.name)));

export function fromLinkedIn(files: NamedText[]): CvResume {
  const file = (name: string) => files.find((f) => base(f.name) === name.toLowerCase());
  const profile = rowsOf(file('Profile.csv'), 'First Name')[0] ?? {};
  const emails = rowsOf(file('Email Addresses.csv'), 'Email Address');
  const phones = rowsOf(file('PhoneNumbers.csv'), 'Number');
  const sites = (profile['Websites'] ?? '').replace(/[[\]]/g, '').split(/,|\s+/).map((s) => s.replace(/^[A-Z]+:/, '')).filter((s) => /\./.test(s));
  const geo = (profile['Geo Location'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const email = (emails.find((e) => /yes/i.test(e['Primary'] ?? '')) ?? emails[0])?.['Email Address'];

  const raw = {
    basics: {
      name: [profile['First Name'], profile['Last Name']].filter(Boolean).join(' '),
      label: profile['Headline'],
      email,
      phone: phones[0]?.['Number'],
      url: sites[0],
      summary: profile['Summary'],
      location: geo.length ? { city: geo[0], region: geo.slice(1).join(', ') || undefined } : undefined,
    },
    work: rowsOf(file('Positions.csv'), 'Company Name').map((p) => ({
      name: p['Company Name'],
      position: p['Title'],
      location: p['Location'],
      startDate: readDate(p['Started On']),
      endDate: readDate(p['Finished On']),
      ...pointsOf(p['Description'] ?? ''),
    })),
    education: rowsOf(file('Education.csv'), 'School Name').map((e) => ({
      institution: e['School Name'],
      studyType: e['Degree Name'],
      area: e['Notes'] && e['Notes'].length <= 120 ? e['Notes'] : undefined,
      startDate: readDate(e['Start Date']),
      endDate: readDate(e['End Date']),
    })),
    skills: rowsOf(file('Skills.csv'), 'Name').map((s) => ({ name: s['Name'] })),
    languages: rowsOf(file('Languages.csv'), 'Name').map((l) => ({ language: l['Name'], fluency: l['Proficiency'] })),
    certificates: rowsOf(file('Certifications.csv'), 'Name').map((c) => ({ name: c['Name'], issuer: c['Authority'], date: readDate(c['Started On']), url: c['Url'] })),
    projects: rowsOf(file('Projects.csv'), 'Title').map((p) => ({ name: p['Title'], description: p['Description'], url: p['Url'], startDate: readDate(p['Started On']), endDate: readDate(p['Finished On']), highlights: [] })),
    awards: rowsOf(file('Honors.csv'), 'Title').map((h) => ({ title: h['Title'], summary: h['Description'], date: readDate(h['Issued On']) })),
    publications: rowsOf(file('Publications.csv'), 'Name').map((p) => ({ name: p['Name'], publisher: p['Publisher'], releaseDate: readDate(p['Published On']), url: p['Url'], summary: p['Description'] })),
    volunteer: rowsOf(file('Volunteering.csv'), 'Company Name').map((v) => ({ organization: v['Company Name'], position: v['Role'], startDate: readDate(v['Started On']), endDate: readDate(v['Finished On']), ...pointsOf(v['Description'] ?? '') })),
  };
  return cleanResume(raw);
}
