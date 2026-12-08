// Renderiza ferramentas/animacao/cena.html quadro a quadro com o Edge headless (DevTools Protocol)
// e entrega os quadros ao ffmpeg. Sem dependências: usa o WebSocket nativo do Node 22.
//
//   node renderizar.mjs --dados linha.json --saida video.mp4 [--audio narracao.wav] [--fps 30]
//   node renderizar.mjs --dados linha.json --fotos pasta --tempos 0.5,3,7   (quadros soltos em PNG)
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith("--")) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith("--") ? arr[i + 1] : true]);
  return acc;
}, []));
const AQUI = import.meta.dirname;
const fps = Number(args.fps || 30);
const dados = args.dados === "demo" ? null : JSON.parse(readFileSync(args.dados, "utf-8"));

const EDGE = [
  process.env.NAVEGADOR,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", // Linux (GitHub Actions)
].find((p) => p && existsSync(p));
if (!EDGE) throw new Error("Edge/Chrome não encontrado.");

const trabalho = mkdtempSync(path.join(tmpdir(), "anim-"));
let html = readFileSync(path.join(AQUI, "cena.html"), "utf-8");
if (dados) html = html.replace("</head>", `<script>window.DADOS = ${JSON.stringify(dados)};</script>\n</head>`);
const pagina = path.join(trabalho, "index.html");
writeFileSync(pagina, html);

const perfil = path.join(trabalho, "perfil");
const nav = spawn(EDGE, ["--headless=new", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check",
  "--disable-extensions", "--remote-debugging-port=0", `--user-data-dir=${perfil}`, "--window-size=1080,1920", "about:blank"], { stdio: "ignore" });

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
async function porta() {
  const arq = path.join(perfil, "DevToolsActivePort");
  for (let i = 0; i < 150; i++) { if (existsSync(arq)) { const p = readFileSync(arq, "utf-8").split("\n")[0].trim(); if (p) return p; } await espera(100); }
  throw new Error("O navegador não abriu a porta de depuração.");
}

let ws, seq = 0;
const pendentes = new Map();
const cdp = (method, params = {}) => new Promise((ok, falha) => {
  const id = ++seq; pendentes.set(id, { ok, falha }); ws.send(JSON.stringify({ id, method, params }));
});
const avaliar = async (expr) => {
  const r = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};

async function principal() {
  const p = await porta();
  const alvos = await (await fetch(`http://127.0.0.1:${p}/json/list`)).json();
  ws = new WebSocket(alvos.find((a) => a.type === "page").webSocketDebuggerUrl);
  await new Promise((ok, falha) => { ws.onopen = ok; ws.onerror = falha; });
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pendentes.has(m.id)) { const { ok, falha } = pendentes.get(m.id); pendentes.delete(m.id); m.error ? falha(new Error(m.error.message)) : ok(m.result); } };

  await cdp("Emulation.setDeviceMetricsOverride", { width: 1080, height: 1920, deviceScaleFactor: 1, mobile: false });
  await cdp("Page.enable");
  await cdp("Page.navigate", { url: pathToFileURL(pagina).href });
  for (let i = 0; i < 300 && !(await avaliar("window.pronto === true").catch(() => false)); i++) await espera(100);
  const total = await avaliar("(window.DADOS || {cenas:[{fim:0}]}).cenas.at(-1).fim || 96");

  const foto = async (t, formato = "jpeg") => {
    await avaliar(`window.render(${t.toFixed(4)}); 1`);
    const r = await cdp("Page.captureScreenshot", { format: formato, quality: formato === "jpeg" ? 93 : undefined, optimizeForSpeed: true });
    return Buffer.from(r.data, "base64");
  };

  if (args.fotos) {
    mkdirSync(args.fotos, { recursive: true });
    const tempos = String(args.tempos || "1").split(",").map(Number);
    for (const [k, t] of tempos.entries()) writeFileSync(path.join(args.fotos, `quadro_${String(k).padStart(2, "0")}.png`), await foto(t, "png"));
    console.log(`${tempos.length} quadro(s) em ${args.fotos}`);
    return;
  }

  const n = Math.ceil(total * fps);
  const ff = ["-y", "-v", "error", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "mjpeg", "-i", "-"];
  if (args.audio) ff.push("-i", args.audio);
  ff.push("-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p", "-r", String(fps), "-movflags", "+faststart");
  if (args.audio) ff.push("-c:a", "aac", "-b:a", "192k", "-shortest");
  ff.push(args.saida);
  const enc = spawn("ffmpeg", ff, { stdio: ["pipe", "inherit", "inherit"] });
  const fimEnc = new Promise((ok, falha) => enc.on("close", (c) => (c === 0 ? ok() : falha(new Error(`ffmpeg saiu com ${c}`)))));
  const t0 = Date.now();
  for (let k = 0; k < n; k++) {
    const buf = await foto(k / fps);
    if (!enc.stdin.write(buf)) await new Promise((r) => enc.stdin.once("drain", r));
    if (k % (fps * 5) === 0) process.stdout.write(`\r  quadro ${k}/${n} (${Math.round((Date.now() - t0) / 1000)} s)`);
  }
  enc.stdin.end();
  await fimEnc;
  console.log(`\r  ${n} quadros em ${Math.round((Date.now() - t0) / 1000)} s → ${args.saida}`);
}

try { await principal(); }
finally {
  try { ws?.close(); } catch {}
  nav.kill();
  await espera(500);
  try { rmSync(trabalho, { recursive: true, force: true }); } catch {}
}
