import { useState, useRef, useEffect } from "react";
import type { Directory } from "./api";
import { Search, PanelLeft } from "lucide-react";
export function Palette({
  dir,
  titles,
  visit,
  switchTo,
}: {
  dir: Directory;
  titles: string[];
  visit: (tab: string, id?: string) => void;
  switchTo: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null);
  const [shown, show] = useState(false);
  const [query, search] = useState("");
  function open() {
    show(true);
    search("");
    dialog.current?.showModal();
    input.current?.focus();
  }
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const choices = [
    ...titles.map((label) => ({ label, action: () => visit(label) })),
    ...dir.spaces.map((s) => ({
      label: "Switch to " + s.name,
      action: () => switchTo(s.id),
    })),
    ...dir.members.map((m) => ({
      label: m.display_name,
      action: () => visit("Members", m.user_id),
    })),
  ]
    .filter((item) => item.label.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 14);
  if (query.trim())
    choices.push({
      label: "Search workspace for “" + query.trim() + "”",
      action: () => visit("Search and saved", query.trim()),
    });
  return (
    <>
      <button className="quiet find" onClick={open} aria-label="Quick search">
        <Search />
        <span>Search ⌘K</span>
      </button>
      <dialog
        onClose={() => show(false)}
        aria-label="Quick search"
        ref={dialog}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp"].includes(e.key)) {
            const items = Array.from(
              dialog.current!.querySelectorAll<HTMLElement>("input,button"),
            );
            const i = items.indexOf(document.activeElement as HTMLElement);
            e.preventDefault();
            items[
              (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
                items.length
            ]?.focus();
          }
        }}
      >
        <input
          ref={input}
          type="search"
          aria-label="Find a member, workspace or page"
          placeholder="Members, workspaces and pages"
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && choices.length) {
              e.preventDefault();
              dialog.current?.close();
              choices[0].action();
            }
          }}
        />
        {!choices.length && <p>No matches</p>}
        {shown &&
          choices.map((item, i) => (
            <button
              key={i}
              className="quiet"
              onClick={() => {
                dialog.current?.close();
                item.action();
              }}
            >
              {item.label}
            </button>
          ))}
        <button className="outline" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </dialog>
    </>
  );
}
export function Resize() {
  const [width, set] = useState(246);
  function change(value: number) {
    document.documentElement.style.setProperty("--rail", value + "px");
    document.documentElement.dataset.small = String(value === 72);
    localStorage.setItem("rail", String(value));
    set(value);
  }
  useEffect(() => {
    const value = Number(localStorage.getItem("rail"));
    if (value === 72 || (value >= 210 && value <= 350))
      queueMicrotask(() => change(value));
  }, []);
  return (
    <div className="sizing">
      <button
        className="quiet"
        aria-label={width === 72 ? "Expand sidebar" : "Collapse sidebar"}
        onClick={() => change(width === 72 ? 246 : 72)}
      >
        <PanelLeft />
      </button>
      {width !== 72 && (
        <input
          type="range"
          aria-label="Sidebar width"
          min="210"
          max="350"
          value={width}
          onChange={(e) => change(Number(e.target.value))}
        />
      )}
    </div>
  );
}
