import { INDICATORS, symptomById } from '../data/indicators';
import { parseNumberText } from './parseNumber';
import { MAX_MISSION_DAY } from './simulate';
import type { DayRecord, IndicatorId } from './types';

/** Split one CSV line, honouring double quotes and doubled quotes inside them. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

export function csvCell(v: string | number | undefined): string {
  if (v === undefined || v === null) return '';
  const s = String(v).replace(/\r?\n/g, ' ');
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Parse the CSV this app exports: crew, day, source, one column per indicator, symptoms (| separated), notes.
 * Every row imports as a manual record, except 'pvt' rows, which keep that source.
 * Values follow the check-in form's rules: plain decimals inside the indicator's range. Anything else is dropped,
 * and a row left with no reading and no symptom is skipped, so a file cannot plant an empty "all normal" day.
 */
export function parseCsv(text: string, knownCrew: string[]): { records: { crewId: string; record: DayRecord }[]; skipped: number } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { records: [], skipped: 0 };
  const head = lines[0].split(',').map((h) => h.trim());
  const defs = new Map(INDICATORS.map((i) => [i.id as string, i]));
  const out: { crewId: string; record: DayRecord }[] = [];
  let skipped = 0;
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line);
    const row: Record<string, string> = {};
    head.forEach((h, i) => { row[h] = (cells[i] ?? '').trim(); });
    const day = Number(row.day);
    const crewId = row.crew;
    // A blank day cell coerces to 0, so require a real mission day rather than letting it import as day 0.
    if (!knownCrew.includes(crewId) || !Number.isInteger(day) || day < 1 || day > MAX_MISSION_DAY) { skipped++; continue; }
    const values: Partial<Record<IndicatorId, number>> = {};
    for (const h of head) {
      const def = defs.get(h);
      if (!def) continue;
      const n = parseNumberText(row[h]);
      if (typeof n === 'number' && n >= def.min && n <= def.max) values[h as IndicatorId] = n;
    }
    const symptoms = row.symptoms ? row.symptoms.split('|').map((s) => s.trim()).filter((s) => symptomById(s)) : [];
    if (!Object.keys(values).length && !symptoms.length) { skipped++; continue; }
    const notes = row.notes ?? '';
    // A reaction-test-only row stays one, so the import does not mark that day's check-in as done.
    const source = row.source === 'pvt' ? 'pvt' : 'manual';
    out.push({ crewId, record: { day, values, symptoms, notes: notes || undefined, source } });
  }
  return { records: out, skipped };
}

/** Imported rows whose crew member and day already have a saved entry. The caller asks before replacing those. */
export function clashesWithSaved<T extends { crewId: string; record: DayRecord }>(records: T[], saved: Record<string, DayRecord>): T[] {
  return records.filter((r) => Object.hasOwn(saved, `${r.crewId}:${r.record.day}`));
}
