import type { CvSectionId } from '../../types/crm';

/**
 * The headings CVs use, by section, in the languages LiferOS's people write CVs in (English, Swedish, Danish,
 * Norwegian, German, Dutch, French, Spanish). The CV check reads them to see whether a program would find a
 * CV's sections; splitting a CV into parts reads them to know where each part starts; and the headings a CV
 * made of parts is written with come from DEFAULT_TITLES, so they're always ones the check knows.
 */

export type CvHeadingKind = CvSectionId | 'contact';

export const SECTION_HEADINGS: Record<CvHeadingKind, string[]> = {
  summary: [
    'summary', 'profile', 'professional summary', 'professional profile', 'career summary', 'executive summary', 'about me', 'about', 'objective', 'career objective', 'personal statement', 'introduction',
    'sammanfattning', 'profil', 'om mig', 'personligt brev', 'resumé', 'personlig profil', 'om meg', 'kurzprofil', 'über mich', 'zusammenfassung', 'profiel', 'samenvatting', 'over mij', 'à propos', 'résumé', 'perfil', 'resumen', 'sobre mí',
  ],
  work: [
    'experience', 'work experience', 'professional experience', 'relevant experience', 'employment', 'employment history', 'work history', 'career history', 'career', 'professional background', 'positions', 'experience & roles',
    'erfarenhet', 'arbetslivserfarenhet', 'yrkeserfarenhet', 'anställningar', 'arbetserfarenhet', 'erhvervserfaring', 'arbejdserfaring', 'erfaring', 'arbeidserfaring', 'yrkeserfaring', 'berufserfahrung', 'werdegang',
    'beruflicher werdegang', 'werkervaring', 'ervaring', 'expérience', 'expérience professionnelle', 'expériences professionnelles', 'experiencia', 'experiencia laboral', 'experiencia profesional',
  ],
  education: [
    'education', 'education and training', 'studies', 'academic background', 'qualifications', 'training', 'utbildning', 'utbildningar', 'uddannelse', 'utdanning', 'ausbildung', 'bildung', 'studium', 'opleiding', 'opleidingen',
    'formation', 'formations', 'educación', 'formación', 'estudios',
  ],
  skills: [
    'skills', 'key skills', 'core skills', 'competencies', 'core competencies', 'expertise', 'areas of expertise', 'technical skills', 'tools', 'technologies', 'top skills', 'skills & tools',
    'kompetenser', 'färdigheter', 'kompetens', 'kompetencer', 'færdigheder', 'ferdigheter', 'kompetanse', 'kenntnisse', 'fähigkeiten', 'kompetenzen', 'vaardigheden', 'competenties', 'compétences', 'habilidades', 'competencias', 'aptitudes',
  ],
  languages: ['languages', 'language skills', 'språk', 'språkkunskaper', 'sprog', 'sprogkundskaber', 'sprachen', 'sprachkenntnisse', 'talen', 'talenkennis', 'langues', 'idiomas'],
  certificates: [
    'certifications', 'certificates', 'certification', 'licenses', 'licenses & certifications', 'licences', 'certifikat', 'certifieringar', 'certificeringer', 'sertifiseringer', 'sertifikater', 'zertifikate', 'zertifizierungen',
    'certificaten', 'certificeringen', 'certifications professionnelles', 'certificaciones',
  ],
  projects: ['projects', 'selected projects', 'key projects', 'projekt', 'projekter', 'prosjekter', 'projekte', 'projecten', 'projets', 'proyectos'],
  volunteer: [
    'volunteering', 'volunteer experience', 'volunteer work', 'voluntary work', 'ideellt arbete', 'ideellt engagemang', 'frivilligt arbejde', 'frivillig arbeid', 'frivillig', 'ehrenamt', 'ehrenamtliches engagement',
    'vrijwilligerswerk', 'bénévolat', 'voluntariado',
  ],
  awards: ['awards', 'honors', 'honours', 'honors & awards', 'honors-awards', 'achievements', 'utmärkelser', 'priser', 'auszeichnungen', 'prijzen', 'onderscheidingen', 'distinctions', 'premios', 'reconocimientos'],
  publications: ['publications', 'publikationer', 'publikasjoner', 'veröffentlichungen', 'publicaties', 'publicaciones'],
  interests: ['interests', 'hobbies', 'interests & hobbies', 'intressen', 'fritidsintressen', 'interesser', 'fritidsinteresser', 'interessen', 'hobbys', 'interesses', 'hobby’s', 'centres d’intérêt', 'loisirs', 'intereses', 'aficiones'],
  references: ['references', 'referees', 'referenser', 'referencer', 'referanser', 'referenzen', 'referenties', 'références', 'referencias'],
  contact: ['contact', 'contact details', 'contact information', 'personal details', 'personal information', 'kontakt', 'kontaktuppgifter', 'kontaktoplysninger', 'kontaktinformasjon', 'kontaktdaten', 'persönliche daten', 'contactgegevens', 'personalia', 'coordonnées', 'contacto', 'datos personales'],
};

/** Lower case heading → the section it starts. */
export const HEADING_KIND = new Map<string, CvHeadingKind>(Object.entries(SECTION_HEADINGS).flatMap(([kind, names]) => names.map((n) => [n, kind as CvHeadingKind] as const)));

/** A line as a heading would be compared: no bullets, colons or extra spaces, in lower case. */
export const normalHeading = (line: string) =>
  line
    .replace(/^[\s#*_•●▪■\-–—|]+/, '')
    .replace(/[\s:*_|]+$/, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');

/** The section a line starts when it's a heading, else null. */
export function headingKindOf(line: string): CvHeadingKind | null {
  const t = normalHeading(line);
  if (!t || t.length > 40 || /\d/.test(t)) return null;
  const exact = HEADING_KIND.get(t);
  if (exact) return exact;
  // "Skills & tools", "Education and training", "Work experience (selected)".
  for (const [name, kind] of HEADING_KIND) {
    if (t.length <= name.length + 16 && (t.startsWith(`${name} `) || t.startsWith(`${name}&`) || t.startsWith(`${name},`) || t.startsWith(`${name}(`))) return kind;
  }
  return null;
}

/** The languages a CV made of parts can be written in: its headings, months and "present". */
export const CV_LANGUAGES: { value: string; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'sv', label: 'Swedish' },
  { value: 'da', label: 'Danish' },
  { value: 'nb', label: 'Norwegian' },
  { value: 'de', label: 'German' },
  { value: 'nl', label: 'Dutch' },
  { value: 'fr', label: 'French' },
  { value: 'es', label: 'Spanish' },
];

const T = (summary: string, work: string, education: string, skills: string, languages: string, certificates: string, projects: string, volunteer: string, awards: string, publications: string, interests: string, references: string) => ({
  summary, work, education, skills, languages, certificates, projects, volunteer, awards, publications, interests, references,
});

export const DEFAULT_TITLES: Record<string, Record<CvSectionId, string>> = {
  en: T('Summary', 'Experience', 'Education', 'Skills', 'Languages', 'Certificates', 'Projects', 'Volunteering', 'Awards', 'Publications', 'Interests', 'References'),
  sv: T('Sammanfattning', 'Erfarenhet', 'Utbildning', 'Kompetenser', 'Språk', 'Certifikat', 'Projekt', 'Ideellt arbete', 'Utmärkelser', 'Publikationer', 'Intressen', 'Referenser'),
  da: T('Profil', 'Erhvervserfaring', 'Uddannelse', 'Kompetencer', 'Sprog', 'Certificeringer', 'Projekter', 'Frivilligt arbejde', 'Priser', 'Publikationer', 'Interesser', 'Referencer'),
  nb: T('Profil', 'Arbeidserfaring', 'Utdanning', 'Ferdigheter', 'Språk', 'Sertifiseringer', 'Prosjekter', 'Frivillig arbeid', 'Priser', 'Publikasjoner', 'Interesser', 'Referanser'),
  de: T('Kurzprofil', 'Berufserfahrung', 'Ausbildung', 'Kenntnisse', 'Sprachen', 'Zertifikate', 'Projekte', 'Ehrenamt', 'Auszeichnungen', 'Veröffentlichungen', 'Interessen', 'Referenzen'),
  nl: T('Profiel', 'Werkervaring', 'Opleiding', 'Vaardigheden', 'Talen', 'Certificaten', 'Projecten', 'Vrijwilligerswerk', 'Prijzen', 'Publicaties', 'Interesses', 'Referenties'),
  fr: T('Profil', 'Expérience professionnelle', 'Formation', 'Compétences', 'Langues', 'Certifications', 'Projets', 'Bénévolat', 'Distinctions', 'Publications', 'Centres d’intérêt', 'Références'),
  es: T('Perfil', 'Experiencia profesional', 'Formación', 'Habilidades', 'Idiomas', 'Certificaciones', 'Proyectos', 'Voluntariado', 'Premios', 'Publicaciones', 'Intereses', 'Referencias'),
};

/** "Present" in each language, as the end of a job someone still has. The CV check reads each of them as now. */
export const PRESENT: Record<string, string> = { en: 'present', sv: 'nu', da: 'nu', nb: 'nå', de: 'heute', nl: 'heden', fr: 'présent', es: 'actualidad' };
