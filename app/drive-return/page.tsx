"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { connect } from "../api";
import { driveRequest } from "../drive-client";
export default function DriveReturn() {
  const started = useRef(false);
  const [note, set] = useState("Checking your Google Drive connection…");
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(
      location.search || location.hash.slice(1),
    );
    history.replaceState(null, "", location.pathname);
    async function finish() {
      const pending = JSON.parse(
        sessionStorage.getItem("nexus-drive-pending") ?? "null",
      );
      sessionStorage.removeItem("nexus-drive-pending");
      const code = params.get("code"),
        state = params.get("state");
      if (
        !pending ||
        !code ||
        !state ||
        state !== pending.nonce ||
        params.has("error")
      )
        throw Error();
      const db = connect();
      if (!db) throw Error();
      const result = await driveRequest(db, pending.w, "finish", {
        state,
        code,
      });
      if (result.state !== "connected") throw Error();
      set("Google Drive is connected. Open Resources to check file details.");
    }
    void finish().catch(() =>
      set(
        "Drive connection unavailable or cancelled. Return to Resources and try again.",
      ),
    );
  }, []);
  return (
    <main className="empty">
      <h1>Google Drive</h1>
      <p aria-live="polite">{note}</p>
      <Link style={{ color: "inherit" }} href="/">
        Return to Nexus
      </Link>
    </main>
  );
}
