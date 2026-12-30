/**
 * Skill names as employers write them in postings (freehire's vocabulary): how a
 * skill is shown, and which skills a text names. Pure, so the CV check and tests
 * can use them without loading anything.
 */

const SKILL_NAMES: Record<string, string> = {
  hubspot: 'HubSpot', salesforce: 'Salesforce', javascript: 'JavaScript', typescript: 'TypeScript', postgresql: 'PostgreSQL', mysql: 'MySQL', mongodb: 'MongoDB',
  github: 'GitHub', gitlab: 'GitLab', powerbi: 'Power BI', linkedin: 'LinkedIn', nodejs: 'Node.js', cpp: 'C++', csharp: 'C#', dotnet: '.NET', 'ci-cd': 'CI/CD',
  graphql: 'GraphQL', devops: 'DevOps', saas: 'SaaS', paas: 'PaaS', iaas: 'IaaS', 'go-to-market': 'Go-to-market', 'b2b-sales': 'B2B sales', ios: 'iOS', macos: 'macOS',
  chatgpt: 'ChatGPT', openai: 'OpenAI', figma: 'Figma', jira: 'Jira', excel: 'Excel', 'google-analytics': 'Google Analytics',
};
const ACRONYMS = new Set(['ai', 'ml', 'llm', 'sql', 'crm', 'erp', 'sap', 'api', 'rest', 'aws', 'gcp', 'b2b', 'b2c', 'seo', 'sem', 'ux', 'ui', 'qa', 'hr', 'kpi', 'okr', 'bi', 'etl', 'iot', 'it', 'pr', 'css', 'html', 'php', 'nlp', 'gdpr', 'iso', 'sdr', 'bdr', 'ppc', 'roi', 'sla', 'ats', 'rpa']);

/** "stakeholder-management" → "Stakeholder management", "sql" → "SQL", "hubspot" → "HubSpot". */
export const skillLabel = (slug: string) => {
  if (SKILL_NAMES[slug]) return SKILL_NAMES[slug];
  const words = slug.split(/[-_]+/).filter(Boolean).map((w, i) => (ACRONYMS.has(w) ? w.toUpperCase() : SKILL_NAMES[w] ?? (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w)));
  return words.join(' ');
};

const SPELLINGS: Record<string, string[]> = {
  cpp: ['c++'],
  csharp: ['c#'],
  'ci-cd': ['ci/cd', 'ci cd'],
  nodejs: ['node.js', 'nodejs', 'node js'],
  powerbi: ['power bi', 'powerbi'],
  dotnet: ['.net', 'dotnet'],
  'b2b-sales': ['b2b sales'],
};

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Skills from the vocabulary that a text names (whole words, no AI). */
export function skillsInText(text: string, vocabulary: string[]): string[] {
  const lower = ` ${text.toLowerCase()} `;
  const found: string[] = [];
  for (const slug of vocabulary) {
    const spellings = SPELLINGS[slug] ?? [slug.replace(/-/g, ' '), slug];
    const hit = spellings.some((spelling) => {
      // Two-letter skills ("AI", "R") only count written in capitals, so "go" or "ai" in a sentence don't.
      if (spelling.length <= 2) return new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(spelling.toUpperCase())}([^A-Za-z0-9]|$)`).test(text);
      return new RegExp(`(^|[^a-z0-9+#])${escapeRegExp(spelling)}([^a-z0-9+#]|$)`).test(lower);
    });
    if (hit) found.push(slug);
  }
  return found;
}
