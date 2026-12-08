import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { RAIZ, validarData } from "./caminhos";
import { rodarPython } from "./python";

export type Status = "rascunho" | "aprovado" | "publicado" | "sem texto" | "story";

export type Entrada = {
  data: string;
  dia: string;
  formato: "post" | "carrossel" | "reels" | "story" | string;
  serie: string;
  tema: string;
  base: string;
  ocasiao_ipb: string;
  notas: string;
};

export type Slide = Record<string, string>;

export type Resumo = Entrada & {
  status: Status;
  pasta: string | null;
  capa: string | null;
};

export type Detalhe = Resumo & {
  imagens: string[];
  legenda: string;
  slides: Slide[];
  verificar: string[];
  roteiro: string;
  geradoPor: string;
};

const COLUNAS: (keyof Entrada)[] = ["data", "dia", "formato", "serie", "tema", "base", "ocasiao_ipb", "notas"];
const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

// ------------------------------------------------------------------ CSV
function lerCsv(texto: string): string[][] {
  const linhas: string[][] = [];
  let campo = "", linha: string[] = [], aspas = false;
  texto = texto.replace(/^﻿/, "");
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ";") { linha.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      linha.push(campo); campo = "";
      if (linha.some((x) => x !== "")) linhas.push(linha);
      linha = [];
    } else campo += c;
  }
  if (campo !== "" || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas;
}

function escreverCsv(linhas: string[][]): string {
  const q = (v: string) => (/[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return "﻿" + linhas.map((l) => l.map(q).join(";")).join("\r\n") + "\r\n";
}

async function arquivosCalendario(): Promise<string[]> {
  const pasta = path.join(RAIZ, "calendario");
  return (await fs.readdir(pasta)).filter((f) => f.endsWith(".csv")).sort().map((f) => path.join(pasta, f));
}

export async function lerCalendario(): Promise<Entrada[]> {
  const todas: Entrada[] = [];
  for (const arq of await arquivosCalendario()) {
    const [cab, ...linhas] = lerCsv(await fs.readFile(arq, "utf-8"));
    for (const l of linhas) {
      const e = Object.fromEntries(cab.map((c, i) => [c, l[i] ?? ""])) as Entrada;
      if (e.data) todas.push(e);
    }
  }
  return todas.sort((a, b) => a.data.localeCompare(b.data));
}

function arquivoDoMes(data: string): string {
  const nome = data.startsWith("2026-12") ? "2026-12.csv" : `${data.slice(0, 4)}.csv`;
  return path.join(RAIZ, "calendario", nome);
}

/** Cria ou altera a entrada do calendário de uma data. */
export async function alterarCalendario(data: string, campos: Partial<Entrada>): Promise<Entrada> {
  validarData(data);
  const arq = arquivoDoMes(data);
  let linhas: string[][] = [COLUNAS as string[]];
  try { linhas = lerCsv(await fs.readFile(arq, "utf-8")); } catch { /* arquivo novo */ }
  const cab = linhas[0];
  let idx = linhas.findIndex((l, i) => i > 0 && l[cab.indexOf("data")] === data);
  if (idx < 0) {
    if (!campos.formato || !campos.tema) throw new Error("Para uma data nova, informe pelo menos formato e tema.");
    linhas.push(cab.map(() => ""));
    idx = linhas.length - 1;
  }
  const dia = DIAS[new Date(`${data}T12:00:00`).getDay()];
  const atual = Object.fromEntries(cab.map((c, i) => [c, linhas[idx][i] ?? ""])) as Entrada;
  const novo: Entrada = { ...atual, ...campos, data, dia } as Entrada;
  linhas[idx] = cab.map((c) => String(novo[c as keyof Entrada] ?? ""));
  const cabecalho = linhas.shift()!;
  linhas.sort((a, b) => a[0].localeCompare(b[0]));
  await fs.writeFile(arq, escreverCsv([cabecalho, ...linhas]), "utf-8");
  await rodarPython("montar_calendario.py", ["--so-markdown"], 60_000);
  return novo;
}

// --------------------------------------------------------------- posts
async function acharPasta(data: string, formato: string): Promise<string | null> {
  const base = formato === "reels" ? "reels" : "posts";
  try {
    const nomes = (await fs.readdir(path.join(RAIZ, base))).filter((n) => n.startsWith(`${data}_`)).sort();
    return nomes.length ? `${base}/${nomes[0]}` : null;
  } catch {
    return null;
  }
}

async function lerJson(arq: string): Promise<Record<string, unknown> | null> {
  try { return JSON.parse(await fs.readFile(arq, "utf-8")); } catch { return null; }
}

async function statusDe(pasta: string | null, formato: string): Promise<Status> {
  if (formato === "story") return "story";
  if (!pasta) return "sem texto";
  if (formato === "reels") {
    try {
      const r = await fs.readFile(path.join(RAIZ, pasta, "roteiro.md"), "utf-8");
      return (r.slice(0, 200).match(/status:\s*(\w+)/)?.[1] as Status) ?? "rascunho";
    } catch { return "sem texto"; }
  }
  const j = await lerJson(path.join(RAIZ, pasta, "conteudo.json"));
  return j ? ((j.status as Status) ?? "rascunho") : "sem texto";
}

async function imagensDe(pasta: string | null): Promise<string[]> {
  if (!pasta) return [];
  try {
    const nomes = (await fs.readdir(path.join(RAIZ, pasta))).filter((n) => n.endsWith(".png")).sort();
    const out: string[] = [];
    for (const n of nomes) {
      const st = await fs.stat(path.join(RAIZ, pasta, n));
      out.push(`/api/arquivo/${pasta}/${n}?v=${Math.floor(st.mtimeMs)}`);
    }
    return out;
  } catch { return []; }
}

export async function listar(de: string, ate: string): Promise<Resumo[]> {
  const out: Resumo[] = [];
  for (const e of await lerCalendario()) {
    if (e.data < de || e.data > ate) continue;
    const pasta = await acharPasta(e.data, e.formato);
    out.push({ ...e, pasta, status: await statusDe(pasta, e.formato), capa: (await imagensDe(pasta))[0] ?? null });
  }
  return out;
}

async function entradaDe(data: string): Promise<Entrada> {
  validarData(data);
  const e = (await lerCalendario()).find((x) => x.data === data);
  if (!e) throw new Error(`Não há nada no calendário em ${data}.`);
  return e;
}

export async function detalhe(data: string): Promise<Detalhe> {
  const e = await entradaDe(data);
  const pasta = await acharPasta(data, e.formato);
  const ler = async (n: string) => (pasta ? fs.readFile(path.join(RAIZ, pasta, n), "utf-8").catch(() => "") : "");
  const j = pasta ? await lerJson(path.join(RAIZ, pasta, "conteudo.json")) : null;
  const imagens = await imagensDe(pasta);
  return {
    ...e,
    pasta,
    status: await statusDe(pasta, e.formato),
    capa: imagens[0] ?? null,
    imagens,
    legenda: await ler("legenda.txt"),
    roteiro: e.formato === "reels" ? (await ler("roteiro.md")).replace(/^<!--[\s\S]*?-->\s*/, "") : "",
    slides: (j?.slides as Slide[]) ?? [],
    verificar: (j?.verificar as string[]) ?? [],
    geradoPor: String(j?.gerado_por ?? ""),
  };
}

async function pastaObrigatoria(data: string) {
  const e = await entradaDe(data);
  const pasta = await acharPasta(data, e.formato);
  if (!pasta) throw new Error(`O post de ${data} ainda não tem texto. Gere o texto primeiro.`);
  return { e, dir: path.join(RAIZ, pasta) };
}

export async function definirStatus(data: string, status: "rascunho" | "aprovado") {
  const { e, dir } = await pastaObrigatoria(data);
  if (e.formato === "reels") {
    const arq = path.join(dir, "roteiro.md");
    const r = await fs.readFile(arq, "utf-8");
    const novo = /^<!--[\s\S]*?-->/.test(r)
      ? r.replace(/status:\s*\w+/, `status: ${status}`)
      : `<!-- status: ${status} -->\n\n${r}`;
    await fs.writeFile(arq, novo, "utf-8");
    return;
  }
  const arq = path.join(dir, "conteudo.json");
  const j = JSON.parse(await fs.readFile(arq, "utf-8"));
  j.status = status;
  if (status === "aprovado") j.aprovado_em = new Date().toISOString();
  await fs.writeFile(arq, JSON.stringify(j, null, 2), "utf-8");
}

/** Toda edição de conteúdo devolve o post para rascunho: precisa de nova aprovação. */
export async function salvarLegenda(data: string, legenda: string) {
  const { dir } = await pastaObrigatoria(data);
  await fs.writeFile(path.join(dir, "legenda.txt"), legenda.trim() + "\n", "utf-8");
  await definirStatus(data, "rascunho");
}

const CAMPOS_SLIDE = ["tipo", "tema", "etiqueta", "titulo", "subtitulo", "corpo", "texto", "versiculo", "referencia", "chamada"];

export async function editarSlide(data: string, numero: number, campos: Record<string, string>) {
  const { e, dir } = await pastaObrigatoria(data);
  if (e.formato === "reels") throw new Error("Reels não tem slides.");
  const arq = path.join(dir, "conteudo.json");
  const j = JSON.parse(await fs.readFile(arq, "utf-8"));
  const s = j.slides?.[numero - 1];
  if (!s) throw new Error(`O post tem ${j.slides?.length ?? 0} slide(s); não existe o slide ${numero}.`);
  for (const [k, v] of Object.entries(campos)) {
    if (!CAMPOS_SLIDE.includes(k)) throw new Error(`Campo de slide desconhecido: ${k}`);
    if (v === "") delete s[k];
    else s[k] = v;
  }
  j.status = "rascunho";
  await fs.writeFile(arq, JSON.stringify(j, null, 2), "utf-8");
  return gerarArte(data);
}

export async function gerarArte(data: string) {
  const { e, dir } = await pastaObrigatoria(data);
  if (e.formato === "reels") throw new Error("Reels não tem arte gerada; o roteiro é para você gravar.");
  const r = await rodarPython("gerar_posts.py", [dir], 5 * 60 * 1000);
  if (!r.ok) throw new Error(`Falha ao gerar a arte:\n${r.saida}`);
  return imagensDe(path.relative(RAIZ, dir).replaceAll("\\", "/"));
}

export async function gerarTexto(data: string, instrucoes = "") {
  const e = await entradaDe(data);
  if (e.formato === "story") throw new Error("Stories são feitos direto no app do Instagram.");
  const st = await statusDe(await acharPasta(data, e.formato), e.formato);
  if (st === "aprovado" || st === "publicado")
    throw new Error(`O post de ${data} está ${st}. Volte para rascunho antes de gerar outro texto.`);
  const args = ["--data", data, "--refazer"];
  if (instrucoes.trim()) args.push("--instrucoes", instrucoes.trim().slice(0, 1500));
  const r = await rodarPython("rotina.py", args);
  // com --data a rotina também gera a arte, seja qual for a data
  if (!r.ok || /ERRO/.test(r.saida)) throw new Error(`Falha ao gerar o texto:\n${r.saida}`);
  return detalhe(data);
}
