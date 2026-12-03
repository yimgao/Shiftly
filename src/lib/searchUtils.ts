/**
 * Pure helpers for the dashboard's global search box. Kept in its own module so
 * that `search.tsx` can export components only (react-refresh requires it).
 */

export function normalize(value: string): string {
  return value.trim().toLowerCase();
}

/** True when the query is empty or whitespace-only (nothing to filter by). */
export function isBlankQuery(query: string): boolean {
  return normalize(query).length === 0;
}

export type SearchableEmployee = {
  name: string;
  role: string;
};

/**
 * Matches an employee against the search query. Name matches are ranked ahead
 * of role matches so typing a name surfaces the right person first.
 */
export function matchesEmployee(
  employee: SearchableEmployee,
  query: string
): boolean {
  const q = normalize(query);
  if (!q) return true;
  const name = normalize(employee.name);
  const role = normalize(employee.role);
  return name.includes(q) || role.includes(q);
}

/**
 * Ranked match: 0 = exact name, 1 = name starts with query, 2 = name contains,
 * 3 = role match, -1 = no match.
 */
export function employeeMatchRank(
  employee: SearchableEmployee,
  query: string
): number {
  const q = normalize(query);
  if (!q) return 0;
  const name = normalize(employee.name);
  const role = normalize(employee.role);
  if (name === q) return 0;
  if (name.startsWith(q)) return 1;
  if (name.includes(q)) return 2;
  if (role.includes(q)) return 3;
  return -1;
}
