// LilieVET Monitor
// Revisa la landing, la app y Supabase. Si algo falla 2 veces seguidas,
// manda un correo con Resend; cuando se recupera, manda otro.
// GET /            -> página de estado (pública, sin datos sensibles)
// GET /healthz     -> 200 si el monitor está vivo
// GET /check?token=CHECK_TOKEN -> corre la revisión (la llama el cron)

const http = require("http");

const PORT = process.env.PORT || 3000;
const CHECK_TOKEN = process.env.CHECK_TOKEN || "";
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const ALERT_TO = process.env.ALERT_TO || "hola@lilievet.com";
const ALERT_FROM = process.env.ALERT_FROM || "LilieVET Monitor <monitor@lilievet.com>";
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "";
const FAILS_BEFORE_ALERT = 2;
const TIMEOUT_MS = 10000;

const targets = [
  { id: "landing", name: "Página (lilievet.com)", url: "https://lilievet.com" },
  { id: "app", name: "App (app.lilievet.com)", url: "https://app.lilievet.com" },
];
if (SUPABASE_URL && SUPABASE_ANON_KEY) {
  targets.push({
    id: "supabase",
    name: "Base de datos y login (Supabase)",
    url: `${SUPABASE_URL}/auth/v1/health`,
    headers: { apikey: SUPABASE_ANON_KEY },
  });
}

// Estado en memoria (si el servicio se reinicia, empieza como "sin revisar").
const state = Object.fromEntries(
  targets.map((t) => [t.id, { up: null, fails: 0, alerted: false, lastCheck: null, lastError: null, ms: null }])
);

async function probe(t) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  const start = Date.now();
  try {
    const res = await fetch(t.url, { headers: t.headers || {}, signal: ctrl.signal, redirect: "follow" });
    const ms = Date.now() - start;
    if (res.status >= 200 && res.status < 400) return { ok: true, ms };
    return { ok: false, ms, error: `Respondió con código ${res.status}` };
  } catch (e) {
    const ms = Date.now() - start;
    return { ok: false, ms, error: e.name === "AbortError" ? `No respondió en ${TIMEOUT_MS / 1000} s` : e.message };
  } finally {
    clearTimeout(timer);
  }
}

async function sendEmail(subject, text) {
  if (!RESEND_API_KEY) {
    console.log("[sin RESEND_API_KEY] " + subject);
    return;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: ALERT_FROM, to: [ALERT_TO], subject, text }),
    });
    if (!res.ok) console.error("Resend error", res.status, await res.text());
  } catch (e) {
    console.error("Resend error", e.message);
  }
}

function hora(d) {
  return d.toLocaleString("es-MX", { timeZone: "America/Mexico_City", dateStyle: "short", timeStyle: "short" });
}

async function runChecks() {
  const results = await Promise.all(targets.map(async (t) => [t, await probe(t)]));
  const now = new Date();
  for (const [t, r] of results) {
    const s = state[t.id];
    s.lastCheck = now;
    s.ms = r.ms;
    if (r.ok) {
      if (s.alerted) {
        await sendEmail(
          `✅ Se recuperó: ${t.name}`,
          `${t.name} volvió a funcionar a las ${hora(now)}.\n\n${t.url}`
        );
      }
      Object.assign(s, { up: true, fails: 0, alerted: false, lastError: null });
    } else {
      s.fails += 1;
      s.lastError = r.error;
      s.up = false;
      if (s.fails >= FAILS_BEFORE_ALERT && !s.alerted) {
        s.alerted = true;
        await sendEmail(
          `🔴 Caído: ${t.name}`,
          `${t.name} no está funcionando (revisado a las ${hora(now)}).\n\nMotivo: ${r.error}\nDirección: ${t.url}\n\nTe aviso por aquí cuando se recupere.`
        );
      }
    }
  }
  return targets.map((t) => ({ name: t.name, up: state[t.id].up, error: state[t.id].lastError, ms: state[t.id].ms }));
}

function statusPage() {
  const rows = targets
    .map((t) => {
      const s = state[t.id];
      const [label, color] =
        s.up === null ? ["Sin revisar aún", "#8a8a8a"] : s.up ? ["Funcionando", "#1f9d55"] : ["Con problemas", "#d64545"];
      return `<li><span class="dot" style="background:${color}"></span><div><strong>${t.name}</strong><small>${label}${
        s.lastCheck ? " · revisado " + hora(s.lastCheck) : ""
      }</small></div></li>`;
    })
    .join("");
  const allUp = targets.every((t) => state[t.id].up === true);
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="60"><title>Estado de LilieVET</title>
<style>body{font-family:system-ui,sans-serif;background:#faf7f2;color:#222;margin:0;padding:32px 16px}
main{max-width:520px;margin:auto}h1{font-size:1.4rem;margin:0 0 4px}p{color:#555;margin:0 0 24px}
ul{list-style:none;padding:0;margin:0;background:#fff;border-radius:14px;box-shadow:0 1px 4px #0001}
li{display:flex;gap:12px;align-items:center;padding:16px;border-bottom:1px solid #eee}li:last-child{border:0}
.dot{width:12px;height:12px;border-radius:50%;flex:none}small{display:block;color:#666;margin-top:2px}</style></head>
<body><main><h1>Estado de LilieVET</h1><p>${allUp ? "Todo funciona con normalidad." : "Revisando servicios."}</p><ul>${rows}</ul></main></body></html>`;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/healthz") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    return res.end("ok");
  }
  if (url.pathname === "/check") {
    const token = url.searchParams.get("token") || req.headers["x-check-token"];
    if (!CHECK_TOKEN || token !== CHECK_TOKEN) {
      res.writeHead(401, { "Content-Type": "text/plain" });
      return res.end("no autorizado");
    }
    const summary = await runChecks();
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify(summary));
  }
  if (url.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(statusPage());
  }
  res.writeHead(404);
  res.end();
});

server.listen(PORT, "0.0.0.0", () => console.log(`LilieVET Monitor escuchando en ${PORT}`));
