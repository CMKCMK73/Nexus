// Keep OAuth query parameters out of Next development request traces.
import { createServer } from "node:http";
import next from "next";
const hostname = "127.0.0.1",
  port = 3000;
if (
  process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:54321" ||
  process.env.NEXUS_DRIVE_ORIGIN !== "http://127.0.0.1:3000"
)
  throw Error("Expected local Drive and database origins");
const app = next({ dev: true, hostname, port });
await app.prepare();
const handle = app.getRequestHandler();
const upgrade = app.getUpgradeHandler();
const server = createServer((req, res) => {
  if (req.headers.host !== hostname + ":" + port)
    return res.writeHead(403).end();
  if (req.url?.startsWith("/drive-return?")) {
    const params = new URLSearchParams(req.url.slice(req.url.indexOf("?") + 1));
    const clean = new URLSearchParams();
    for (const k of ["code", "state", "error"])
      if (params.has(k)) clean.set(k, params.get(k));
    res.writeHead(303, {
      Location: "/drive-return#" + clean.toString(),
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    });
    return res.end();
  }
  return handle(req, res);
});
server.on("upgrade", (req, socket, head) => {
  if (
    req.headers.host !== hostname + ":" + port ||
    req.headers.origin !== process.env.NEXUS_DRIVE_ORIGIN
  )
    return socket.destroy();
  return upgrade(req, socket, head);
});
server.listen(port, hostname, () =>
  console.log("Nexus Drive test server ready on local port 3000"),
);
