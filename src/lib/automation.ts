/**
 * The key Automation knows a person by: their LiferOS id made short and plain
 * (lowercase letters, digits and dashes, at most 32). An id that already fits
 * keeps it, so the first profile's automations stay its own.
 */
export function automationKey(personId: string): string {
  const plain = personId.toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (/^[a-z][a-z0-9-]{0,31}$/.test(plain)) return plain;
  return `p-${plain.replace(/^person-/, '').replace(/-/g, '').slice(0, 30)}`;
}
