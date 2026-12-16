export type Span = "Month" | "Week" | "Day" | "Agenda";
export function dayAt(date: Date, delta = 0) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta);
}
export function dateKey(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
export function period(date: Date, mode: Span) {
  const base = dayAt(date);
  const start =
    mode === "Month"
      ? new Date(date.getFullYear(), date.getMonth(), 1)
      : mode === "Week"
        ? dayAt(date, -date.getDay())
        : base;
  const end =
    mode === "Month"
      ? new Date(date.getFullYear(), date.getMonth() + 1, 1)
      : dayAt(start, mode === "Day" ? 1 : mode === "Week" ? 7 : 30);
  const days: Date[] = [];
  for (let cursor = start; cursor < end; cursor = dayAt(cursor, 1))
    days.push(cursor);
  return { start, end, days };
}
export function navigate(date: Date, mode: Span, delta: number) {
  if (mode === "Month")
    return new Date(date.getFullYear(), date.getMonth() + delta, 1);
  return dayAt(date, (mode === "Week" ? 7 : mode === "Day" ? 1 : 30) * delta);
}
export function localInstant(value: string) {
  const date = new Date(value);
  if (
    !Number.isFinite(date.getTime()) ||
    dateKey(date) !== value.slice(0, 10) ||
    date.getHours() !== Number(value.slice(11, 13)) ||
    date.getMinutes() !== Number(value.slice(14, 16))
  )
    return null;
  return date.toISOString();
}
