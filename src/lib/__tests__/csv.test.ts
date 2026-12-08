import { describe, expect, it } from 'vitest';
import { clashesWithSaved, csvCell, parseCsv, splitCsvLine } from '../csv';

describe('CSV import', () => {
  it('round-trips the export layout', () => {
    const csv = ['crew,day,source,hr,bpSys,bpDia,spo2,temp,sleep,symptoms,notes', 'cdr,12,manual,64,118,76,97,36.8,6.9,headache|nausea,"cuff export"', 'zzz,3,manual,60,,,,,,,', 'fe1,x,manual,60,,,,,,,'].join('\n');
    const { records, skipped } = parseCsv(csv, ['cdr', 'fe1']);
    expect(records).toHaveLength(1);
    expect(skipped).toBe(2);
    expect(records[0].crewId).toBe('cdr');
    expect(records[0].record.day).toBe(12);
    expect(records[0].record.values).toEqual({ hr: 64, bpSys: 118, bpDia: 76, spo2: 97, temp: 36.8, sleep: 6.9 });
    expect(records[0].record.symptoms).toEqual(['headache', 'nausea']);
    expect(records[0].record.notes).toBe('cuff export');
    expect(records[0].record.source).toBe('manual');
  });

  it('round-trips notes that contain commas, quotes and newlines', () => {
    const note = 'cuff reading, arm "supported"\nsecond line';
    const line = ['cdr', 5, 'manual', 70, 'headache', csvCell(note)].join(',');
    const cells = splitCsvLine(line);
    expect(cells).toHaveLength(6);
    expect(cells[5]).toBe('cuff reading, arm "supported" second line');
    const { records } = parseCsv(`crew,day,source,hr,symptoms,notes\n${line}`, ['cdr']);
    expect(records[0].record.values.hr).toBe(70);
    expect(records[0].record.notes).toBe('cuff reading, arm "supported" second line');
  });

  it('keeps a reaction-test-only row as one, so it does not count as a check-in', () => {
    const csv = ['crew,day,source,pvtRt,pvtLapses,symptoms,notes', 'cdr,30,pvt,262,1,,', 'cdr,29,manual,250,0,,', 'cdr,28,simulated,240,0,,'].join('\n');
    const { records } = parseCsv(csv, ['cdr']);
    expect(records.map((r) => r.record.source)).toEqual(['pvt', 'manual', 'manual']);
    expect(records[0].record.values).toEqual({ pvtRt: 262, pvtLapses: 1 });
  });

  it('skips rows without a real mission day instead of importing them as day 0', () => {
    const csv = ['crew,day,source,hr', 'cdr,,manual,64', 'cdr,0,manual,65', 'cdr,-3,manual,66', 'cdr,7,manual,67'].join('\n');
    const { records, skipped } = parseCsv(csv, ['cdr']);
    expect(records.map((r) => r.record.day)).toEqual([7]);
    expect(skipped).toBe(3);
  });

  it('ignores unknown columns and empty files', () => {
    expect(parseCsv('', ['cdr']).records).toHaveLength(0);
    const { records } = parseCsv('crew,day,foo,hr\ncdr,1,bar,70', ['cdr']);
    expect(records[0].record.values).toEqual({ hr: 70 });
  });
});

describe('CSV import validation', () => {
  it('drops values the check-in form would refuse and skips rows left with nothing', () => {
    const csv = [
      'crew,day,source,hr,spo2,symptoms,notes',
      'cdr,5,manual,0x48,97,,', // hex is not a plain decimal: dropped, the other reading stays
      'cdr,6,manual,1e2,,,', // exponent form: dropped, so the row is empty
      'cdr,7,manual,-5,,,just a note', // below the indicator's range
      'cdr,8,manual,,,headache,', // a symptom alone is still a report
      'cdr,9,manual,,,notASymptom,', // an unknown symptom is not a report
      'cdr,999,manual,60,,,', // past the end of the mission
    ].join('\n');
    const { records, skipped } = parseCsv(csv, ['cdr']);
    expect(records.map((r) => r.record.day)).toEqual([5, 8]);
    expect(records[0].record.values).toEqual({ spo2: 97 });
    expect(records[1].record.symptoms).toEqual(['headache']);
    expect(skipped).toBe(4);
  });

  it('finds the rows that would replace a saved check-in', () => {
    const { records } = parseCsv('crew,day,source,hr\ncdr,5,manual,64\ncdr,6,manual,66', ['cdr']);
    const saved = { 'cdr:5': { day: 5, values: { hr: 70 }, symptoms: ['chest pain'], source: 'manual' as const } };
    expect(clashesWithSaved(records, saved).map((r) => r.record.day)).toEqual([5]);
    expect(clashesWithSaved(records, {})).toEqual([]);
  });
});
