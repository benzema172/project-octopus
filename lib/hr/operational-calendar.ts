export type HrCalendarView = "day" | "week" | "eleven" | "month";

function dateObject(value: string) { return new Date(value + "T00:00:00Z"); }
function iso(date: Date) { return date.toISOString().slice(0, 10); }
export function shiftHrDate(value: string, days: number) {
  const date = dateObject(value);
  date.setUTCDate(date.getUTCDate() + days);
  return iso(date);
}
export function hrCalendarDates(anchor: string, view: HrCalendarView): string[] {
  const date = dateObject(anchor);
  let from = anchor;
  let length = 1;
  if (view === "week") { from = shiftHrDate(anchor, -((date.getUTCDay() + 6) % 7)); length = 7; }
  if (view === "eleven") { from = shiftHrDate(anchor, -5); length = 11; }
  if (view === "month") {
    const first = anchor.slice(0, 7) + "-01";
    from = shiftHrDate(first, -((dateObject(first).getUTCDay() + 6) % 7)); length = 42;
  }
  return Array.from({ length }, (_, i) => shiftHrDate(from, i));
}
export function moveHrCalendar(anchor: string, view: HrCalendarView, direction: -1 | 1) {
  if (view !== "month") return shiftHrDate(anchor, direction * (view === "week" ? 7 : view === "eleven" ? 11 : 1));
  const date = dateObject(anchor.slice(0, 7) + "-01");
  date.setUTCMonth(date.getUTCMonth() + direction);
  return iso(date);
}
export function groupHrBoard<T>(rows: T[], keyFor: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyFor(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, "pl"));
}
export function matchesHrEmployee(name: string, query: string) {
  const normalize = (value: string) => value.toLocaleLowerCase("pl").normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/ł/g, "l").trim();
  return normalize(name).includes(normalize(query));
}
