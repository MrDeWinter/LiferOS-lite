/**
 * Markdown as a few lines of plain text, for previews that clamp lines (CRM
 * note cards): marks, heading hashes, list bullets, links' addresses and
 * table rules go; the words stay, without blank lines.
 */
export function markdownPreview(markdown: string): string {
  return markdown
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/```[^\n]*\n([\s\S]*?)```/g, '$1')
    .split('\n')
    // Table rules and horizontal rules say nothing.
    .filter((line) => !/^\s*\|?(\s*:?-{2,}:?\s*\|)+\s*(:?-*:?)?\s*$/.test(line) && !/^\s*([-*_])(\s*\1){2,}\s*$/.test(line))
    .map((line) =>
      line
        .replace(/^\s{0,3}#{1,6}\s+/, '')
        .replace(/^\s*>\s?(\[![^\]]*\]\s*)?/, '')
        .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/, '')
        .replace(/^\s*[-*+]\s+/, '• ')
        .replace(/^\s*\|(.*)\|\s*$/, (_, cells: string) => cells.split('|').map((c) => c.trim()).filter(Boolean).join(' · '))
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/(\*\*|__)(.+?)\1/g, '$2')
        .replace(/(^|[^\w*])[*_](?!\s)(.+?)(?<!\s)[*_](?!\w)/g, '$1$2')
        .replace(/~~(.+?)~~/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .trimEnd(),
    )
    // A card has a few lines: blank ones would waste them.
    .filter((line) => line.trim() !== '')
    .join('\n')
    .trim();
}
