import { pool } from '../db/pool.js';

/**
 * Owner, 30 Nov: «ليش ماتسجلت مب قلت لج قبل شوي؟». Salaries the owner dictates are recorded at once
 * as expenses (category Salaries, last day of the month), never left as a task. An existing month
 * for that person is never changed (owner: «إذا في ريكورد موجود خله مثل ما هو»).
 */
export type SalaryLine = { name: string; month: string; aed: number };

const first = (s: string) => s.trim().toLowerCase().split(/\s+/)[0] ?? '';

export async function recordSalaries(lines: SalaryLine[], by = 'shamma'): Promise<{ added: string[]; kept: string[]; bad: string[] }> {
  const added: string[] = [], kept: string[] = [], bad: string[] = [];
  for (const l of lines.slice(0, 60)) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(l.month ?? ''));
    const aed = Number(l.aed), name = String(l.name ?? '').trim().slice(0, 60);
    if (!m || !name || !(aed > 0 && aed < 100000)) { bad.push(`${name || '?'} ${l.month ?? '?'}`); continue; }
    const label = `${name} ${l.month}`;
    // Same person + month already recorded (any spelling that starts with the same first name)?
    const ex = await pool.query(
      `SELECT 1 FROM expenses WHERE category ILIKE 'salar%' AND to_char(spent_on, 'YYYY-MM') = $1
          AND (lower(split_part(trim(COALESCE(vendor, description, '')), ' ', 1)) = $2
               OR lower(COALESCE(description, '')) LIKE '%' || $2 || '%') LIMIT 1`, [l.month, first(name)]);
    if (ex.rowCount) { kept.push(label); continue; }
    await pool.query(
      `INSERT INTO expenses (category, description, amount_fils, vendor, spent_on, payment_method, source)
       VALUES ('Salaries', $1, $2, $3, (date_trunc('month', $4::date) + interval '1 month - 1 day')::date, 'bank', $5)`,
      [`Salary ${name} — ${l.month}`, Math.round(aed * 100), name, `${l.month}-01`, by]);
    added.push(label);
  }
  return { added, kept, bad };
}
