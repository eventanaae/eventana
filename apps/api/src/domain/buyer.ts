/**
 * Who buys the missing items (owner, 29 Nov: «بدل شان جين»). The buyer gets new
 * missing items auto-assigned and the Wednesday shopping list. Set by first name in
 * settings.shopping_buyer (default 'Jane'); falls back to an active driver.
 * Returns (id, name), at most one row — usable as a SQL sub-select.
 */
export const BUYER_SQL = `
  SELECT id, name FROM (
    SELECT id, name, 0 AS pri FROM team_members
     WHERE active AND lower(split_part(name,' ',1)) =
           lower(COALESCE((SELECT value #>> '{}' FROM settings WHERE key = 'shopping_buyer'), 'Jane'))
    UNION ALL
    SELECT id, name, 1 AS pri FROM team_members WHERE active AND access_level = 'driver'
  ) b ORDER BY pri, name LIMIT 1`;
