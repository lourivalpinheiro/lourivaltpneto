import "server-only";
import { RE_DATA, validarData } from "./caminhos";
import { sql } from "./db";

// Fonte da verdade: banco no Supabase. O que precisa do computador (IA, Python, voz, render)
// vira uma tarefa na fila; o sincronizador do PC (painel/scripts/sincronizar.mjs) executa e devolve.

export type Status = "rascunho" | "aprovado" | "publicado" | "sem texto" | "story";

export type Entrada = {
  data: string;
  dia: string;
  formato: "post" | "carrossel" | "reels" | "animacao" | "story" | string;
  serie: string;
  tema: string;
  base: string;
  ocasiao_ipb: string;
  notas: string;
};

export type Slide = Record<string, string>;
export type Cena = { narracao: string; texto: string; destaque?: string; visual: string; referencia?: string };
export type Midia = { nome: string; chave: string; tamanho: number; mtime: number; versao: string };
export type Tarefa = { id: number; tipo: string; status: "pendente" | "rodando" | "feito" | "erro"; resultado: string | null; criadoEm: string };

export type Resumo = Entrada & { status: Status; pasta: string | null; capa: string | null };

export type ParaVoce = { resumo: string; perguntas: { pergunta: string; resposta: string }[]; pastor: string };

export type Detalhe = Resumo & {
  imagens: string[];
  video: string | null;
  legenda: string;
  slides: Slide[];
  cenas: Cena[];
  titulo: string;
  etiqueta: string;
  verificar: string[];
  paraVoce: ParaVoce | null; // explicação só para o autor (não é publicada)
  roteiro: string;
  geradoPor: string;
  tarefas: Tarefa[];
};

export const VISUAIS = ["pergunta", "pessoa", "multidao", "criacao", "cruz", "tumulo_vazio", "biblia", "coroa", "coracao", "luz",
  "caminho", "correntes", "balanca", "tabuas", "pao_calice", "agua", "mundo", "igreja", "trono", "estrela", "lampada", "ovelha",
  "versiculo", "texto"] as const;

export const NOME_TAREFA: Record<string, string> = {
  gerar_texto: "gerar o texto", gerar_arte: "gerar a arte", gerar_video: "gerar o vídeo",
  alterar_calendario: "atualizar o calendário", rotina: "rodar a rotina", remarcar: "remarcar datas",
};

const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const urlMidia = (m: Midia) => `/api/arquivo/${m.chave}?v=${m.versao}`;

type LinhaPost = {
  pasta: string | null; status: string | null; midias: Midia[] | null; conteudo: Record<string, unknown> | null;
  legenda: string | null; roteiro: string | null;
};
type LinhaCal = Entrada & LinhaPost & { data: string };

function midiasDe(formato: string, midias: Midia[] | null) {
  const lista = [...(midias ?? [])].sort((a, b) => a.nome.localeCompare(b.nome));
  const video = lista.find((m) => m.nome.endsWith(".mp4")) ?? null;
  const pngs = lista.filter((m) => m.nome.endsWith(".png"));
  const capa = formato === "animacao" ? pngs.find((m) => m.nome === "capa.png") : pngs[0];
  return {
    imagens: (formato === "animacao" ? [] : pngs).map(urlMidia),
    video: video ? urlMidia(video) : null,
    capa: capa ? urlMidia(capa) : null,
  };
}

function statusDe(formato: string, status: string | null): Status {
  if (formato === "story") return "story";
  return (status as Status) ?? "sem texto";
}

const COLS_CAL = sql`c.data::text as data, c.dia, c.formato, c.serie, c.tema, c.base, c.ocasiao_ipb, c.notas`;

export async function lerCalendario(): Promise<Entrada[]> {
  return sql<Entrada[]>`select ${COLS_CAL} from painel.calendario c order by c.data`;
}

export async function listar(de: string, ate: string): Promise<Resumo[]> {
  const linhas = await sql<LinhaCal[]>`
    select ${COLS_CAL}, p.pasta, p.status, p.midias
    from painel.calendario c left join painel.posts p on p.data = c.data and c.formato <> 'story'
    where c.data between ${de} and ${ate} order by c.data, (c.formato = 'story')`;
  return linhas.map(({ midias, status, pasta, ...e }) => ({
    ...e, pasta, status: statusDe(e.formato, status), capa: midiasDe(e.formato, midias).capa,
  }));
}

async function entradaDe(data: string): Promise<LinhaCal> {
  validarData(data);
  const [l] = await sql<LinhaCal[]>`
    select ${COLS_CAL}, p.pasta, p.status, p.midias, p.conteudo, p.legenda, p.roteiro
    from painel.calendario c left join painel.posts p on p.data = c.data
    where c.data = ${data} order by (c.formato = 'story') limit 1`;
  if (!l) throw new Error(`Não há nada no calendário em ${data}.`);
  return l;
}

export async function tarefasDe(data: string): Promise<Tarefa[]> {
  return sql<Tarefa[]>`
    select id::int, tipo, status, resultado, to_char(criado_em at time zone 'America/Recife', 'DD/MM HH24:MI') as "criadoEm"
    from painel.tarefas
    where data = ${data} and (status in ('pendente', 'rodando') or concluido_em > now() - interval '1 day')
    order by id desc limit 5`;
}

export async function detalhe(data: string): Promise<Detalhe> {
  const l = await entradaDe(data);
  const j = (l.conteudo ?? {}) as Record<string, unknown>;
  const m = midiasDe(l.formato, l.midias);
  const { pasta, status, midias: _m, conteudo: _c, legenda, roteiro, ...e } = l;
  return {
    ...e, pasta, status: statusDe(e.formato, status), capa: m.capa, imagens: m.imagens, video: m.video,
    legenda: legenda ?? "", roteiro: (roteiro ?? "").replace(/^<!--[\s\S]*?-->\s*/, ""),
    slides: (j.slides as Slide[]) ?? [], cenas: (j.cenas as Cena[]) ?? [],
    titulo: String(j.titulo ?? ""), etiqueta: String(j.etiqueta ?? ""),
    verificar: (j.verificar as string[]) ?? [], geradoPor: String(j.gerado_por ?? ""),
    paraVoce: (j.para_voce as ParaVoce | undefined) ?? null,
    tarefas: await tarefasDe(data),
  };
}

async function postObrigatorio(data: string) {
  const l = await entradaDe(data);
  if (!l.pasta) throw new Error(`O post de ${data} ainda não tem texto. Gere o texto primeiro.`);
  if (l.status === "publicado")
    throw new Error(`O post de ${data} já foi publicado no Instagram. O painel não altera posts publicados; mudanças, só pelo app do Instagram.`);
  return l;
}

/** Põe um pedido na fila do computador. Se já houver um igual esperando, só atualiza os argumentos. */
export async function enfileirar(tipo: keyof typeof NOME_TAREFA, data: string | null, args: Record<string, unknown> = {}) {
  const [existente] = await sql<{ id: number }[]>`
    update painel.tarefas set args = ${sql.json(args as never)}
    where id = (select id from painel.tarefas where tipo = ${tipo} and data is not distinct from ${data} and status = 'pendente' limit 1)
    returning id::int`;
  if (existente) return existente.id;
  const [nova] = await sql<{ id: number }[]>`
    insert into painel.tarefas (tipo, data, args) values (${tipo}, ${data}, ${sql.json(args as never)}) returning id::int`;
  return nova.id;
}

export const AVISO_FILA = "Pedido na fila: seu computador processa assim que estiver ligado (o painel atualiza sozinho).";

export async function definirStatus(data: string, status: "rascunho" | "aprovado") {
  await postObrigatorio(data);
  await sql`
    update painel.posts set status = ${status}, aprovado_em = ${status === "aprovado" ? sql`now()` : null},
      pendente_local = true, atualizado_em = now()
    where data = ${data}`;
}

/** Toda edição de conteúdo devolve o post para rascunho: precisa de nova aprovação. */
export async function salvarLegenda(data: string, legenda: string) {
  await postObrigatorio(data);
  await sql`
    update painel.posts set legenda = ${legenda.trim() + "\n"}, status = 'rascunho', aprovado_em = null,
      pendente_local = true, atualizado_em = now()
    where data = ${data}`;
}

async function alterarConteudo(data: string, mudar: (j: Record<string, unknown>) => void) {
  const l = await postObrigatorio(data);
  const j = structuredClone(l.conteudo ?? {}) as Record<string, unknown>;
  mudar(j);
  j.status = "rascunho";
  await sql`
    update painel.posts set conteudo = ${sql.json(j as never)}, status = 'rascunho', aprovado_em = null,
      pendente_local = true, atualizado_em = now()
    where data = ${data}`;
  return l;
}

const CAMPOS_SLIDE = ["tipo", "tema", "etiqueta", "titulo", "subtitulo", "corpo", "texto", "versiculo", "referencia", "chamada"];

export async function editarSlide(data: string, numero: number, campos: Record<string, string>) {
  const l = await entradaDe(data);
  if (l.formato === "reels" || l.formato === "animacao") throw new Error("Este formato não tem slides.");
  await alterarConteudo(data, (j) => {
    const slides = (j.slides as Slide[]) ?? [];
    const s = slides[numero - 1];
    if (!s) throw new Error(`O post tem ${slides.length} slide(s); não existe o slide ${numero}.`);
    for (const [k, v] of Object.entries(campos)) {
      if (!CAMPOS_SLIDE.includes(k)) throw new Error(`Campo de slide desconhecido: ${k}`);
      if (v === "") delete s[k];
      else s[k] = v;
    }
  });
  await enfileirar("gerar_arte", data);
}

const CAMPOS_CENA = ["narracao", "texto", "destaque", "visual", "referencia"];

export async function editarCenas(data: string, mudancas: { numero: number; campos: Partial<Cena> }[]) {
  const l = await entradaDe(data);
  if (l.formato !== "animacao") throw new Error("Só reels animados têm cenas.");
  await alterarConteudo(data, (j) => {
    const cenas = (j.cenas as Cena[]) ?? [];
    for (const { numero, campos } of mudancas) {
      const c = cenas[numero - 1];
      if (!c) throw new Error(`O vídeo tem ${cenas.length} cena(s); não existe a cena ${numero}.`);
      for (const [k, v] of Object.entries(campos)) {
        if (!CAMPOS_CENA.includes(k)) throw new Error(`Campo de cena desconhecido: ${k}`);
        if (k === "visual" && !(VISUAIS as readonly string[]).includes(String(v))) throw new Error(`Visual "${v}" não existe. Use: ${VISUAIS.join(", ")}`);
        if (k === "narracao" && String(v).split(/\s+/).length > 40) throw new Error(`Cena ${numero}: a narração passou de 40 palavras.`);
        (c as Record<string, unknown>)[k] = String(v).trim();
      }
    }
  });
  await enfileirar("gerar_video", data);
}

/** Pede ao computador para refazer a arte (post/carrossel) ou o vídeo (animação). */
export async function gerarArte(data: string) {
  const l = await postObrigatorio(data);
  if (l.formato === "reels") throw new Error("Reels gravado não tem arte gerada; o roteiro é para você gravar.");
  await enfileirar(l.formato === "animacao" ? "gerar_video" : "gerar_arte", data);
  return AVISO_FILA;
}

export async function gerarTexto(data: string, instrucoes = "") {
  const l = await entradaDe(data);
  if (l.formato === "story") throw new Error("Stories são feitos direto no app do Instagram.");
  if (l.status === "aprovado" || l.status === "publicado")
    throw new Error(`O post de ${data} está ${l.status}. Volte para rascunho antes de gerar outro texto.`);
  await enfileirar("gerar_texto", data, { instrucoes: instrucoes.trim().slice(0, 1500) });
  return AVISO_FILA;
}

/** Cria ou altera a entrada do calendário. O banco muda na hora; o PC atualiza a planilha depois. */
export async function alterarCalendario(data: string, campos: Partial<Entrada>): Promise<Entrada> {
  validarData(data);
  const [atual] = await sql<Entrada[]>`
    select ${COLS_CAL} from painel.calendario c where c.data = ${data}
    order by (c.formato = ${campos.formato ?? ""}) desc, (c.formato = 'story') limit 1`;
  if (!atual && (!campos.formato || !campos.tema)) throw new Error("Para uma data nova, informe pelo menos formato e tema.");
  const [pub] = await sql`select 1 from painel.posts where data = ${data} and status = 'publicado'`;
  if (pub) throw new Error(`O post de ${data} já foi publicado; a entrada do calendário dessa data não pode mais mudar.`);
  const dia = DIAS[new Date(`${data}T12:00:00`).getDay()];
  const limpo = Object.fromEntries(Object.entries(campos).filter(([k]) => ["formato", "serie", "tema", "base", "ocasiao_ipb", "notas"].includes(k)));
  const novo = { ...(atual ?? { serie: "", base: "", ocasiao_ipb: "", notas: "" }), ...limpo, data, dia } as Entrada;
  await sql.begin(async (tx) => {
    if (atual) await tx`delete from painel.calendario where data = ${data} and formato = ${atual.formato}`;
    await tx`
      insert into painel.calendario (data, dia, formato, serie, tema, base, ocasiao_ipb, notas)
      values (${data}, ${dia}, ${novo.formato}, ${novo.serie}, ${novo.tema}, ${novo.base}, ${novo.ocasiao_ipb}, ${novo.notas})
      on conflict (data, formato) do update set dia = excluded.dia, serie = excluded.serie, tema = excluded.tema,
        base = excluded.base, ocasiao_ipb = excluded.ocasiao_ipb, notas = excluded.notas`;
  });
  await enfileirar("alterar_calendario", data, { campos: { ...novo, formatoAnterior: atual?.formato ?? novo.formato } });
  return novo;
}

export async function rodarRotina() {
  await enfileirar("rotina", null);
  return AVISO_FILA;
}

export function dataValida(data: string) {
  return RE_DATA.test(data);
}
