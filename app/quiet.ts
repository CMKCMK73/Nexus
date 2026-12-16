export function quiet(
  p: {
    quiet_start: string | null;
    quiet_end: string | null;
    snooze_until: string | null;
  },
  now: Date,
) {
  if (p.snooze_until && Date.parse(p.snooze_until) > now.getTime()) return true;
  if (!p.quiet_start || !p.quiet_end) return false;
  const t = [now.getHours(), now.getMinutes()]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
  const start = p.quiet_start.slice(0, 5),
    end = p.quiet_end.slice(0, 5);
  return start < end ? t >= start && t < end : t >= start || t < end;
}
