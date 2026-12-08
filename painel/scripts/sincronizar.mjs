// Sincronizador do computador: liga as pastas locais (posts/, reels/, calendario/) ao painel na nuvem.
//
//   npm run sincronizar              sincroniza uma vez e executa os pedidos pendentes
//   npm run sincronizar -- --vigiar  fica rodando (a tarefa do Windows inicia assim ao entrar no PC)
//
// Fluxo: o que a rotina gera no PC sobe para o Supabase (texto) e o R2 (artes, vídeos).
// O que você muda no painel (aprovar, legenda, slides, cenas) desce para os arquivos locais.
// Pedidos do painel (gerar texto/arte, mudar calendário, rodar rotina) rodam aqui, com Python e a voz local.
// Vídeos e narrações vão para o GitHub Actions (scripts/nuvem.mjs); o PC baixa o resultado e só gera aqui
// se o pedido for marcado para o PC ou ficar mais de 30 minutos parado na fila da nuvem.
// A partir das 19h (PUBLICAR_HORA), os posts aprovados do dia são publicados no Instagram (scripts/instagram.mjs).
//
// Onde roda: com EXECUTOR=nuvem no .env do PC, quem faz tudo isso é o GitHub Actions (.github/workflows/executor.yml),
// numa cópia do repositório que depois é commitada; o PC vira espelho (só faz git pull). Sem a variável, o PC faz como antes.
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { RAIZ, TIPOS, banco, carregarEnv, r2 } from "./_comum.mjs";
import { publicarDoDia } from "./instagram.mjs";
import { enviarAvisos } from "./avisos-envio.mjs";

carregarEnv();
const sql = banco();
const arm = r2();
const VIGIAR = process.argv.includes("--vigiar");
const NA_NUVEM = process.env.GITHUB_ACTIONS === "true"; // rodando no GitHub Actions (executor.yml)
const ESPELHO = !NA_NUVEM && process.env.EXECUTOR?.trim().toLowerCase() === "nuvem"; // PC só acompanha
// arquivos que não vão para o git (pesados): no GitHub eles não existem na pasta, mas continuam valendo no R2
const SO_NO_R2 = (nome) => /\.(mp4|m4a)$/.test(nome) || nome === "capa.png";
const LOGS = path.join(RAIZ, "logs");
mkdirSync(LOGS, { recursive: true });

function log(msg) {
  const linha = `${new Date().toLocaleString("pt-BR")} ${msg}`;
  console.log(linha);
  appendFileSync(path.join(LOGS, "sincronizar.log"), linha + "\n");
}

// só um sincronizador por vez
const TRAVA = path.join(LOGS, "sincronizar.pid");
if (existsSync(TRAVA)) {
  const pid = Number(readFileSync(TRAVA, "utf-8"));
  try { process.kill(pid, 0); if (pid !== process.pid) { console.log(`Já existe um sincronizador rodando (pid ${pid}).`); process.exit(0); } } catch { /* processo morto */ }
}
writeFileSync(TRAVA, String(process.pid));
const soltar = () => { try { if (readFileSync(TRAVA, "utf-8") === String(process.pid)) unlinkSync(TRAVA); } catch {} };
process.on("exit", soltar);
process.on("SIGINT", () => process.exit(0));

const sha1 = (b) => createHash("sha1").update(b).digest("hex");
const ler = (arq) => (existsSync(arq) ? readFileSync(arq, "utf-8") : "");

// ------------------------------------------------------------------ calendário
function lerCsv(texto) {
  const linhas = []; let campo = "", linha = [], aspas = false;
  texto = texto.replace(/^﻿/, "");
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) { if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; } else if (c === '"') aspas = false; else campo += c; }
    else if (c === '"') aspas = true;
    else if (c === ";") { linha.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && texto[i + 1] === "\n") i++; linha.push(campo); campo = ""; if (linha.some((x) => x !== "")) linhas.push(linha); linha = []; }
    else campo += c;
  }
  if (campo !== "" || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas;
}
const escreverCsv = (linhas) => "﻿" + linhas.map((l) => l.map((v) => (/[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(";")).join("\n") + "\n";
const CAL = path.join(RAIZ, "calendario");
const arquivoDoAno = (data) => path.join(CAL, data.startsWith("2026-12") ? "2026-12.csv" : `${data.slice(0, 4)}.csv`);

function lerCalendario() {
  const todas = [];
  for (const f of readdirSync(CAL).filter((f) => f.endsWith(".csv"))) {
    const [cab, ...linhas] = lerCsv(readFileSync(path.join(CAL, f), "utf-8"));
    for (const l of linhas) { const e = Object.fromEntries(cab.map((c, i) => [c, l[i] ?? ""])); if (e.data) todas.push(e); }
  }
  return todas;
}

// a planilha do PC é a fonte do calendário: o banco recebe uma cópia inteira (dentro de uma transação)
async function enviarCalendario() {
  const vistos = new Set();
  const linhas = lerCalendario()
    .map(({ data, dia, formato, serie, tema, base, ocasiao_ipb, notas }) => ({ data, dia, formato, serie, tema, base, ocasiao_ipb, notas }))
    .filter((l) => !vistos.has(l.data + l.formato) && vistos.add(l.data + l.formato));
  await sql.begin(async (tx) => {
    await tx`delete from painel.calendario`;
    for (let i = 0; i < linhas.length; i += 200) await tx`insert into painel.calendario ${tx(linhas.slice(i, i + 200))}`;
  });
  return linhas.length;
}

function gravarNoCalendario(campos) {
  const arq = arquivoDoAno(campos.data);
  let linhas = existsSync(arq) ? lerCsv(readFileSync(arq, "utf-8")) : [["data", "dia", "formato", "serie", "tema", "base", "ocasiao_ipb", "notas"]];
  const [cab, ...resto] = linhas;
  const nova = cab.map((c) => String(campos[c] ?? ""));
  const iF = cab.indexOf("formato");
  const i = resto.findIndex((l) => l[0] === campos.data && l[iF] === (campos.formatoAnterior ?? campos.formato));
  if (i >= 0) resto[i] = nova; else resto.push(nova);
  resto.sort((a, b) => a[0].localeCompare(b[0]));
  writeFileSync(arq, escreverCsv([cab, ...resto]), "utf-8");
}

// ----------------------------------------------------------------- remarcar
// O painel já mudou as datas no banco; aqui o mesmo plano vale para a planilha e as pastas (posts/AAAA-MM-DD_tema).
const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const CAB = ["data", "dia", "formato", "serie", "tema", "base", "ocasiao_ipb", "notas"];

function remarcarLocal(passos) {
  const avisos = [];
  // planilha: tira todas as linhas movidas e depois recoloca nas datas novas (permite trocas)
  const arquivos = new Map();
  const abrir = (arq) => {
    if (!arquivos.has(arq)) arquivos.set(arq, existsSync(arq) ? lerCsv(readFileSync(arq, "utf-8")) : [CAB]);
    return arquivos.get(arq);
  };
  for (const f of readdirSync(CAL).filter((f) => f.endsWith(".csv"))) abrir(path.join(CAL, f));
  const tiradas = [];
  for (const p of passos) {
    let achou = false;
    for (const linhas of arquivos.values()) {
      const [cab] = linhas, iF = cab.indexOf("formato");
      const i = linhas.findIndex((l, j) => j > 0 && l[0] === p.de && l[iF] === p.formato);
      if (i > 0) { tiradas.push([p, cab, linhas.splice(i, 1)[0]]); achou = true; break; }
    }
    if (!achou) avisos.push(`planilha sem ${p.formato} em ${p.de} (já remarcado?)`);
  }
  for (const [p, cab, l] of tiradas) {
    const nova = [...l];
    nova[cab.indexOf("data")] = p.para;
    nova[cab.indexOf("dia")] = DIAS[new Date(`${p.para}T12:00:00`).getDay()];
    const destino = abrir(arquivoDoAno(p.para));
    const ordem = destino[0].map((c) => nova[cab.indexOf(c)] ?? "");
    destino.push(ordem);
  }
  for (const [arq, [cab, ...resto]] of arquivos) {
    resto.sort((a, b) => a[0].localeCompare(b[0]));
    writeFileSync(arq, escreverCsv([cab, ...resto]), "utf-8");
  }

  // pastas: duas etapas (nome provisório e depois o definitivo), para permitir trocas entre datas
  const mover = [];
  for (const [i, p] of passos.entries()) {
    if (!p.pasta || !p.novaPasta) continue;
    const de = path.join(RAIZ, p.pasta), para = path.join(RAIZ, p.novaPasta);
    if (!existsSync(de)) { if (!existsSync(para)) avisos.push(`pasta ${p.pasta} não encontrada`); continue; }
    const tmp = path.join(path.dirname(de), `.remarcando-${process.pid}-${i}`);
    renameSync(de, tmp);
    mover.push([tmp, para, p]);
  }
  for (const [tmp, para, p] of mover) {
    if (existsSync(para)) { avisos.push(`já existe ${p.novaPasta}; ${p.pasta} ficou em ${path.basename(tmp)}`); continue; }
    renameSync(tmp, para);
    const cj = path.join(para, "conteudo.json");
    if (existsSync(cj)) {
      const c = JSON.parse(readFileSync(cj, "utf-8"));
      c.data = p.para;
      if (p.voltaRascunho) { c.status = "rascunho"; delete c.aprovado_em; }
      writeFileSync(cj, JSON.stringify(c, null, 2), "utf-8");
    }
    const rt = path.join(para, "roteiro.md");
    if (p.voltaRascunho && existsSync(rt)) writeFileSync(rt, readFileSync(rt, "utf-8").replace(/status:\s*\w+/, "status: rascunho"), "utf-8");
  }
  return avisos;
}

// ---------------------------------------------------------------------- posts
function pastasLocais() {
  const out = new Map(); // data -> "posts/2026-12-10_tema"
  for (const base of ["posts", "reels"]) {
    const dir = path.join(RAIZ, base);
    if (!existsSync(dir)) continue;
    for (const nome of readdirSync(dir).sort()) {
      if (/^\d{4}-\d{2}-\d{2}_[a-z0-9-]+$/.test(nome) && statSync(path.join(dir, nome)).isDirectory() && !out.has(nome.slice(0, 10)))
        out.set(nome.slice(0, 10), `${base}/${nome}`);
    }
  }
  return out;
}

function lerLocal(pasta) {
  const dir = path.join(RAIZ, pasta);
  const bruto = ler(path.join(dir, "conteudo.json")), legenda = ler(path.join(dir, "legenda.txt")), roteiro = ler(path.join(dir, "roteiro.md"));
  const conteudo = bruto ? JSON.parse(bruto) : null;
  const status = conteudo?.status ?? roteiro.slice(0, 200).match(/status:\s*(\w+)/)?.[1] ?? "rascunho";
  const formato = conteudo?.formato ?? (pasta.startsWith("reels/") ? "reels" : "post");
  return { conteudo, legenda, roteiro, status, formato, hash: sha1(`${bruto}\0${legenda}\0${roteiro}`.replace(/\r\n/g, "\n")) /* igual no Windows e no GitHub */, temTexto: Boolean(bruto || roteiro) };
}

function escreverLocal(pasta, p) {
  const dir = path.join(RAIZ, pasta);
  if (p.formato === "reels") {
    const r = ler(path.join(dir, "roteiro.md"));
    writeFileSync(path.join(dir, "roteiro.md"), /^<!--[\s\S]*?-->/.test(r) ? r.replace(/status:\s*\w+/, `status: ${p.status}`) : `<!-- status: ${p.status} -->\n\n${r}`, "utf-8");
  } else {
    const c = { ...p.conteudo, status: p.status };
    if (p.status === "aprovado" || p.status === "publicado") c.aprovado_em = p.aprovado_em ?? new Date().toISOString(); else delete c.aprovado_em;
    writeFileSync(path.join(dir, "conteudo.json"), JSON.stringify(c, null, 2), "utf-8");
  }
  writeFileSync(path.join(dir, "legenda.txt"), (p.legenda ?? "").replace(/\r\n/g, "\n"), "utf-8");
}

let avisoR2 = false;
const RE_MIDIA = /^[a-z0-9_-]+\.(png|mp4|m4a)$/;

/** Informações da geração que vão junto do vídeo/narração no banco (o assistente lê; a nuvem compara a assinatura). */
function infoLocal(dir, nome) {
  const json = (arq) => { try { return JSON.parse(readFileSync(arq, "utf-8")); } catch { return undefined; } };
  if (nome === "video.mp4") return { info: json(path.join(dir, "video.json")), assinatura: ler(path.join(dir, ".html", "assinatura.txt")).trim() || undefined };
  if (nome === "narracao.m4a") return { info: json(path.join(dir, ".html", "video", "narracao.json")) };
  return {};
}

/** Vídeos e narrações feitos no GitHub Actions (marcados "nuvem") descem para a pasta do post. */
async function descerDaNuvem(pasta, atuais) {
  if (!arm || !atuais.some((m) => m.nuvem)) return null;
  const dir = path.join(RAIZ, pasta);
  const lista = [];
  let video = false;
  for (const m of atuais) {
    if (!m.nuvem) { lista.push(m); continue; }
    try {
      const corpo = await arm.baixar(m.chave);
      if (!corpo) { log(`  ${m.chave} sumiu do R2; ignorado`); continue; }
      const arq = path.join(dir, m.nome);
      writeFileSync(arq, corpo);
      utimesSync(arq, new Date(), new Date(m.mtime));
      if (m.nome === "video.mp4") {
        video = true;
        if (m.info) writeFileSync(path.join(dir, "video.json"), JSON.stringify(m.info, null, 2), "utf-8");
        if (m.assinatura) { mkdirSync(path.join(dir, ".html"), { recursive: true }); writeFileSync(path.join(dir, ".html", "assinatura.txt"), m.assinatura, "utf-8"); }
      }
      if (m.nome === "narracao.m4a" && m.info) {
        mkdirSync(path.join(dir, ".html", "video"), { recursive: true });
        writeFileSync(path.join(dir, ".html", "video", "narracao.json"), JSON.stringify(m.info, null, 2), "utf-8");
      }
      const { nuvem, ...resto } = m;
      lista.push({ ...resto, tamanho: corpo.length, mtime: Math.floor(statSync(arq).mtimeMs) });
      log(`  baixado da nuvem: ${pasta}/${m.nome} (${(corpo.length / 1024 / 1024).toFixed(1)} MB)`);
    } catch (e) {
      lista.push(m); // tenta de novo na próxima volta; enquanto isso a cópia da nuvem é preservada
      log(`  erro ao baixar ${m.chave}: ${e.message}`);
    }
  }
  // vídeo novo da nuvem: a prévia de narração antiga do PC não vale mais
  if (video && !lista.some((m) => m.nome === "narracao.m4a")) { try { unlinkSync(path.join(dir, "narracao.m4a")); } catch {} }
  return lista;
}

async function sincronizarMidias(pasta, atuais) {
  const dir = path.join(RAIZ, pasta);
  const locais = readdirSync(dir).filter((n) => RE_MIDIA.test(n)).sort();
  if (!arm) {
    if (!avisoR2) { log("R2 sem chaves (R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY no .env): artes e vídeos não sobem ainda."); avisoR2 = true; }
    return null;
  }
  let mudou = false;
  const lista = [];
  for (const nome of locais) {
    const st = statSync(path.join(dir, nome));
    const velho = atuais.find((m) => m.nome === nome);
    const chave = `midia/${pasta}/${nome}`;
    if (velho && velho.chave === chave && velho.tamanho === st.size && velho.mtime === Math.floor(st.mtimeMs)) { lista.push(velho); continue; }
    if (velho?.nuvem) { lista.push(velho); continue; } // ainda não desceu da nuvem: a cópia de lá vale
    const corpo = readFileSync(path.join(dir, nome));
    if (velho && velho.chave === chave && velho.tamanho === st.size && velho.versao === sha1(corpo).slice(0, 10)) { lista.push(velho); continue; }
    await arm.enviar(chave, corpo, TIPOS[path.extname(nome)]);
    if (velho && velho.chave !== chave) await arm.apagar(velho.chave).catch(() => {}); // pasta remarcada: some a cópia antiga
    lista.push({ nome, chave, tamanho: st.size, mtime: Math.floor(st.mtimeMs), versao: sha1(corpo).slice(0, 10), ...infoLocal(dir, nome) });
    mudou = true;
    log(`  enviado ${chave} (${(st.size / 1024 / 1024).toFixed(1)} MB)`);
  }
  for (const m of atuais) {
    if (locais.includes(m.nome)) continue;
    if (m.nuvem) { lista.push(m); continue; } // nunca apaga o que a nuvem gerou e o PC ainda não baixou
    if (NA_NUVEM && SO_NO_R2(m.nome)) { lista.push(m); continue; } // vídeo, capa e narração não vêm no checkout
    await arm.apagar(m.chave).catch(() => {}); mudou = true;
  }
  return mudou ? lista : null;
}

// No GitHub, a pasta vem do último commit. Se o banco for mais novo que esse commit (um envio ao git que falhou,
// por exemplo), o banco vale: assim uma aprovação ou edição sua nunca é desfeita por uma cópia velha.
const git = (...args) => { try { return execFileSync("git", args, { cwd: RAIZ, encoding: "utf-8" }); } catch { return ""; } };
function bancoMaisNovo(pasta, row) {
  if (!NA_NUVEM || !row || row.pasta !== pasta || !row.atualizado_em) return false;
  if (git("status", "--porcelain", "--", pasta).trim()) return false; // mudou nesta rodada (rotina ou pedido): o arquivo vale
  // só os arquivos de texto contam (uma arte nova commitada depois não torna o texto do git mais novo)
  const textos = ["conteudo.json", "legenda.txt", "roteiro.md"].map((n) => `${pasta}/${n}`);
  const commit = Number(git("log", "-1", "--format=%ct", "--", ...textos).trim()) * 1000;
  return Boolean(commit) && commit < new Date(row.atualizado_em).getTime();
}

async function sincronizarPosts() {
  const locais = pastasLocais();
  const banco = new Map((await sql`select data::text, pasta, formato, status, conteudo, legenda, roteiro, midias, hash_local, pendente_local, aprovado_em, atualizado_em from painel.posts`).map((r) => [r.data, r]));
  let subiu = 0, desceu = 0;
  for (const [data, pasta] of locais) {
    let row = banco.get(data);
    let local = lerLocal(pasta);
    if (!local.temTexto) continue;
    if ((row?.pendente_local && row.pasta === pasta) || (row && row.hash_local !== local.hash && bancoMaisNovo(pasta, row))) {
      escreverLocal(pasta, row);               // o que mudou no painel vale
      local = lerLocal(pasta);
      await sql`update painel.posts set hash_local = ${local.hash}, pendente_local = false where data = ${data}`;
      desceu++;
    } else if (!row || row.hash_local !== local.hash || row.pasta !== pasta) {
      const v = { data, pasta, formato: local.formato, status: ["rascunho", "aprovado", "publicado"].includes(local.status) ? local.status : "rascunho",
        conteudo: sql.json(local.conteudo ?? {}), legenda: local.legenda, roteiro: local.roteiro, hash_local: local.hash };
      await sql`
        insert into painel.posts ${sql(v)}
        on conflict (data) do update set pasta = excluded.pasta, formato = excluded.formato, status = excluded.status, conteudo = excluded.conteudo,
          legenda = excluded.legenda, roteiro = excluded.roteiro, hash_local = excluded.hash_local, pendente_local = false, atualizado_em = now()`;
      if (row && row.pasta !== pasta) for (const m of row.midias ?? []) await arm?.apagar(m.chave).catch(() => {});
      row = { ...row, midias: row && row.pasta === pasta ? row.midias : [] };
      subiu++;
    }
    let atuais = row?.midias ?? [];
    const descidas = NA_NUVEM ? null : await descerDaNuvem(pasta, atuais); // no GitHub os vídeos ficam só no R2
    if (descidas) {
      // só grava se a nuvem não mexeu nas mídias enquanto baixava (senão a próxima volta resolve)
      await sql`update painel.posts set midias = ${sql.json(descidas)}, atualizado_em = now()
        where data = ${data} and coalesce(midias, '[]'::jsonb) = ${sql.json(atuais)}`;
      atuais = descidas;
    }
    const midias = await sincronizarMidias(pasta, atuais);
    if (midias) await sql`update painel.posts set midias = ${sql.json(midias)}, atualizado_em = now()
      where data = ${data} and coalesce(midias, '[]'::jsonb) = ${sql.json(atuais)}`;
  }
  // pastas que sumiram do PC (apagadas ou movidas para posts/_arquivo)
  for (const [data, row] of banco) {
    if (!locais.has(data)) {
      // no GitHub, só remove se a pasta foi arquivada de propósito (posts/_arquivo); pasta que não chegou ao git fica
      if (NA_NUVEM && !existsSync(path.join(RAIZ, "posts", "_arquivo", path.basename(row.pasta)))) {
        log(`  ${row.pasta} não está no repositório; mantido no painel`);
        continue;
      }
      for (const m of row.midias ?? []) await arm?.apagar(m.chave).catch(() => {});
      await sql`delete from painel.posts where data = ${data}`;
      log(`  removido do painel: ${row.pasta}`);
    }
  }
  if (subiu || desceu) log(`posts: ${subiu} enviado(s), ${desceu} recebido(s) do painel`);
}

async function sincronizarTudo() {
  await sincronizarPosts();
  await enviarCalendario();
}

// ----------------------------------------------------------------- pedidos
function rodarPython(args, limiteMin = 60) {
  return new Promise((ok) => {
    let saida = "";
    const p = spawn(process.env.PYTHON || "python", ["-u", ...args], { cwd: RAIZ, env: { ...process.env, PYTHONIOENCODING: "utf-8" }, windowsHide: true });
    const t = setTimeout(() => { saida += "\n[tempo esgotado]"; p.kill(); }, limiteMin * 60000);
    p.stdout.on("data", (d) => (saida += d));
    p.stderr.on("data", (d) => (saida += d));
    p.on("close", (c) => { clearTimeout(t); ok({ ok: c === 0 && !/\bERRO\b/.test(saida), saida }); });
  });
}

async function executar(t) {
  const pasta = t.data ? pastasLocais().get(t.data) : null;
  switch (t.tipo) {
    case "gerar_texto": {
      const args = ["ferramentas/rotina.py", "--data", t.data, "--refazer"];
      if (t.args?.instrucoes) args.push("--instrucoes", t.args.instrucoes);
      return rodarPython(args);
    }
    case "gerar_arte":
      if (!pasta) return { ok: false, saida: "O post ainda não tem texto." };
      return rodarPython(["ferramentas/gerar_posts.py", path.join(RAIZ, pasta)], 10);
    case "gerar_video":
    case "gerar_audio":
      if (!pasta) return { ok: false, saida: "O post ainda não tem texto." };
      return rodarPython(["ferramentas/gerar_video.py", path.join(RAIZ, pasta), ...(t.tipo === "gerar_audio" ? ["--so-audio"] : [])]);
    case "alterar_calendario":
      gravarNoCalendario(t.args.campos);
      return rodarPython(["ferramentas/montar_calendario.py", "--so-markdown"], 2);
    case "rotina":
      return rodarPython(["ferramentas/rotina.py"], 120);
    default:
      return { ok: false, saida: `Tipo de pedido desconhecido: ${t.tipo}` };
  }
}

async function processarRemarcacoes() {
  const ts = (await sql`
    update painel.tarefas set status = 'rodando', iniciado_em = now()
    where tipo = 'remarcar' and status = 'pendente'
    returning id::int, args`).sort((a, b) => a.id - b.id);
  if (!ts.length) return 0;
  for (const t of ts) {
    let r;
    try {
      const avisos = remarcarLocal(t.args.passos ?? []);
      r = { ok: true, saida: `${t.args.passos?.length ?? 0} data(s) remarcada(s) no computador.${avisos.length ? ` Avisos: ${avisos.join("; ")}` : ""}` };
    } catch (e) { r = { ok: false, saida: String(e?.stack || e) }; }
    log(`pedido #${t.id}: remarcar — ${r.ok ? "ok" : "erro"} ${r.saida.slice(0, 200)}`);
    await sql`update painel.tarefas set status = ${r.ok ? "feito" : "erro"}, resultado = ${r.saida.slice(-3000)}, concluido_em = now() where id = ${t.id}`;
  }
  await rodarPython(["ferramentas/montar_calendario.py", "--so-markdown"], 2);
  await sincronizarTudo();
  return ts.length;
}

// Animação com texto novo: o vídeo vai para o gerar-video.yml logo em seguida (antes, só na varredura diária).
// Com VIDEO_ONDE=pc a própria rotina já gerou o vídeo aqui.
async function pedirVideoDaAnimacao(data) {
  if ((process.env.VIDEO_ONDE ?? "nuvem").trim().toLowerCase() === "pc") return;
  const [p] = await sql`select formato, conteudo from painel.posts where data = ${data}`;
  if (p?.formato !== "animacao" || !p.conteudo?.cenas?.length) return;
  const [ja] = await sql`select 1 from painel.tarefas where data = ${data} and tipo = 'gerar_video' and status in ('pendente', 'rodando')`;
  if (ja) return;
  const [nova] = await sql`insert into painel.tarefas (tipo, data, args) values ('gerar_video', ${data}, ${sql.json({ onde: "nuvem" })}) returning id::int`;
  log(`pedido #${nova.id}: vídeo da animação ${data} pedido à nuvem`);
  // no GitHub, o token do próprio workflow pode disparar outro workflow (workflow_dispatch); sem ele, a conferência de 15 min pega
  const token = process.env.GITHUB_DISPARO_TOKEN?.trim();
  if (!token) return;
  const repo = process.env.GITHUB_REPOSITORY || process.env.GITHUB_REPO?.trim() || "lourivalpinheiro/lourivaltpneto";
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/gerar-video.yml/dispatches`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    body: JSON.stringify({ ref: "main", inputs: { tarefa: String(nova.id) } }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (r?.status !== 204) log(`  o GitHub não aceitou o disparo do vídeo (${r?.status ?? "sem resposta"}); a conferência de 15 minutos pega o pedido`);
}

async function processarPedidos() {
  let feitos = await processarRemarcacoes();
  for (;;) {
    const [t] = await sql`
      update painel.tarefas set status = 'rodando', iniciado_em = now()
      where id = (select id from painel.tarefas t where status = 'pendente' and tipo <> 'remarcar'
        -- texto e arte esperam a mudança de calendário da mesma data (post novo: a entrada precisa estar na planilha)
        and not (tipo in ('gerar_texto', 'gerar_arte') and exists (select 1 from painel.tarefas c
          where c.tipo = 'alterar_calendario' and c.data = t.data and c.status in ('pendente', 'rodando')))
        and (${NA_NUVEM}
          -- no GitHub: tudo, menos vídeo e narração (ficam com o gerar-video.yml)
          and tipo not in ('gerar_video', 'gerar_audio')
          -- no PC: pedidos da nuvem só caem aqui se ficarem 30 min sem ninguém pegar
          or not ${NA_NUVEM} and (coalesce(args->>'onde', 'pc') <> 'nuvem' or criado_em < now() - interval '30 minutes'))
        order by id limit 1 for update skip locked)
      returning id::int, tipo, data::text, args`;
    if (!t) return feitos;
    log(`pedido #${t.id}: ${t.tipo}${t.data ? ` ${t.data}` : ""}`);
    await sincronizarPosts(); // traz antes o que foi editado no painel
    let r;
    try { r = await executar(t); } catch (e) { r = { ok: false, saida: String(e?.stack || e) }; }
    await sincronizarTudo().catch((e) => log(`erro ao sincronizar: ${e.message}`));
    if (r.ok && t.tipo === "gerar_texto") await pedirVideoDaAnimacao(t.data).catch((e) => log(`erro ao pedir o vídeo: ${e.message}`));
    await sql`update painel.tarefas set status = ${r.ok ? "feito" : "erro"}, resultado = ${r.saida.slice(-3000)}, concluido_em = now() where id = ${t.id}`;
    log(`pedido #${t.id} ${r.ok ? "concluído" : "com erro"}`);
    feitos++;
  }
}

// -------------------------------------------------------------------- laço
async function ciclo(completo) {
  await processarPedidos(); // primeiro os pedidos: mudanças de calendário do painel entram na planilha antes da cópia
  if (completo) {
    await sincronizarTudo();
    await publicarDoDia(log); // posts aprovados de hoje saem no Instagram a partir das 19h
  }
  await enviarAvisos(sql, log); // "ficou pronto" no celular (pedidos concluídos aqui, na nuvem ou publicação)
}

// PC em modo espelho: o GitHub faz o trabalho; aqui só trazemos os arquivos que ele commitou
function puxarDoGit() {
  return new Promise((ok) => {
    const p = spawn("git", ["pull", "--ff-only", "--quiet"], { cwd: RAIZ, windowsHide: true });
    let saida = "";
    p.stderr.on("data", (d) => (saida += d));
    p.on("close", (c) => { if (c !== 0) log(`git pull não foi possível (${saida.trim().split("\n").at(-1) || c}); tento de novo depois`); ok(); });
    p.on("error", () => ok());
  });
}
if (ESPELHO) {
  log("EXECUTOR=nuvem: pedidos, rotina e sincronização rodam no GitHub Actions; o PC só acompanha (git pull)");
  await sql.end();
  for (;;) {
    await puxarDoGit();
    if (!VIGIAR) process.exit(0);
    await new Promise((r) => setTimeout(r, 5 * 60000));
  }
}

// remarcação interrompida volta para a fila (o banco já está com as datas novas; o PC precisa terminar)
await sql`update painel.tarefas set status = 'pendente', iniciado_em = null where tipo = 'remarcar' and status = 'rodando' and iniciado_em < now() - interval '10 minutes'`;
await sql`update painel.tarefas set status = 'erro', resultado = 'Interrompido (o computador foi desligado ou o sincronizador parou).', concluido_em = now()
          where status = 'rodando' and tipo <> 'remarcar' and iniciado_em < now() - interval '2 hours'`;
if (!VIGIAR) {
  await ciclo(true);
  log("sincronização concluída");
  await sql.end();
  process.exit(0);
}
log("sincronizador iniciado (vigiando)");
let ultimoCompleto = 0;
for (;;) {
  const completo = Date.now() - ultimoCompleto > 3 * 60000;
  if (process.env.SINC_DEBUG) console.log(new Date().toLocaleTimeString("pt-BR"), "volta", completo ? "completa" : "só pedidos");
  try {
    await ciclo(completo);
    if (completo) ultimoCompleto = Date.now();
  } catch (e) {
    log(`erro: ${e.message}`);
  }
  await new Promise((r) => setTimeout(r, 15000));
}
