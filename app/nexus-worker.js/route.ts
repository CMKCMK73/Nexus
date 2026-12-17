// Only document navigation to the workspace root receives a fallback.
// Never write a response, app data or a credential to browser caches.
const offline =
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nexus offline</title><style>body{background:#17181c;color:#f2f3f8;font:17px/1.55 system-ui;margin:12vh auto;max-width:28rem;padding:24px}b{color:#b4aaff}a{background:#5145bc;color:white;padding:12px 20px;display:inline-block;border-radius:10px;text-decoration:none}</style><main><b>// nexus</b><h1>You’re offline</h1><p>Reconnect to open your workspace. Messages and documents are unavailable on this screen.</p><a href="/">Try again</a></main></html>';
export function GET() {
  const script = `self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("fetch",event=>{
 const req=event.request;
 if(req.method!=="GET"||req.mode!=="navigate")return;
 const url=new URL(req.url);
 if(url.origin!==self.location.origin||url.pathname!=="/"||url.search)return;
 event.respondWith(fetch(req,{cache:"no-store"}).catch(()=>new Response(${JSON.stringify(offline)},{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"}})));
});`;
  return new Response(script, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
