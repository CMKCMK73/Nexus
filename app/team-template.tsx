import { useState } from "react";
const templates = {
  General: ["Set team goals", "Choose a meeting time"],
  Partnership: [
    "Agree on speaking roles",
    "Review affirmative and negative cases",
    "Schedule a practice round",
  ],
  Research: [
    "Define the research question",
    "Assign evidence searches",
    "Review citations and source quality",
  ],
  Speech: [
    "Share a speech outline",
    "Review the draft",
    "Schedule a timed rehearsal",
  ],
  Coaching: [
    "Set a coaching goal",
    "Submit a practice recording link",
    "Review feedback and plan revisions",
  ],
  Board: ["Prepare the agenda", "Review proposals", "Assign follow-up actions"],
  Tournament: [
    "Confirm registration deadlines",
    "Coordinate travel and judges",
    "Schedule a preparation session",
  ],
};
export function TeamTemplate() {
  const [selected, choose] = useState<keyof typeof templates>("General");
  return (
    <>
      <p>Only you and the members you select can open this team.</p>
      <label>
        Team template
        <select
          name="template"
          value={selected}
          onChange={(e) => choose(e.target.value as keyof typeof templates)}
        >
          {Object.keys(templates).map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <fieldset key={selected}>
        <legend>Optional starter tasks</legend>
        {templates[selected].map((t) => (
          <label key={t} className="check">
            <input type="checkbox" name="starter" value={t} defaultChecked />
            {t}
          </label>
        ))}
      </fieldset>
    </>
  );
}
