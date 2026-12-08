/**
 * Neutralizes CSV spreadsheet formula-injection payloads (OWASP CWE-1236)
 * by prefixing leading =, +, -, @, tab, or CR characters with a single quote,
 * then quoting safely for RFC 4180 CSV output.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const raw = value == null ? '' : String(value);
  const formulaUnsafe = /^(?:[=+\-@\t\r]| +[=+\-@])/.test(raw);
  const safe = formulaUnsafe ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildCsvDocument(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const lines = [
    headers.map((h) => sanitizeCsvCell(h)).join(','),
    ...rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(',')),
  ];
  return lines.join('\n');
}
