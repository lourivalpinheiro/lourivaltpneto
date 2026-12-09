import "server-only";
import { RE_DATA, validarData } from "./caminhos";
import { sql } from "./db";
import { dispararExecutor, dispararNuvem, ondeExecutar, ondeGerarVideo } from "./nuvem";
import { estadoPublicacao } from "./remarcar";

// Fonte da verdade: banco no Supabase. O que precisa de IA, Python ou render vira uma tarefa na fila;
// o GitHub Actions executa (executor.yml com painel/scripts/sincronizar.mjs; vídeos no gerar-video.yml) e devolve.
// Com EXECUTOR=pc, quem executa é o sincronizador do computador do autor, como antes.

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
export type Cena = {
  narracao: string; texto: string; destaque?: string; visual: string; referencia?: string;
  pronuncia?: string; // falado no lugar da narração (a legenda do vídeo continua com a narração)
  tomada?: number;    // muda para refazer só o áudio desta cena
};
/** Ajustes da voz do vídeo (conteudo.voz). */
/** motor "gravada": a narração gravada pelo próprio autor (gerar_video.py --importar-gravacao), cena por cena. */
export type AjustesVoz = { motor?: "clone" | "gemini" | "gravada"; expressividade?: number; velocidade?: number };

/** Fundo musical e transições do vídeo (conteudo.trilha; gerar_video.py). Sem o campo: ligada, tudo em 1 (padrão
 * aprovado pelo autor). false desliga tudo. volume: o fundo; transicoes: o sopro entre cenas e o sino final (0 a 2). */
export type AjustesTrilha = { volume?: number; transicoes?: number | boolean };
/** O som com que um vídeo ou narração foi feito (video.json / narracao.json). Sem "trilha": só a voz. */
export type TrilhaGerada = { volume: number; transicoes: number; versao?: number };

const GRAVADA = "Este vídeo usa a sua voz gravada";
export type InfoGeracao = {
  gerado_em?: string; voz?: string; duracao?: number; cenas?: number; ajustes?: AjustesVoz;
  trilha?: TrilhaGerada; limpeza?: boolean; // limpeza: pausas da voz suavizadas (respiração e estalos fora)
};
export type Midia = {
  nome: string; chave: string; tamanho: number; mtime: number; versao: string;
  nuvem?: boolean; info?: InfoGeracao; assinatura?: string; // gerado no GitHub Actions e ainda não baixado pelo PC
};
export type Tarefa = { id: number; tipo: string; status: "pendente" | "rodando" | "feito" | "erro"; resultado: string | null; criadoEm: string };

/** artes: quantas imagens o post já tem (no carrossel, uma por slide); slides: quantos o texto pede. */
export type Resumo = Entrada & { status: Status; pasta: string | null; capa: string | null; artes: number; slides: number };

export type ParaVoce = { resumo: string; perguntas: { pergunta: string; resposta: string }[]; pastor: string };

export type Arte = { nome: string; src: string };

export type Detalhe = Omit<Resumo, "slides" | "artes"> & {
  imagens: string[];
  artes: Arte[]; // as mesmas imagens, com o nome do arquivo (01.png, 02.png… ou post.png)
  video: string | null;
  narracao: string | null; // prévia só do áudio (narracao.m4a)
  videoInfo: InfoGeracao | null;
  narracaoInfo: InfoGeracao | null;
  voz: AjustesVoz;
  trilha: AjustesTrilha | false | null; // o que o post pede para o próximo vídeo (null = padrão)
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
  gerar_texto: "gerar o texto", gerar_arte: "gerar a arte", gerar_video: "gerar o vídeo", gerar_audio: "gerar a narração",
  alterar_calendario: "atualizar o calendário", rotina: "rodar a rotina", remarcar: "remarcar datas",
};

const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const urlMidia = (m: Midia) => `/api/arquivo/${m.chave}?v=${m.versao}`;

type LinhaPost = {
  pasta: string | null; status: string | null; midias: Midia[] | null; conteudo: Record<string, unknown> | null;
  legenda: string | null; roteiro: string | null;
};
type LinhaCal = Entrada & LinhaPost & { data: string; slides?: number | null };

function midiasDe(formato: string, midias: Midia[] | null) {
  const lista = [...(midias ?? [])].sort((a, b) => a.nome.localeCompare(b.nome));
  const video = lista.find((m) => m.nome.endsWith(".mp4")) ?? null;
  const narracao = lista.find((m) => m.nome === "narracao.m4a") ?? null;
  const pngs = lista.filter((m) => m.nome.endsWith(".png"));
  const capa = formato === "animacao" ? pngs.find((m) => m.nome === "capa.png") : pngs[0];
  const artes = (formato === "animacao" ? [] : pngs).map((m) => ({ nome: m.nome, src: urlMidia(m) }));
  return {
    artes,
    imagens: artes.map((a) => a.src),
    video: video ? urlMidia(video) : null,
    capa: capa ? urlMidia(capa) : null,
    narracao: narracao ? urlMidia(narracao) : null,
    videoInfo: video?.info ?? null,
    narracaoInfo: narracao?.info ?? null,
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
    select ${COLS_CAL}, p.pasta, p.status, p.midias,
      case when jsonb_typeof(p.conteudo->'slides') = 'array' then jsonb_array_length(p.conteudo->'slides') else 0 end::int as slides
    from painel.calendario c left join painel.posts p on p.data = c.data and c.formato <> 'story'
    where c.data between ${de} and ${ate} order by c.data, (c.formato = 'story')`;
  return linhas.map(({ midias, status, pasta, slides, ...e }) => {
    const m = midiasDe(e.formato, midias);
    return { ...e, pasta, status: statusDe(e.formato, status), capa: m.capa, artes: m.artes.length, slides: slides ?? 0 };
  });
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
    ...e, pasta, status: statusDe(e.formato, status), capa: m.capa, imagens: m.imagens, artes: m.artes, video: m.video,
    narracao: m.narracao, videoInfo: m.videoInfo, narracaoInfo: m.narracaoInfo, voz: (j.voz as AjustesVoz | undefined) ?? {},
    trilha: trilhaDe(j),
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

/** Põe um pedido na fila (GitHub ou PC). Se já houver um igual esperando, só atualiza os argumentos
 * (menos mudanças de calendário: cada uma leva a própria entrada, e post e story podem mudar no mesmo dia). */
export async function enfileirar(tipo: keyof typeof NOME_TAREFA, data: string | null, args: Record<string, unknown> = {}) {
  const [existente] = tipo === "alterar_calendario" ? [] : await sql<{ id: number }[]>`
    update painel.tarefas set args = ${sql.json(args as never)}
    where id = (select id from painel.tarefas where tipo = ${tipo} and data is not distinct from ${data} and status = 'pendente' limit 1)
    returning id::int`;
  if (existente) return existente.id;
  const [nova] = await sql<{ id: number }[]>`
    insert into painel.tarefas (tipo, data, args) values (${tipo}, ${data}, ${sql.json(args as never)}) returning id::int`;
  // texto, arte, calendário e rotina: avisa o GitHub para começar já (vídeo e narração têm o próprio disparo)
  if (tipo !== "gerar_video" && tipo !== "gerar_audio" && ondeExecutar() === "nuvem") await dispararExecutor();
  return nova.id;
}

export const AVISO_FILA = ondeExecutar() === "pc"
  ? "Pedido na fila: seu computador processa assim que estiver ligado (o painel atualiza sozinho)."
  : "Pedido na fila: o GitHub faz em poucos minutos (até uns 15 para começar) e o painel atualiza sozinho.";

/** Pede vídeo ou só a narração de um reels animado: na nuvem (GitHub Actions) ou no PC, conforme VIDEO_ONDE. */
export async function pedirVideo(data: string, tipo: "gerar_video" | "gerar_audio" = "gerar_video"): Promise<string> {
  const onde = ondeGerarVideo();
  const id = await enfileirar(tipo, data, { onde });
  const oque = tipo === "gerar_audio" ? "A narração" : "O vídeo";
  if (onde === "pc") return AVISO_FILA;
  const prazo = tipo === "gerar_audio" ? "alguns minutos" : "uns 10 a 20 minutos";
  return (await dispararNuvem(id))
    ? `Pedido enviado ao GitHub Actions. ${oque} fica pronto em ${prazo} (se a voz clonada precisar rodar no processador, até uma hora); o painel atualiza sozinho.`
    : `Pedido na fila da nuvem: o GitHub Actions confere a fila a cada 15 minutos. ${oque} leva ${prazo} depois de começar.`;
}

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

const CAMPOS_CENA = ["narracao", "texto", "destaque", "visual", "referencia", "pronuncia"];

export async function editarCenas(data: string, mudancas: { numero: number; campos: Partial<Cena> }[]) {
  const l = await entradaDe(data);
  if (l.formato !== "animacao") throw new Error("Só reels animados têm cenas.");
  await alterarConteudo(data, (j) => {
    const cenas = (j.cenas as Cena[]) ?? [];
    const gravada = (j.voz as AjustesVoz | undefined)?.motor === "gravada";
    for (const { numero, campos } of mudancas) {
      const c = cenas[numero - 1];
      if (!c) throw new Error(`O vídeo tem ${cenas.length} cena(s); não existe a cena ${numero}.`);
      // a gravação vale para o texto exato: mudar a fala pede gravar a cena de novo (tela e visual podem mudar)
      if (gravada && campos.narracao !== undefined && campos.narracao.trim() !== c.narracao.trim())
        throw new Error(`${GRAVADA}: para mudar a fala da cena ${numero}, grave essa cena de novo com o texto novo (ou troque para a voz clonada).`);
      if (gravada && campos.pronuncia !== undefined)
        throw new Error(`${GRAVADA}: a pronúncia é a da sua gravação; para corrigir, grave a cena ${numero} de novo.`);
      for (const [k, v] of Object.entries(campos)) {
        if (!CAMPOS_CENA.includes(k)) throw new Error(`Campo de cena desconhecido: ${k}`);
        if (k === "visual" && !(VISUAIS as readonly string[]).includes(String(v))) throw new Error(`Visual "${v}" não existe. Use: ${VISUAIS.join(", ")}`);
        if ((k === "narracao" || k === "pronuncia") && String(v).split(/\s+/).length > 40) throw new Error(`Cena ${numero}: o texto falado passou de 40 palavras.`);
        if (k === "pronuncia" && !String(v).trim()) delete c.pronuncia;
        else (c as Record<string, unknown>)[k] = String(v).trim();
      }
    }
  });
  return pedirVideo(data);
}

/** Muda a voz do vídeo (motor, expressividade, velocidade) e/ou refaz o áudio de cenas; depois pede narração ou vídeo. */
export async function ajustarVoz(data: string, ajustes: AjustesVoz & { refazerCenas?: number[] }, depois: "audio" | "video") {
  const l = await entradaDe(data);
  if (l.formato !== "animacao") throw new Error("Só reels animados têm narração.");
  const { refazerCenas = [], ...voz } = ajustes;
  const atual = ((l.conteudo as Record<string, unknown> | null)?.voz as AjustesVoz | undefined)?.motor;
  if (atual === "gravada" && !voz.motor && (refazerCenas.length || voz.expressividade !== undefined || voz.velocidade !== undefined))
    throw new Error(`${GRAVADA}: expressividade, velocidade e tomadas novas só valem para a voz clonada. Para mudar o som, grave as cenas de novo.`);
  if (voz.motor === "gravada" && atual !== "gravada")
    throw new Error("A voz gravada entra quando o autor manda a gravação das cenas; o painel não liga sozinho.");
  if (voz.expressividade !== undefined && (voz.expressividade < 0.25 || voz.expressividade > 0.9)) throw new Error("Expressividade vai de 0,25 a 0,9 (padrão 0,45).");
  if (voz.velocidade !== undefined && (voz.velocidade < 0.8 || voz.velocidade > 1.25)) throw new Error("Velocidade vai de 0,8 a 1,25 (padrão 1).");
  await alterarConteudo(data, (j) => {
    const atual = (j.voz as AjustesVoz | undefined) ?? {};
    const nova = { ...atual, ...Object.fromEntries(Object.entries(voz).filter(([, v]) => v !== undefined)) };
    if (Object.keys(nova).length) j.voz = nova;
    const cenas = (j.cenas as Cena[]) ?? [];
    for (const n of refazerCenas) {
      const c = cenas[n - 1];
      if (!c) throw new Error(`O vídeo tem ${cenas.length} cena(s); não existe a cena ${n}.`);
      c.tomada = (c.tomada ?? 0) + 1;
    }
  });
  return pedirVideo(data, depois === "audio" ? "gerar_audio" : "gerar_video");
}

function trilhaDe(j: Record<string, unknown>): AjustesTrilha | false | null {
  const t = j.trilha;
  if (t === false) return false;
  return t && typeof t === "object" ? (t as AjustesTrilha) : null;
}

const numero = (x: number) => String(x).replace(".", ",");
const nivel = (x: number) => (x === 0 ? "desligado" : x === 1 ? "padrão (1)" : `${numero(x)} (${x < 1 ? "mais baixo" : "mais alto"} que o padrão 1)`);

/** Resumo do som para o assistente: como o vídeo atual saiu e o que o post pede para o próximo. */
export function descreverSom(d: Pick<Detalhe, "video" | "videoInfo" | "trilha">): { videoAtual: string; proximoVideo: string } {
  const g = d.videoInfo?.trilha;
  const voz = d.videoInfo?.voz === "gravada" ? "a gravação real do autor" : d.videoInfo?.voz === "gemini" ? "a voz do Gemini (reserva)" : "a voz clonada do autor";
  const limpeza = d.videoInfo?.limpeza ? ", com as pausas da voz limpas" : "";
  const videoAtual = !d.video ? "ainda não há vídeo"
    : g ? `${voz}${limpeza}, com fundo musical ${nivel(g.volume)} e transições (sopro e sino) ${nivel(g.transicoes)}`
    : `${voz}${limpeza}, SEM fundo musical nem transições (vídeo feito antes da trilha ou com a trilha desligada)`;
  const t = d.trilha;
  const proximoVideo = t === false ? "trilha desligada pelo autor: só a voz"
    : !t ? "padrão: fundo musical e transições no volume 1"
    : `fundo ${nivel(typeof t.volume === "number" ? t.volume : 1)}; transições ${nivel(typeof t.transicoes === "number" ? t.transicoes : t.transicoes === false ? 0 : 1)}`;
  return { videoAtual, proximoVideo };
}

/**
 * Ajusta o fundo musical e as transições de um reels animado (conteudo.trilha) e pede de novo o vídeo ou a narração.
 * volume e transicoes vão de 0 a 2 (1 = padrão aprovado); desligar = só a voz; padrao = volta ao padrão.
 */
export async function ajustarTrilha(
  data: string, pedido: { volume?: number; transicoes?: number; desligar?: boolean; padrao?: boolean }, depois: "audio" | "video" = "video",
) {
  const l = await entradaDe(data);
  if (l.formato !== "animacao") throw new Error("Só reels animados têm fundo musical.");
  const { volume, transicoes, desligar, padrao } = pedido;
  if (!desligar && !padrao && volume === undefined && transicoes === undefined)
    throw new Error("Diga o que mudar: volume do fundo, transições, desligar ou voltar ao padrão.");
  for (const [nome, v] of [["volume", volume], ["transicoes", transicoes]] as const)
    if (v !== undefined && !(v >= 0 && v <= 2)) throw new Error(`${nome === "volume" ? "O volume do fundo" : "As transições"} vão de 0 a 2 (1 = padrão).`);
  // o vídeo atual é da gravação do autor, mas o post está marcado para outra voz: refazer trocaria a voz dele
  const voz = ((l.conteudo as Record<string, unknown> | null)?.voz as AjustesVoz | undefined)?.motor;
  if (midiasDe(l.formato, l.midias).videoInfo?.voz === "gravada" && voz !== "gravada")
    throw new Error("O vídeo atual usa a sua gravação, mas o post está marcado para a voz clonada: refazer agora trocaria a sua voz. "
      + "Antes, a gravação precisa ser importada de novo (o post volta a ficar com a voz gravada); depois o fundo pode ser ajustado.");
  let resumo = "";
  await alterarConteudo(data, (j) => {
    if (desligar) j.trilha = false;
    else if (padrao) delete j.trilha;
    else {
      const t: AjustesTrilha = { ...(trilhaDe(j) || {}) };
      if (volume !== undefined) t.volume = Math.round(volume * 100) / 100;
      if (transicoes !== undefined) t.transicoes = Math.round(transicoes * 100) / 100;
      j.trilha = t;
    }
    resumo = descreverSom({ video: null, videoInfo: null, trilha: trilhaDe(j) }).proximoVideo;
  });
  return `Som do próximo vídeo: ${resumo}. O post voltou para rascunho. ${await pedirVideo(data, depois === "audio" ? "gerar_audio" : "gerar_video")}`;
}

/** Gera só a narração (mais rápido) para o autor ouvir antes do vídeo. Não muda o status do post. */
export async function gerarNarracao(data: string) {
  const l = await postObrigatorio(data);
  if (l.formato !== "animacao") throw new Error("Só reels animados têm narração.");
  return pedirVideo(data, "gerar_audio");
}

/** Pede de novo a arte (post/carrossel) ou o vídeo (animação). */
export async function gerarArte(data: string) {
  const l = await postObrigatorio(data);
  if (l.formato === "reels") throw new Error("Reels gravado não tem arte gerada; o roteiro é para você gravar.");
  if (l.formato === "animacao") return pedirVideo(data);
  await enfileirar("gerar_arte", data);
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

/** Cria ou altera a entrada do calendário. O banco muda na hora; a planilha é atualizada depois, pela fila. */
export async function alterarCalendario(data: string, campos: Partial<Entrada>): Promise<Entrada> {
  validarData(data);
  let [atual] = await sql<(Entrada | undefined)[]>`
    select ${COLS_CAL} from painel.calendario c where c.data = ${data}
    order by (c.formato = ${campos.formato ?? ""}) desc, (c.formato = 'story') limit 1`;
  // dia que só tem story ganhando um post: é uma entrada nova ao lado do story, não a troca dele
  if (atual?.formato === "story" && campos.formato && campos.formato !== "story") atual = undefined;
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

export type NovoPost = {
  data: string; formato: "post" | "carrossel" | "reels" | "animacao"; tema: string;
  base?: string; serie?: string; ocasiao_ipb?: string; notas?: string; instrucoes?: string;
};

const NOME_FORMATO: Record<string, string> = { post: "post", carrossel: "carrossel", reels: "reels gravado", animacao: "reels animado", story: "story" };
const hojeRecife = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Recife" });
const maisDias = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/**
 * Post novo de ponta a ponta: confere a data, cria a entrada no calendário e pede o texto (que já traz a arte;
 * na animação, o vídeo é pedido assim que o texto fica pronto). Com aplicar=false só mostra o plano e os avisos.
 * Na fila, o calendário vem antes do texto (sincronizar.mjs garante: o texto espera o calendário da mesma data).
 */
export async function criarPost(p: NovoPost, aplicar: boolean): Promise<{ ok: boolean; texto: string }> {
  validarData(p.data);
  const tema = p.tema.trim();
  if (!tema) throw new Error("Informe o tema do post.");
  if ((p.formato as string) === "story") throw new Error("Stories são feitos direto no app do Instagram.");
  if (!["post", "carrossel", "reels", "animacao"].includes(p.formato)) throw new Error(`Formato desconhecido: ${p.formato}`);
  const hoje = hojeRecife();
  if (p.data < hoje) return { ok: false, texto: `${ddmm(p.data)} já passou. Escolha uma data a partir de hoje (${ddmm(hoje)}).` };
  const dia = DIAS[new Date(`${p.data}T12:00:00`).getDay()];

  // data ocupada? (um story no mesmo dia não impede: post e story convivem)
  const doDia = await sql<(Entrada & { status: string | null })[]>`
    select ${COLS_CAL}, p.status from painel.calendario c left join painel.posts p on p.data = c.data and c.formato <> 'story'
    where c.data = ${p.data}`;
  const ocupado = doDia.find((e) => e.formato !== "story");
  if (ocupado) {
    const perto = await sql<{ data: string }[]>`
      select d::date::text as data from generate_series(${maisDias(p.data, -3)}::date, ${maisDias(p.data, 7)}::date, interval '1 day') d
      where d::date >= ${hoje}::date and d::date <> ${p.data}::date
        and not exists (select 1 from painel.calendario c where c.data = d::date and c.formato <> 'story')
      order by abs(d::date - ${p.data}::date) limit 4`;
    return {
      ok: false,
      texto: `${dia} ${ddmm(p.data)} já tem ${NOME_FORMATO[ocupado.formato] ?? ocupado.formato}: "${ocupado.tema}" (${ocupado.status ?? "sem texto"})`
        + `${ocupado.ocasiao_ipb ? `, data especial da IPB (${ocupado.ocasiao_ipb})` : ""}. Nada foi criado. `
        + `Opções: outra data (livres perto: ${perto.map((x) => `${DIAS[new Date(`${x.data}T12:00:00`).getDay()]} ${ddmm(x.data)}`).join(", ") || "nenhuma nos próximos dias"}), `
        + "trocar o tema dessa entrada (alterar_calendario e depois gerar_texto, só se o autor quiser substituir) ou remarcar a que está lá (remarcar_posts).",
    };
  }

  const avisos: string[] = [];
  if (p.data === hoje) avisos.push("É para hoje: o texto e a arte levam alguns minutos, e o post ainda precisa da sua aprovação.");
  if (!["Ter", "Qui", "Dom"].includes(dia)) avisos.push(`${dia} não é dia habitual de postagem (terça, quinta e domingo). Tudo bem se for de propósito.`);
  if (p.formato === "animacao" && dia !== "Qui") avisos.push("O reels animado costuma ser às quintas.");
  if (p.formato === "reels") avisos.push("Reels gravado vira roteiro para você gravar: não tem arte nem vídeo gerados.");
  const story = doDia.find((e) => e.formato === "story");
  if (story) avisos.push(`Nesse dia também há um story ("${story.tema}"); ele continua.`);
  const especiais = await sql<{ data: string; tema: string; ocasiao_ipb: string }[]>`
    select data::text, tema, ocasiao_ipb from painel.calendario
    where ocasiao_ipb <> '' and data between ${maisDias(p.data, -3)}::date and ${maisDias(p.data, 3)}::date and data <> ${p.data}::date
    order by data`;
  for (const e of especiais) avisos.push(`Perto há uma data especial da IPB: ${ddmm(e.data)}, ${e.ocasiao_ipb} ("${e.tema}"). Confira se os dois posts não disputam atenção.`);
  const pedido = `${tema} ${p.instrucoes ?? ""} ${p.notas ?? ""}`;
  if (/\b(convit|convid|reuni|encontro|evento|culto|programa)/i.test(pedido) && !/\d{1,2}\s*(h|:)|\bhoras?\b/i.test(p.notas ?? ""))
    avisos.push("O post convida para um evento e as notas não trazem dia, horário ou lugar: pergunte ao autor se quer incluir (ou se o convite fica geral). A IA não inventa esses detalhes.");
  if ((await estadoPublicacao()).pausada) avisos.push("A publicação está pausada: o post fica pronto, mas não sai no Instagram até você retomar.");

  const depois = p.formato === "animacao" ? "o vídeo é pedido sozinho assim que o texto fica pronto (mais uns 10 a 20 minutos)"
    : p.formato === "reels" ? "o roteiro fica no painel para você gravar"
    : "a arte é gerada junto com o texto";
  const plano = [
    `${NOME_FORMATO[p.formato]} em ${dia} ${ddmm(p.data)} (${p.data})`,
    `tema: "${tema}"`,
    p.base ? `base: ${p.base}` : "base: a IA escolhe um texto central",
    p.serie ? `série: ${p.serie}` : "",
    p.ocasiao_ipb ? `ocasião: ${p.ocasiao_ipb}` : "",
    p.instrucoes ? `orientações para a IA: ${p.instrucoes.slice(0, 300)}` : "",
  ].filter(Boolean).join("; ");
  const passos = `Passos: 1) entrada no calendário; 2) texto pela IA no GitHub (poucos minutos; até uns 15 para começar); 3) ${depois}.`;

  if (!aplicar) {
    return { ok: true, texto: [`SIMULAÇÃO (nada foi criado). Plano: ${plano}.`, passos,
      avisos.length ? `Avisos: ${avisos.join(" ")}` : "Sem conflitos de data.",
      "Mostre o plano ao autor em poucas linhas e, com o \"sim\" dele, chame criar_post de novo com confirmar=true."].join("\n") };
  }

  await alterarCalendario(p.data, {
    formato: p.formato, tema, base: p.base?.trim() ?? "", serie: p.serie?.trim() || "Avulso",
    ocasiao_ipb: p.ocasiao_ipb?.trim() ?? "", notas: p.notas?.trim() ?? "",
  });
  await gerarTexto(p.data, p.instrucoes ?? "");
  return { ok: true, texto: [`CRIADO. ${plano}.`, passos,
    avisos.length ? `Avisos: ${avisos.join(" ")}` : "",
    "Quando o texto ficar pronto (e depois a arte ou o vídeo), chega um aviso no sino do painel e no celular inscrito; se der erro, também avisa."]
    .filter(Boolean).join("\n") };
}

export async function rodarRotina() {
  await enfileirar("rotina", null);
  return AVISO_FILA;
}

export function dataValida(data: string) {
  return RE_DATA.test(data);
}
