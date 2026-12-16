import { dateKey, navigate, period, type Span } from "./dates";
export function CalendarControls({
  date,
  span,
  change,
  counts,
}: {
  date: Date;
  span: Span;
  change: (day: Date, span: Span) => void;
  counts: Map<string, number>;
}) {
  const { days, start, end } = period(date, span);
  const month = span === "Month";
  const title = month
    ? start.toLocaleDateString(undefined, { month: "long", year: "numeric" })
    : span === "Day"
      ? start.toLocaleDateString(undefined, { dateStyle: "full" })
      : start.toLocaleDateString() +
        " – " +
        new Date(end.getTime() - 1).toLocaleDateString();
  return (
    <section aria-label="Calendar navigation">
      <div className="task-controls">
        <select
          aria-label="Calendar view"
          value={span}
          onChange={(e) => change(date, e.target.value as Span)}
        >
          {["Month", "Week", "Day", "Agenda"].map((mode) => (
            <option key={mode}>{mode}</option>
          ))}
        </select>
        <input
          type="date"
          aria-label="Go to date"
          value={dateKey(date)}
          onChange={(e) => {
            if (e.target.value)
              change(new Date(e.target.value + "T12:00"), span);
          }}
        />
        <button className="outline" onClick={() => change(new Date(), span)}>
          Today
        </button>
      </div>
      <div className="period-heading">
        <button
          className="outline"
          aria-label="Previous period"
          onClick={() => change(navigate(date, span, -1), span)}
        >
          ‹
        </button>
        <h2 aria-live="polite">{title}</h2>
        <button
          className="outline"
          aria-label="Next period"
          onClick={() => change(navigate(date, span, 1), span)}
        >
          ›
        </button>
      </div>
      {(month || span === "Week") && (
        <div className="days">
          {days.slice(0, 7).map((_, i) => (
            <small key={i}>
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][i]}
            </small>
          ))}
          {days.map((day, i) => {
            const count = counts.get(dateKey(day)) ?? 0;
            return (
              <button
                key={dateKey(day)}
                className="outline"
                style={
                  i === 0 ? { gridColumnStart: start.getDay() + 1 } : undefined
                }
                aria-pressed={dateKey(day) === dateKey(date)}
                aria-label={day.toLocaleDateString() + ", " + count + " listed"}
                onClick={() => change(day, "Day")}
              >
                {day.getDate()}
                {count > 0 && <strong>{count}</strong>}
              </button>
            );
          })}
        </div>
      )}
      <small>
        {Intl.DateTimeFormat().resolvedOptions().timeZone} · Select a date to
        see that day’s schedule.
      </small>
    </section>
  );
}
