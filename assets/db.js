// Gemeinsame Funktionen: Speicher (JSON-Datei im GitHub-Repo), Bewertung, Formatierung, QR.
const REPO = { owner: "Lumpi75", repo: "makita-akku-monitor", branch: "main", path: "data/messungen.json" };
const PAGES_BASE = "https://lumpi75.github.io/makita-akku-monitor/";
const TOKEN_KEY = "makita_gh_token";

const $ = (id) => document.getElementById(id);
const num = (s) => { if (typeof s === "number") return s; const m = String(s ?? "").match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
const de = (n, d) => (n === null || n === undefined || isNaN(n)) ? "–" : Number(n).toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtDate = (iso, withTime = true) => { if (!iso) return "–"; const d = new Date(iso);
  return withTime ? d.toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }) : d.toLocaleDateString("de-DE"); };
const normId = (s) => String(s || "").replace(/[^0-9A-Fa-f]/g, "").toUpperCase();
const prettyId = (id) => normId(id).replace(/(..)(?=.)/g, "$1 ");
const akkuUrl = (id) => PAGES_BASE + "akku.html?id=" + normId(id);

function getToken() { return localStorage.getItem(TOKEN_KEY) || ""; }
function setToken(t) { t ? localStorage.setItem(TOKEN_KEY, t.trim()) : localStorage.removeItem(TOKEN_KEY); }

const apiUrl = () => `https://api.github.com/repos/${REPO.owner}/${REPO.repo}/contents/${REPO.path}`;
function ghHeaders(extra = {}) {
  const h = { "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...extra };
  const t = getToken(); if (t) h.Authorization = "Bearer " + t;
  return h;
}
function b64ToUtf8(b64) { const bin = atob(b64.replace(/\s/g, "")); return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))); }
function utf8ToB64(str) { const bytes = new TextEncoder().encode(str); let bin = ""; bytes.forEach(b => bin += String.fromCharCode(b)); return btoa(bin); }
function serialize(records) { return "[\n" + records.map(r => JSON.stringify(r)).join(",\n") + "\n]\n"; }

// Lädt alle Messungen. Gibt { records, sha } zurück.
async function loadAll() {
  try {
    const r = await fetch(apiUrl() + "?ref=" + REPO.branch + "&t=" + Date.now(), { headers: ghHeaders(), cache: "no-store" });
    if (r.ok) { const j = await r.json(); return { records: JSON.parse(b64ToUtf8(j.content) || "[]"), sha: j.sha }; }
    console.warn("GitHub-API antwortet mit " + r.status + ", nutze Pages-Kopie");
  } catch (e) { console.warn(e); }
  // Ausweichweg (z. B. Abfragelimit erreicht): die von GitHub Pages ausgelieferte Datei
  const r2 = await fetch("data/messungen.json?t=" + Date.now(), { cache: "no-store" });
  if (!r2.ok) throw new Error("Daten konnten nicht geladen werden (" + r2.status + ")");
  return { records: await r2.json(), sha: null };
}

// Hängt eine Messung an die Datei im Repo an (mit Wiederholung bei gleichzeitigen Änderungen).
async function saveRecord(rec) {
  if (!getToken()) throw new Error("Kein GitHub-Zugang eingerichtet");
  for (let attempt = 1; attempt <= 3; attempt++) {
    const g = await fetch(apiUrl() + "?ref=" + REPO.branch + "&t=" + Date.now(), { headers: ghHeaders(), cache: "no-store" });
    if (g.status === 401) throw new Error("GitHub-Zugang ungültig oder abgelaufen");
    if (!g.ok) throw new Error("Lesen fehlgeschlagen (" + g.status + ")");
    const j = await g.json();
    const records = JSON.parse(b64ToUtf8(j.content) || "[]");
    records.push(rec);
    const p = await fetch(apiUrl(), { method: "PUT", headers: ghHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ message: `Messung ${rec.model || "Akku"} ${prettyId(rec.id)} (${rec.action})`,
        content: utf8ToB64(serialize(records)), sha: j.sha, branch: REPO.branch }) });
    if (p.ok) return records.length;
    if (p.status === 409 || p.status === 422) continue;
    if (p.status === 403 || p.status === 404) throw new Error("Zugang hat keine Schreibrechte für das Repo");
    throw new Error("Speichern fehlgeschlagen (" + p.status + ")");
  }
  throw new Error("Speichern nach 3 Versuchen fehlgeschlagen");
}

async function checkToken() {
  const r = await fetch(`https://api.github.com/repos/${REPO.owner}/${REPO.repo}`, { headers: ghHeaders() });
  if (!r.ok) return { ok: false, msg: "Zugang ungültig (" + r.status + ")" };
  const j = await r.json();
  return j.permissions && j.permissions.push ? { ok: true, msg: "Zugang OK – Speichern möglich" } : { ok: false, msg: "Zugang gültig, aber ohne Schreibrecht für das Repo" };
}

// Bewertung einer Messung -> { level: ok|warn|bad, verdict, checks:[[level,text]], reco:[] }
function evaluate(rec) {
  const checks = [], reco = []; let bad = 0, warn = 0;
  const add = (lv, t) => { checks.push([lv, t]); if (lv === "bad") bad++; if (lv === "warn") warn++; };
  const cells = (rec.cells || []).filter(v => !isNaN(v));
  const vmin = Math.min(...cells), vmax = Math.max(...cells);

  if (rec.locked) add("bad", "Akku ist gesperrt. Ladegerät und Werkzeug verweigern den Betrieb.");
  else add("ok", "Akku ist entsperrt. Ladegerät-Prüfungen bestanden.");

  if (!cells.length) add("warn", "Keine Zellspannungen gelesen.");
  else if (vmin < 2.5) add("bad", `Tiefentladene Zelle (${de(vmin, 3)} V). Nicht laden, Brandgefahr.`);
  else if (vmin < 3.0) add("warn", `Sehr niedrige Zellspannung (${de(vmin, 3)} V).`);
  else add("ok", `Alle Zellen im normalen Bereich (${de(vmin, 3)}–${de(vmax, 3)} V).`);

  if (!isNaN(rec.imb_mv)) {
    if (rec.imb_mv <= 30) add("ok", `Zellen gut ausgeglichen (${de(rec.imb_mv, 0)} mV Abweichung).`);
    else if (rec.imb_mv <= 100) add("warn", `Zellen leicht unausgeglichen (${de(rec.imb_mv, 0)} mV).`);
    else add("bad", `Starke Zell-Abweichung (${de(rec.imb_mv, 0)} mV). Verbindungen prüfen.`);
  }
  if (!isNaN(rec.health)) {
    if (rec.health >= 3) add("ok", `Health ${de(rec.health, 1)} von 4.`);
    else if (rec.health >= 2) add("warn", `Health nur ${de(rec.health, 1)} von 4. Kapazität spürbar gesunken.`);
    else add("bad", `Health ${de(rec.health, 1)} von 4. Akku stark verschlissen.`);
  }
  if (!isNaN(rec.cycles)) {
    if (rec.cycles < 300) add("ok", `${rec.cycles} Ladezyklen. Noch viel Lebensdauer übrig.`);
    else if (rec.cycles < 600) add("warn", `${rec.cycles} Ladezyklen. Mittleres Alter.`);
    else add("warn", `${rec.cycles} Ladezyklen. Hoher Verschleiß wahrscheinlich.`);
  }
  const tMax = Math.max(isNaN(rec.t_cell) ? -99 : rec.t_cell, isNaN(rec.t_fet) ? -99 : rec.t_fet);
  if (tMax > -99) {
    if (tMax <= 40) add("ok", `Temperatur unauffällig (${de(tMax, 1)} °C).`);
    else if (tMax <= 55) add("warn", `Erhöhte Temperatur (${de(tMax, 1)} °C). Abkühlen lassen.`);
    else add("bad", `Zu heiß (${de(tMax, 1)} °C). Nicht benutzen, nicht laden.`);
  }
  if (!isNaN(rec.od_pct) || !isNaN(rec.ol_pct)) {
    const t = `Tiefentladungen ${rec.od_n ?? "?"} (${de(rec.od_pct, 1)} %), Überlastungen ${rec.ol_n ?? "?"} (${de(rec.ol_pct, 1)} %).`;
    if ((rec.od_pct || 0) > 20 || (rec.ol_pct || 0) > 20) add("warn", t + " Akku wurde oft hart beansprucht."); else add("ok", t);
  }
  if (rec.cell_failure) add("bad", "BMS meldet einen Zellfehler.");
  if (rec.n40 && !rec.locked) add("warn", `Alter Fehlercode ${rec.n40} gespeichert. Blockiert das Laden nicht, lässt sich mit „Alles zurücksetzen“ löschen.`);

  const level = bad ? "bad" : warn ? "warn" : "ok";
  const verdict = bad ? "Nicht in Ordnung. Akku nicht benutzen, bevor die rot markierten Punkte geklärt sind."
    : warn ? "Bedingt in Ordnung. Benutzbar, aber die gelb markierten Punkte im Blick behalten."
    : "In Ordnung. Der Akku zeigt keine Auffälligkeiten.";
  if (rec.locked && cells.length && vmin >= 2.5) reco.push("Am Prüfplatz mit „Alles zurücksetzen“ entsperren, wenn die Zellen in Ordnung sind.");
  if (cells.length && vmin < 2.5) reco.push("Tiefentladene Zellen nicht mehr laden. Zellen tauschen oder Akku fachgerecht entsorgen.");
  if (!bad) {
    reco.push("Erste Ladung im Makita-Ladegerät unter Aufsicht, auf nicht brennbarer Unterlage.");
    reco.push("Bei Hitze, Geruch oder Aufblähen sofort abstecken und nicht weiter benutzen.");
    reco.push("Danach einmal unter Last benutzen und erneut auslesen. Sperrt er sich wieder, liegt ein echter Defekt vor.");
  }
  if (rec.action !== "lesen") reco.push("Gibt der Akku trotz „entsperrt“ keinen Strom ab, kann innen eine Sicherung durchgebrannt sein.");
  return { level, verdict, checks, reco };
}
const LEVEL_TXT = { ok: "In Ordnung", warn: "Bedingt", bad: "Nicht OK" };
const ACTION_TXT = { lesen: "Ausgelesen", zuruecksetzen: "Zurückgesetzt", entsperren: "Entsperrt" };

function pill(text, cls) { const s = document.createElement("span"); s.className = "pill " + (cls || "idle"); s.textContent = text; return s; }

// QR-Code als SVG (Bibliothek qrcode-generator wird bei Bedarf nachgeladen)
function loadScriptOnce(src) {
  return new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) { res(); return; }
    const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("Laden fehlgeschlagen: " + src)); document.head.appendChild(s); });
}
async function qrSvg(text) {
  await loadScriptOnce("https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js");
  const q = qrcode(0, "M"); q.addData(text); q.make();
  return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

// Zugang-Dialog (auf allen Seiten gleich)
function storeStatusEl(el) {
  const t = getToken();
  el.textContent = t ? "Speichern: an" : "Speichern: aus";
  el.className = "pill store " + (t ? "ok" : "idle");
  el.style.cursor = "pointer"; el.title = "GitHub-Zugang einrichten";
  el.onclick = openTokenDialog;
}
function openTokenDialog() {
  let d = $("tokenDialog");
  if (!d) {
    d = document.createElement("dialog"); d.id = "tokenDialog";
    d.innerHTML = `<h2>Speichern auf GitHub einrichten</h2>
      <p class="note">Messungen werden in <span class="mono">${REPO.path}</span> im Repo <b>${REPO.owner}/${REPO.repo}</b> gespeichert. Dafür braucht dieser Browser einmalig einen GitHub-Zugangsschlüssel. Er wird nur hier in Chrome gespeichert.</p>
      <ol class="note">
        <li>Auf GitHub: <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Neuen Zugangsschlüssel anlegen</a> (Fine-grained token).</li>
        <li>Name z. B. „Akku-Monitor“, Ablauf nach Wunsch.</li>
        <li>Repository access: <b>Only select repositories</b> → <b>${REPO.repo}</b>.</li>
        <li>Permissions → Repository → <b>Contents: Read and write</b>.</li>
        <li>Generate token, kopieren und hier einfügen.</li>
      </ol>
      <p><input type="password" id="tokenInput" placeholder="github_pat_…" style="width:100%"></p>
      <p id="tokenMsg" class="note"></p>
      <div class="row"><button class="primary" id="tokenSave">Speichern &amp; prüfen</button><button id="tokenDel">Zugang entfernen</button><button id="tokenClose">Schließen</button></div>`;
    document.body.appendChild(d);
    $("tokenClose").onclick = () => d.close();
    $("tokenDel").onclick = () => { setToken(""); $("tokenMsg").textContent = "Zugang entfernt."; refreshStoreStatus(); };
    $("tokenSave").onclick = async () => {
      const v = $("tokenInput").value.trim(); if (!v) return;
      setToken(v); $("tokenInput").value = ""; $("tokenMsg").textContent = "Prüfe …";
      const r = await checkToken(); $("tokenMsg").textContent = r.msg;
      if (!r.ok) setToken("");
      refreshStoreStatus();
    };
  }
  $("tokenMsg").textContent = getToken() ? "Ein Zugang ist eingerichtet." : "";
  d.showModal();
}
function refreshStoreStatus() { document.querySelectorAll(".store").forEach(storeStatusEl); }

function navHtml(active) {
  const a = (href, txt, k) => `<a href="${href}" class="${active === k ? "active" : ""}">${txt}</a>`;
  return a("index.html", "Prüfplatz", "pruef") + a("uebersicht.html", "Übersicht", "list") + `<span class="spacer"></span><span class="pill store"></span>`;
}
function initNav(active) { const n = document.querySelector(".nav"); if (n) { n.innerHTML = navHtml(active); refreshStoreStatus(); } }
