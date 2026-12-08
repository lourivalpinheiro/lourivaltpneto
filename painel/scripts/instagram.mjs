// Publicação no Instagram pelo Composio (API REST v3.1, sem SDK).
//
//   node painel/scripts/instagram.mjs conectar             gera o link para autorizar a conta do Instagram no Composio
//   node painel/scripts/instagram.mjs status               mostra se a conta está conectada e qual é
//   node painel/scripts/instagram.mjs ferramentas          mostra os parâmetros atuais das ferramentas usadas (conferência)
//   node painel/scripts/instagram.mjs publicar 2026-12-08  mostra o que seria publicado (não publica)
//   node painel/scripts/instagram.mjs publicar 2026-12-08 --confirmar   publica de verdade (o post precisa estar aprovado)
//   node painel/scripts/instagram.mjs publicar posts/_avulsos/<pasta> [--confirmar]   post avulso, fora do calendário
//
// O sincronizador (scripts/sincronizar.mjs) chama publicar() sozinho: posts aprovados do dia saem às 19h
// (PUBLICAR_HORA no .env). As imagens vão para o R2 em JPEG e o Instagram as baixa por links assinados.
// Precisa no .env: COMPOSIO_API_KEY e as chaves do R2.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { RAIZ, banco, carregarEnv, r2 } from "./_comum.mjs";

const API = "https://backend.composio.dev/api/v3.1";
const USUARIO = "lourivaltpneto"; // user_id da conexão no Composio
const FERRAMENTAS = ["INSTAGRAM_GET_USER_INFO", "INSTAGRAM_POST_IG_USER_MEDIA", "INSTAGRAM_CREATE_CAROUSEL_CONTAINER",
  "INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH", "INSTAGRAM_GET_IG_MEDIA"];

async function api(metodo, caminho, corpo) {
  const chave = process.env.COMPOSIO_API_KEY;
  if (!chave) throw new Error("Falta COMPOSIO_API_KEY no .env");
  const r = await fetch(`${API}${caminho}`, {
    method: metodo,
    headers: { "x-api-key": chave, ...(corpo ? { "Content-Type": "application/json" } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const txt = await r.text();
  let d;
  try { d = JSON.parse(txt); } catch { d = { bruto: txt }; }
  if (!r.ok) throw new Error(`Composio ${metodo} ${caminho.split("?")[0]}: ${r.status} ${d?.error?.message ?? txt.slice(0, 300)}`);
  return d;
}

async function contaConectada() {
  const d = await api("GET", `/connected_accounts?toolkit_slugs=instagram&user_ids=${USUARIO}&order_by=updated_at`);
  return (d.items ?? []).find((c) => c.status === "ACTIVE" && !c.is_disabled) ?? null;
}

let contaCache = null;
async function executar(slug, args) {
  contaCache ??= await contaConectada();
  if (!contaCache) throw new Error("Instagram não conectado: rode  node painel/scripts/instagram.mjs conectar");
  const d = await api("POST", `/tools/execute/${slug}`, { connected_account_id: contaCache.id, user_id: USUARIO, arguments: args });
  if (!d.successful) throw new Error(`${slug}: ${typeof d.error === "string" ? d.error : JSON.stringify(d.error ?? d).slice(0, 500)}`);
  return d.data ?? {};
}

/** O formato de `data` varia entre ferramentas: procura o primeiro campo com o nome pedido. */
function achar(obj, nome) {
  if (!obj || typeof obj !== "object") return undefined;
  if (obj[nome] != null && typeof obj[nome] !== "object") return String(obj[nome]);
  for (const v of Object.values(obj)) { const r = achar(v, nome); if (r) return r; }
  return undefined;
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ publicar
function midiasLocais(pasta, formato) {
  const dir = path.join(RAIZ, pasta);
  const arqs = readdirSync(dir).sort();
  if (formato === "animacao" || formato === "reels") {
    if (!arqs.includes("video.mp4")) throw new Error("O post não tem video.mp4.");
    return { tipo: "reels", arquivos: [path.join(dir, "video.mp4")], capa: arqs.includes("capa.png") ? path.join(dir, "capa.png") : null };
  }
  const imagens = arqs.filter((n) => /^(\d\d|post)\.png$/.test(n)).map((n) => path.join(dir, n));
  if (!imagens.length) throw new Error("O post não tem arte (PNG).");
  if (imagens.length > 10) throw new Error("Carrossel com mais de 10 imagens.");
  return { tipo: imagens.length === 1 ? "imagem" : "carrossel", arquivos: imagens };
}

function paraJpeg(png, destino) {
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", png, "-q:v", "2", destino]);
  return readFileSync(destino);
}

/** Sobe as mídias ao R2, cria o contêiner no Instagram e publica. prefixo = pasta temporária no R2. */
async function enviarAoInstagram(m, legenda, prefixo, log) {
  const arm = r2();
  if (!arm) throw new Error("R2 sem chaves no .env: o Instagram precisa baixar as imagens de um link.");
  const tmp = mkdtempSync(path.join(os.tmpdir(), "ig-"));
  const links = [];
  try {
    for (const [i, arq] of m.arquivos.entries()) {
      const ehVideo = arq.endsWith(".mp4");
      const nome = ehVideo ? "video.mp4" : `${String(i + 1).padStart(2, "0")}.jpg`;
      const corpo = ehVideo ? readFileSync(arq) : paraJpeg(arq, path.join(tmp, nome));
      const chave = `${prefixo}/${nome}`;
      await arm.enviar(chave, corpo, ehVideo ? "video/mp4" : "image/jpeg");
      links.push(await arm.assinar(chave));
    }
    if (m.capa) { await arm.enviar(`${prefixo}/capa.jpg`, paraJpeg(m.capa, path.join(tmp, "capa.jpg")), "image/jpeg"); }
  } finally { rmSync(tmp, { recursive: true, force: true }); }

  const eu = await executar("INSTAGRAM_GET_USER_INFO", { ig_user_id: "me" });
  const ig = achar(eu, "id");
  if (!ig) throw new Error("Não consegui ler o id da conta do Instagram.");
  log(`  conta: @${achar(eu, "username") ?? "?"}`);

  let criacao;
  if (m.tipo === "imagem") {
    criacao = achar(await executar("INSTAGRAM_POST_IG_USER_MEDIA", { ig_user_id: ig, image_url: links[0], caption: legenda }), "id");
  } else if (m.tipo === "carrossel") {
    const filhos = [];
    for (const u of links) filhos.push(achar(await executar("INSTAGRAM_POST_IG_USER_MEDIA", { ig_user_id: ig, image_url: u, is_carousel_item: true }), "id"));
    if (filhos.some((f) => !f)) throw new Error("Falha ao criar os itens do carrossel.");
    criacao = achar(await executar("INSTAGRAM_CREATE_CAROUSEL_CONTAINER", { ig_user_id: ig, children: filhos, caption: legenda }), "id");
  } else {
    const args = { ig_user_id: ig, video_url: links[0], media_type: "REELS", caption: legenda, share_to_feed: true };
    if (m.capa) args.cover_url = await arm.assinar(`${prefixo}/capa.jpg`);
    criacao = achar(await executar("INSTAGRAM_POST_IG_USER_MEDIA", args), "id");
  }
  if (!criacao) throw new Error("O Instagram não devolveu o contêiner da publicação.");
  log(`  contêiner ${criacao} criado; publicando…`);

  let pub, ultimoErro;
  for (let t = 0; t < 6 && !pub; t++) {
    try {
      pub = await executar("INSTAGRAM_POST_IG_USER_MEDIA_PUBLISH", { ig_user_id: ig, creation_id: criacao, max_wait_seconds: m.tipo === "reels" ? 300 : 120 });
    } catch (e) {
      ultimoErro = e;
      if (!/9007|not ready|FINISHED|IN_PROGRESS/i.test(e.message)) throw e;
      await espera(20000); // mídia ainda processando
    }
  }
  if (!pub) throw ultimoErro ?? new Error("Publicação não concluída.");
  const mediaId = achar(pub, "id");
  let permalink = null;
  try { permalink = achar(await executar("INSTAGRAM_GET_IG_MEDIA", { ig_media_id: mediaId, fields: "permalink" }), "permalink") ?? null; } catch { /* opcional */ }

  const info = { estado: "publicado", media_id: mediaId, permalink, publicado_em: new Date().toISOString() };
  for (const n of [...links.keys()].map((i) => (m.tipo === "reels" ? "video.mp4" : `${String(i + 1).padStart(2, "0")}.jpg`)).concat(m.capa ? ["capa.jpg"] : []))
    await arm.apagar(`${prefixo}/${n}`).catch(() => {});
  log(`  publicado: ${permalink ?? mediaId}`);
  return info;
}

/** Lê o post do banco e mostra (ou publica) no Instagram. Devolve { permalink, media_id } quando publica. */
export async function publicar(data, { confirmar = false, log = console.log } = {}) {
  const sql = banco();
  try {
    const [p] = await sql`select data::text, pasta, formato, status, legenda, instagram from painel.posts where data = ${data}`;
    if (!p) throw new Error(`Nenhum post no painel para ${data}.`);
    if (p.instagram?.media_id) throw new Error(`Já publicado: ${p.instagram.permalink ?? p.instagram.media_id}`);
    const legenda = (p.legenda ?? "").trim();
    if (!legenda) throw new Error("Legenda vazia.");
    if (legenda.length > 2200) throw new Error(`Legenda com ${legenda.length} caracteres (máximo 2.200).`);
    if ((legenda.match(/#[\p{L}\p{N}_]+/gu) ?? []).length > 30) throw new Error("Mais de 30 hashtags.");
    const m = midiasLocais(p.pasta, p.formato);

    log(`${p.pasta}: ${m.tipo}, ${m.arquivos.length} arquivo(s), legenda com ${legenda.length} caracteres`);
    log(`  status no painel: ${p.status}
  arquivos: ${m.arquivos.map((a) => path.relative(RAIZ, a)).join(", ")}
  legenda:
${legenda}`);
    if (!confirmar) { log("(prévia: nada foi publicado; use --confirmar)"); return null; }
    if (p.status !== "aprovado") throw new Error(`O post de ${data} está "${p.status}": aprove no painel antes de publicar.`);

    // trava: um único publicador por post
    const [trava] = await sql`
      update painel.posts set instagram = ${sql.json({ estado: "publicando", desde: new Date().toISOString() })}
      where data = ${data} and status = 'aprovado'
        and (instagram is null or instagram->>'estado' = 'erro' or (instagram->>'desde')::timestamptz < now() - interval '30 minutes')
      returning data`;
    if (!trava) throw new Error("Outro processo já está publicando este post.");

    try {
      const info = await enviarAoInstagram(m, legenda, `publicar/${data}`, log);
      await sql`update painel.posts set status = 'publicado', instagram = ${sql.json(info)}, pendente_local = true, atualizado_em = now() where data = ${data}`;
      return info;
    } catch (e) {
      await sql`update painel.posts set instagram = ${sql.json({ estado: "erro", erro: String(e.message).slice(0, 1000), em: new Date().toISOString() })} where data = ${data}`;
      throw e;
    }
  } finally {
    await sql.end();
  }
}

/** Post avulso, fora do calendário e do painel (ex.: posts/_avulsos/2026-12-08_oracao). Publica só com --confirmar. */
export async function publicarPasta(pasta, { confirmar = false, log = console.log } = {}) {
  const rel = path.relative(RAIZ, path.resolve(RAIZ, pasta)).replaceAll("\\", "/");
  const dir = path.join(RAIZ, rel);
  if (!existsSync(path.join(dir, "conteudo.json"))) throw new Error(`Não achei ${rel}/conteudo.json`);
  const c = JSON.parse(readFileSync(path.join(dir, "conteudo.json"), "utf-8"));
  if (c.instagram?.media_id) throw new Error(`Já publicado: ${c.instagram.permalink ?? c.instagram.media_id}`);
  const legenda = readFileSync(path.join(dir, "legenda.txt"), "utf-8").trim();
  if (!legenda || legenda.length > 2200) throw new Error("Legenda vazia ou com mais de 2.200 caracteres.");
  const m = midiasLocais(rel, c.formato);
  log(`${rel}: ${m.tipo}, ${m.arquivos.length} arquivo(s)
  legenda:
${legenda}`);
  if (!confirmar) { log("(prévia: nada foi publicado; use --confirmar)"); return null; }
  const info = await enviarAoInstagram(m, legenda, `publicar/avulso-${path.basename(rel)}`, log);
  writeFileSync(path.join(dir, "conteudo.json"), JSON.stringify({ ...c, status: "publicado", instagram: info }, null, 2), "utf-8");
  return info;
}

/** Posts aprovados de hoje que ainda não saíram, a partir da hora marcada (horário de Brasília). */
const avisouPausa = new Set();
export async function publicarDoDia(log = console.log) {
  const agora = new Date();
  const hoje = agora.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const hora = Number(agora.toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }));
  if (hora < Number(process.env.PUBLICAR_HORA || 19) || !process.env.COMPOSIO_API_KEY) return;
  const sql = banco();
  let datas;
  try {
    // pausa pelo painel (autor ou assistente): nada sai automaticamente até retomar
    const [cfg] = await sql`select valor from painel.config where chave = 'publicacao'`;
    if (cfg?.valor?.pausada) {
      const [espera] = await sql`select 1 from painel.posts where data = ${hoje} and status = 'aprovado' and instagram is null`;
      if (espera && !avisouPausa.has(hoje)) { log(`publicação pausada (${cfg.valor.motivo || "sem motivo"}): o post aprovado de ${hoje} não sai.`); avisouPausa.add(hoje); }
      return;
    }
    datas = await sql`select data::text from painel.posts where data = ${hoje} and status = 'aprovado'
                      and (instagram is null or (instagram->>'estado' = 'publicando' and (instagram->>'desde')::timestamptz < now() - interval '30 minutes'))`;
  } finally { await sql.end(); }
  for (const { data } of datas) {
    log(`publicando no Instagram: ${data}`);
    try { await publicar(data, { confirmar: true, log }); } catch (e) { log(`  erro ao publicar ${data}: ${e.message}`); }
  }
}

// ------------------------------------------------------------------ linha de comando
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  carregarEnv();
  const [cmd, arg] = process.argv.slice(2);
  try {
    if (cmd === "conectar") {
      const cfgs = await api("GET", "/auth_configs?toolkit_slug=instagram&limit=50");
      let cfg = (cfgs.items ?? []).find((c) => c.status === "ENABLED" && c.is_composio_managed);
      if (!cfg) {
        const novo = await api("POST", "/auth_configs", { toolkit: { slug: "instagram" }, auth_config: { type: "use_composio_managed_auth" } });
        cfg = { id: novo.auth_config?.id ?? novo.id };
      }
      const link = await api("POST", "/connected_accounts/link", { auth_config_id: cfg.id, user_id: USUARIO });
      console.log("Abra este link, entre na conta do Instagram e autorize:\n\n" + link.redirect_url + "\n\nDepois rode:  node painel/scripts/instagram.mjs status");
    } else if (cmd === "status") {
      const c = await contaConectada();
      if (!c) { console.log("Nenhuma conta do Instagram conectada (rode: node painel/scripts/instagram.mjs conectar)."); }
      else {
        const eu = await executar("INSTAGRAM_GET_USER_INFO", { ig_user_id: "me" });
        console.log(`Conectado: @${achar(eu, "username") ?? "?"} (id ${achar(eu, "id") ?? "?"}), conexão ${c.id}`);
      }
    } else if (cmd === "ferramentas") {
      for (const slug of FERRAMENTAS) {
        const t = await api("GET", `/tools/${slug}`);
        const props = t.input_parameters?.properties ?? {};
        console.log(`\n${slug}${t.is_deprecated ? " (OBSOLETA)" : ""} v${t.version}\n  obrigatórios: ${(t.input_parameters?.required ?? []).join(", ") || "-"}\n  campos: ${Object.keys(props).join(", ")}`);
      }
    } else if (cmd === "publicar" && arg && !/^\d{4}-\d{2}-\d{2}$/.test(arg)) {
      await publicarPasta(arg, { confirmar: process.argv.includes("--confirmar") });
    } else if (cmd === "publicar" && /^\d{4}-\d{2}-\d{2}$/.test(arg ?? "")) {
      await publicar(arg, { confirmar: process.argv.includes("--confirmar") });
    } else {
      console.log("Uso: node painel/scripts/instagram.mjs conectar | status | ferramentas | publicar AAAA-MM-DD|pasta [--confirmar]");
    }
  } catch (e) {
    console.error("ERRO:", e.message);
    process.exitCode = 1;
  }
}
