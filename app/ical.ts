export type CalendarEntry = {
  id: string;
  title: string;
  at_time: string;
  created_at: string;
};
function fold(line: string) {
  let out = "",
    n = 0;
  const enc = new TextEncoder();
  for (const ch of line) {
    const size = enc.encode(ch).length;
    if (n + size > 75) {
      out += "\r\n ";
      n = 1;
    }
    n += size;
    out += ch;
  }
  return out;
}
function stamp(value: string) {
  return new Date(value)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "Z");
}
export function calendarFile(entries: CalendarEntry[]) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Nexus//Club Calendar//EN",
    "CALSCALE:GREGORIAN",
  ];
  for (const e of entries) {
    if (!/^[a-f0-9-]{36}$/i.test(e.id)) throw Error("Invalid event");
    const safe = e.title
      .replace(/\\/g, "\\\\")
      .replace(/\r\n|\r|\n/g, "\\n")
      .replace(/[,;]/g, "\\$&");
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + e.id + "@calendar.nexus.invalid",
      "DTSTAMP:" + stamp(e.created_at),
      "DTSTART:" + stamp(e.at_time),
      "CLASS:PRIVATE",
      "SUMMARY:" +
        Array.from(safe, (ch) => (ch.charCodeAt(0) < 32 ? " " : ch)).join(""),
      "END:VEVENT",
    );
  }
  return [...lines, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}
