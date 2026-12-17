"use client";
import { useEffect, useState } from "react";
type Prompt = Event & { prompt: () => Promise<void> };
export function Install() {
  const [offer, show] = useState<Prompt | null>(null),
    [error, report] = useState(false);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (
      location.hostname === "127.0.0.1" &&
      ["3101", "3102", "3103"].includes(location.port)
    )
      return;
    const receive = (event: Event) => {
      event.preventDefault();
      show(event as Prompt);
    };
    const done = () => show(null);
    window.addEventListener("beforeinstallprompt", receive);
    window.addEventListener("appinstalled", done);
    void navigator.serviceWorker
      .register("/nexus-worker.js", { scope: "/", updateViaCache: "none" })
      .catch(() => report(true));
    return () => {
      window.removeEventListener("beforeinstallprompt", receive);
      window.removeEventListener("appinstalled", done);
    };
  }, []);
  if (error)
    return (
      <p role="status">
        Offline start unavailable. You can still use Nexus online.
      </p>
    );
  if (!offer) return null;
  return (
    <div className="install-app">
      <button
        onClick={async () => {
          show(null);
          try {
            await offer.prompt();
          } catch {
            report(true);
          }
        }}
      >
        Install Nexus
      </button>
      <button className="quiet" onClick={() => show(null)}>
        Dismiss
      </button>
    </div>
  );
}
