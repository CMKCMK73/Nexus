import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { extname } from "node:path";
import { host, people, prepare } from "./lab-accounts.mjs";
const entries = new Map();
const types = {
  ".css": "text/css",
  ".js": "text/javascript",
  ".woff2": "font/woff2",
};
for (const file of readdirSync(".next/static", { recursive: true })) {
  const type = types[extname(file)];
  if (type)
    entries.set("/_next/static/" + file, [
      type,
      readFileSync(".next/static/" + file),
    ]);
}
const app = readFileSync(".next/server/app/index.html", "utf8");
if (
  ![...entries.values()].some(([, body]) =>
    body.includes("http://127.0.0.1:54321"),
  )
)
  throw Error("Run npm run build:local first");
const sdk = readFileSync(
  "node_modules/@supabase/supabase-js/dist/umd/supabase.js",
);
const heading =
  '<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">';
const home =
  heading +
  `<title>Nexus · Test club</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f5fb;color:#22263a;font:16px/1.55 system-ui}main{max-width:1000px;margin:7vh auto;padding:24px}
b{color:#5145bc}h1{font-size:clamp(30px,5vw,46px);line-height:1.12;letter-spacing:-.045em;margin:24px 0 12px}
section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:16px;margin:32px 0}
article{padding:24px;border:1px solid #dde0ee;background:white;border-radius:16px;display:flex;flex-direction:column;box-shadow:0 6px 20px #2c335006}
h2{font-size:20px;margin:4px 0}p{color:#505870}a{display:block;text-decoration:none;padding:12px;margin-top:auto;background:#5145bc;color:white;border-radius:10px;font-weight:600;text-align:center}a:hover{background:#382893}
li{margin:8px 0}small{font-weight:600;color:#535977}
</style><main><b>nexus</b> &nbsp; / &nbsp; Local preview
<h1>Try the test club</h1><p>Open two or three accounts in separate tabs in this browser. No passwords or email needed.</p>
<section>${people.map((p) => `<article><small>${p.label}</small><h2>${p.name}</h2><p>${p.help}</p><a href="http://${host}:${p.port}/enter" target="_blank" rel="noopener noreferrer">Open ${p.label} ↗</a></article>`).join("")}</section>
<h2>Try these together</h2><ol><li>In each tab, open <b>Messages → general</b>. Send a message, reply in a thread and add a reaction.</li>
<li>Compare the message box in <b>practice</b> and <b>announcements</b> across accounts.</li>
<li>As Owner, open <b>staff → Conversation details → Manage channel access</b>. Add Taylor, check the Guest tab, then remove Taylor.</li>
<li>In <b>Tasks</b>, assign Taylor a task in general. Try changing its status as Guest and checking the Owner tab.</li>
<li>Create a weekly <b>Calendar</b> event in general. Try a Guest RSVP and compare the two attendance views.</li>
<li>Publish a <b>Poll</b> in general. Vote as Guest, close it as Owner and refresh the results. Try a limited sign-up under <b>Forms</b>.</li>
<li>Post in announcements. As Guest, open <b>Notifications</b>, refresh, open the announcement and acknowledge it. As Owner, check its acknowledgments.</li></ol>
<p>On a phone, use <b>More</b> for additional sections. Use the search button to jump between pages.</p>
<p>These are starting permissions. Changes and messages persist locally. Anyone using this computer can open these test accounts. Use fictional content only.</p></main></html>`;
let lab;
function serve(port) {
  const expected = host + ":" + port;
  const role = people.find((p) => p.port === port);
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    const send = (type, body, status = 200) => {
      res.writeHead(status, { "Content-Type": type });
      res.end(body);
    };
    const reject = () => send("text/plain", "Unavailable", 403);
    if (req.headers.host !== expected) return reject();
    if (!lab) return send("text/plain", "Starting. Reload in a moment.", 503);
    const path = req.url.split("?")[0];
    if (
      req.method === "POST" &&
      path === "/session" &&
      role &&
      req.headers.origin === "http://" + expected &&
      req.headers["x-nexus-lab"] === "1"
    ) {
      try {
        const session = await lab.login(port);
        if (session) return send("application/json", JSON.stringify(session));
      } catch {}
      return reject();
    }
    if (req.method !== "GET") return reject();
    if (!role) return path === "/" ? send("text/html", home) : reject();
    if (path === "/api/calendar")
      return send("application/json", JSON.stringify({ enabled: false }));
    if (path === "/api/drive")
      return send("application/json", JSON.stringify({ state: "disabled" }));
    if (path === "/enter")
      return send(
        "text/html",
        heading +
          `<title>Nexus · ${role.label}</title><main style="font:18px system-ui;margin:12vh auto;max-width:480px"><p id="message">Opening ${role.name}’s workspace…</p><a href="http://${host}:3100/">Back to the test club</a></main><script src="/sdk.js"></script><script src="/enter.js"></script></html>`,
      );
    if (path === "/sdk.js") return send("text/javascript", sdk);
    if (path === "/enter.js")
      return send(
        "text/javascript",
        `
 (async()=>{
 const db=supabase.createClient(${JSON.stringify(lab.endpoint)},${JSON.stringify(lab.publicKey)});
 const {data}=await db.auth.getSession();
 if(data.session?.user.email!=="lab-${role.role}@example.test"){
 const response=await fetch("/session",{method:"POST",headers:{"X-Nexus-Lab":"1"}});
 if(!response.ok)throw Error();
 const result=await db.auth.setSession(await response.json());
 if(result.error)throw Error();
 }
 location.replace("/");
 })().catch(()=>{document.getElementById("message").textContent="Could not open this account. Check local Supabase, then reload to retry."});`,
      );
    if (path === "/")
      return send(
        "text/html",
        app
          .replace(/<link[^>]*rel="manifest"[^>]*>/g, "")
          .replace(
            /<title>.*?<\/title>/,
            "<title>Nexus · " + role.label + "</title>",
          ),
      );
    if (entries.has(path)) return send(...entries.get(path));
    return send("text/plain", "Not found", 404);
  });
  return new Promise((resolve, reject) =>
    server.once("error", reject).listen(port, host, resolve),
  );
}
try {
  await Promise.all([3100, ...people.map((p) => p.port)].map(serve));
  lab = await prepare();
  console.log("Nexus test club ready at http://127.0.0.1:3100");
} catch (e) {
  console.error(
    e.code === "EADDRINUSE"
      ? "Test club ports 3100–3103 are already in use."
      : "Could not start the local test club. Verify the Nexus local stack, migrations and synthetic accounts.",
  );
  process.exit(1);
}
