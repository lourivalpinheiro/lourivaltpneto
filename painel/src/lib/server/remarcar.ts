import "server-only";
import type postgres from "postgres";
import { validarData } from "./caminhos";
import { sql } from "./db";
import { dispararExecutor, ondeExecutar } from "./nuvem";

/** Depois que a remarcação vale no banco, avisa o GitHub para atualizar a planilha e as pastas já. */
async function comDisparo(r: Promise<Resultado>): Promise<Resultado> {
  const feito = await r;
  if (!feito.simulado && ondeExecutar() === "nuvem") await dispararExecutor();
  return feito;
}

// Remarcar datas de posts e pausar a publicação.
// O banco muda na hora (o painel e o assistente já veem as datas novas). O executor (GitHub Actions, ou o PC com EXECUTOR=pc) recebe um pedido
// "remarcar" e aplica o mesmo plano nas pastas (posts/AAAA-MM-DD_tema) e na planilha do calendário.
//
// Regras que valem no código, não só no prompt do assistente:
// - nunca para hoje nem para o passado (nada é publicado de surpresa);
// - post publicado (ou sendo publicado) não se move;
// - post aprovado que for ADIANTADO volta para rascunho (precisa de nova aprovação); adiado, continua aprovado;
// - datas especiais da IPB (ocasiao_ipb) ficam paradas no "adiar", a não ser que se peça o contrário;
// - toda remarcação fica registrada e a última pode ser desfeita.

type Tx = postgres.TransactionSql;

export type Movimento = { de: string; para: string; formato?: string };
type Linha = { data: string; dia: string; formato: string; serie: string; tema: string; base: string; ocasiao_ipb: string; notas: string };
type Post = { data: string; pasta: string; status: string; instagram: { estado?: string } | null };

export type Passo = {
  de: string; para: string; formato: string; tema: string; status: string;
  pasta: string | null; novaPasta: string | null; voltaRascunho: boolean; ocasiao: string;
};
export type Plano = { passos: Passo[]; avisos: string[]; fixos: string[] };

const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const DIAS_DE_POSTAR = new Set(["Ter", "Qui", "Dom"]);
const MAX_PASSOS = 400;

export const hoje = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Recife" });
const diaDe = (data: string) => DIAS[new Date(`${data}T12:00:00`).getDay()];
export const somarDias = (data: string, n: number) => {
  const x = new Date(`${data}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const curta = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}${d.slice(0, 4) === hoje().slice(0, 4) ? "" : `/${d.slice(0, 4)}`}`;
const chave = (data: string, formato: string) => `${data}|${formato === "story" ? "story" : "post"}`;

// ------------------------------------------------------------------ pausa
export type EstadoPublicacao = { pausada: boolean; motivo: string; desde: string | null; por: string };

export async function estadoPublicacao(): Promise<EstadoPublicacao> {
  const [l] = await sql<{ valor: Partial<EstadoPublicacao> }[]>`select valor from painel.config where chave = 'publicacao'`;
  return { pausada: false, motivo: "", desde: null, por: "", ...(l?.valor ?? {}) };
}

async function gravarPublicacao(valor: EstadoPublicacao) {
  await sql`
    insert into painel.config (chave, valor) values ('publicacao', ${sql.json(valor as never)})
    on conflict (chave) do update set valor = excluded.valor, atualizado_em = now()`;
}

export async function pausarPublicacao(motivo: string, por: "autor" | "assistente") {
  await gravarPublicacao({ pausada: true, motivo: motivo.trim().slice(0, 300), desde: new Date().toISOString(), por });
}

export async function retomarPublicacao(por: "autor" | "assistente") {
  await gravarPublicacao({ pausada: false, motivo: "", desde: new Date().toISOString(), por });
}

// ---------------------------------------------------------------- planejar
// permitirHoje: só no desfazer (devolver um post para hoje); nesse caso ele volta como rascunho e não sai sozinho.
async function planejar(tx: Tx, movimentos: Movimento[], permitirHoje = false): Promise<Plano> {
  await tx`select pg_advisory_xact_lock(424242)`; // uma remarcação por vez
  if (!movimentos.length) throw new Error("Nenhuma mudança de data informada.");
  if (movimentos.length > MAX_PASSOS) throw new Error(`Mudanças demais de uma vez (${movimentos.length}; máximo ${MAX_PASSOS}).`);
  const h = hoje();
  const erros: string[] = [];
  const avisos: string[] = [];
  const datas = [...new Set(movimentos.flatMap((m) => [validarData(m.de), validarData(m.para)]))];

  const cal = await tx<Linha[]>`
    select data::text, dia, formato, serie, tema, base, ocasiao_ipb, notas from painel.calendario where data = any(${datas}::date[])`;
  const posts = await tx<Post[]>`select data::text, pasta, status, instagram from painel.posts where data = any(${datas}::date[])`;
  const rodando = await tx<{ data: string; tipo: string }[]>`
    select data::text, tipo from painel.tarefas
    where (status = 'rodando' and data = any(${datas}::date[])) or (status = 'pendente' and tipo = 'alterar_calendario' and data = any(${datas}::date[]))`;
  const postDe = new Map(posts.map((p) => [p.data, p]));

  const passos: Passo[] = [];
  const saem = new Set<string>();
  for (const m of movimentos) {
    if (m.de === m.para) { erros.push(`${curta(m.de)}: a data nova é igual à atual.`); continue; }
    if (m.para < h || (m.para === h && !permitirHoje)) {
      erros.push(`${curta(m.de)} → ${curta(m.para)}: só dá para remarcar para depois de hoje (${curta(h)}).`); continue;
    }
    const doDia = cal.filter((l) => l.data === m.de);
    const linha = m.formato ? doDia.find((l) => l.formato === m.formato) : doDia.find((l) => l.formato !== "story") ?? doDia[0];
    if (!linha) { erros.push(`${curta(m.de)}: não há${m.formato ? ` ${m.formato}` : " nada"} no calendário nessa data.`); continue; }
    const k = chave(m.de, linha.formato);
    if (saem.has(k)) { erros.push(`${curta(m.de)}: aparece duas vezes na lista.`); continue; }
    saem.add(k);
    const post = linha.formato === "story" ? undefined : postDe.get(m.de);
    if (post?.status === "publicado" || post?.instagram?.estado === "publicando") {
      erros.push(`${curta(m.de)} (${linha.tema}): já foi publicado ou está sendo publicado; não pode mudar de data.`); continue;
    }
    const ocupado = rodando.find((t) => t.data === m.de || t.data === m.para);
    if (ocupado) {
      erros.push(`${curta(ocupado.data)}: há um pedido rodando nessa data agora (${ocupado.tipo}). Tente de novo em alguns minutos.`); continue;
    }
    const voltaRascunho = post?.status === "aprovado" && (m.para < m.de || m.para === h);
    passos.push({
      de: m.de, para: m.para, formato: linha.formato, tema: linha.tema, status: post?.status ?? "sem texto",
      pasta: post?.pasta ?? null, novaPasta: post ? post.pasta.replace(/^(posts|reels)\/\d{4}-\d{2}-\d{2}/, `$1/${m.para}`) : null,
      voltaRascunho, ocasiao: linha.ocasiao_ipb,
    });
    const dia = diaDe(m.para);
    if (!DIAS_DE_POSTAR.has(dia)) avisos.push(`${curta(m.para)} é ${dia}, fora dos dias de postagem (ter, qui, dom).`);
    if (linha.formato === "animacao" && dia !== "Qui") avisos.push(`"${linha.tema}" é animação; o costume é quinta.`);
    if (linha.ocasiao_ipb) avisos.push(`"${linha.tema}" era para ${linha.ocasiao_ipb}; fora dessa data pode perder o sentido.`);
    if (voltaRascunho) avisos.push(`"${linha.tema}" estava aprovado e foi ${m.para === h ? "devolvido para hoje" : "adiantado"}: voltou para rascunho e precisa de nova aprovação.`);
  }

  // ocupação final: o que fica + o que chega (uma data aceita um post e um story)
  const ocupacao = new Map<string, string>();
  for (const l of cal) if (!saem.has(chave(l.data, l.formato))) ocupacao.set(chave(l.data, l.formato), l.tema);
  for (const p of posts) if (!saem.has(chave(p.data, "post")) && !ocupacao.has(chave(p.data, "post"))) ocupacao.set(chave(p.data, "post"), p.pasta);
  for (const p of passos) {
    const k = chave(p.para, p.formato);
    const la = ocupacao.get(k);
    if (la) erros.push(`${curta(p.para)} já tem "${la}". Mova esse também (na mesma lista) ou escolha outra data para "${p.tema}".`);
    else ocupacao.set(k, p.tema);
  }
  if (erros.length) throw new Error(`Nada foi mudado. ${erros.join(" ")}`);
  return { passos, avisos: [...new Set(avisos)], fixos: [] };
}

// ----------------------------------------------------------------- aplicar
async function aplicar(tx: Tx, plano: Plano, motivo: string, origem: string, extra: Record<string, unknown> = {}) {
  const ps = plano.passos;
  const de = ps.map((p) => p.de), para = ps.map((p) => p.para), fmt = ps.map((p) => p.formato);

  // calendário: tira as linhas movidas e põe de volta nas datas novas
  const linhas = await tx<Linha[]>`
    delete from painel.calendario c using unnest(${de}::date[], ${fmt}::text[]) as m(de, formato)
    where c.data = m.de and c.formato = m.formato
    returning c.data::text, c.dia, c.formato, c.serie, c.tema, c.base, c.ocasiao_ipb, c.notas`;
  const novas = linhas.map((l) => {
    const p = ps.find((x) => x.de === l.data && x.formato === l.formato)!;
    return { ...l, data: p.para, dia: diaDe(p.para) };
  });
  if (novas.length) await tx`insert into painel.calendario ${tx(novas)}`;

  // posts: duas etapas (afasta para uma data provisória e depois põe na nova), para permitir trocas entre datas
  const comPost = ps.filter((p) => p.pasta);
  if (comPost.length) {
    const d = comPost.map((p) => p.de), n = comPost.map((p) => p.para), pa = comPost.map((p) => p.novaPasta!);
    const vr = comPost.map((p) => p.voltaRascunho);
    await tx`update painel.posts set data = data - 1000000 where data = any(${d}::date[])`;
    await tx`
      update painel.posts p set
        data = m.para, pasta = m.pasta,
        conteudo = case when m.volta then jsonb_set(jsonb_set(coalesce(p.conteudo, '{}'), '{data}', to_jsonb(m.para::text)), '{status}', '"rascunho"') - 'aprovado_em'
                        else jsonb_set(coalesce(p.conteudo, '{}'), '{data}', to_jsonb(m.para::text)) end,
        status = case when m.volta then 'rascunho' else p.status end,
        aprovado_em = case when m.volta then null else p.aprovado_em end,
        pendente_local = true, atualizado_em = now()
      from unnest(${d}::date[], ${n}::date[], ${pa}::text[], ${vr}::bool[]) as m(de, para, pasta, volta)
      where p.data = m.de - 1000000`;
  }

  // pedidos ainda na fila acompanham o post
  await tx`
    update painel.tarefas t set data = m.para from unnest(${de}::date[], ${para}::date[]) as m(de, para)
    where t.status = 'pendente' and t.tipo in ('gerar_texto', 'gerar_arte', 'gerar_video', 'gerar_audio') and t.data = m.de`;

  const [t] = await tx<{ id: number }[]>`
    insert into painel.tarefas (tipo, data, args)
    values ('remarcar', null, ${tx.json({ passos: ps, motivo: motivo.trim().slice(0, 300), origem, ...extra } as never)})
    returning id::int`;
  return t.id;
}

// ------------------------------------------------------------- operações
export type Resultado = { simulado: boolean; pedido?: number; plano: Plano; resumo: string };

function resumir(plano: Plano, simulado: boolean, pedido?: number) {
  const mostrar = plano.passos.slice(0, 20).map((p) => `${curta(p.de)} → ${curta(p.para)} (${p.tema})${p.voltaRascunho ? " [voltou para rascunho]" : ""}`);
  const resto = plano.passos.length > 20 ? ` … e mais ${plano.passos.length - 20}.` : "";
  return [
    `${simulado ? "Simulação (nada mudou)" : `Remarcado (pedido #${pedido})`}: ${plano.passos.length} entrada(s).`,
    mostrar.join("; ") + resto,
    plano.fixos.length ? `Ficaram na data (datas especiais): ${plano.fixos.join("; ")}.` : "",
    plano.avisos.length ? `Avisos: ${plano.avisos.join(" ")}` : "",
  ].filter(Boolean).join("\n");
}

export async function remarcar(movimentos: Movimento[], motivo: string, origem: "autor" | "assistente", simular = false): Promise<Resultado> {
  return comDisparo(sql.begin(async (tx) => {
    const plano = await planejar(tx, movimentos);
    if (simular) return { simulado: true, plano, resumo: resumir(plano, true) };
    const pedido = await aplicar(tx, plano, motivo, origem);
    return { simulado: false, pedido, plano, resumo: resumir(plano, false, pedido) };
  }) as Promise<Resultado>);
}

/** Empurra o calendário: tudo a partir de uma data anda N semanas (mesmo dia da semana, mesma ordem).
 *  Datas especiais da IPB ficam paradas; quem cairia em cima delas anda mais uma semana. O calendário inteiro
 *  (até o fim do ano seguinte, se for o caso) anda junto, para nada se sobrepor. */
export async function adiar(aPartirDe: string, semanas: number, motivo: string, origem: "autor" | "assistente",
  opcoes: { moverDatasEspeciais?: boolean; simular?: boolean } = {}): Promise<Resultado> {
  validarData(aPartirDe);
  if (!Number.isInteger(semanas) || semanas < 1 || semanas > 52) throw new Error("Informe de 1 a 52 semanas.");
  return comDisparo(sql.begin(async (tx) => {
    const todas = await tx<(Linha & { status: string | null; estado: string | null })[]>`
      select c.data::text, c.dia, c.formato, c.serie, c.tema, c.base, c.ocasiao_ipb, c.notas, p.status, p.instagram->>'estado' as estado
      from painel.calendario c left join painel.posts p on p.data = c.data and c.formato <> 'story'
      where c.data >= ${aPartirDe} order by c.data, c.formato`;
    const fixa = (l: (typeof todas)[number]) =>
      l.status === "publicado" || l.estado === "publicando" || (!opcoes.moverDatasEspeciais && Boolean(l.ocasiao_ipb));
    const ocupado = new Set(todas.filter(fixa).map((l) => chave(l.data, l.formato)));
    const movimentos: Movimento[] = [];
    for (const l of todas.filter((x) => !fixa(x))) {
      let alvo = somarDias(l.data, 7 * semanas);
      while (ocupado.has(chave(alvo, l.formato))) alvo = somarDias(alvo, 7);
      ocupado.add(chave(alvo, l.formato));
      movimentos.push({ de: l.data, para: alvo, formato: l.formato });
    }
    if (!movimentos.length) throw new Error(`Nada a adiar a partir de ${curta(aPartirDe)}.`);
    const plano = await planejar(tx, movimentos);
    // datas especiais que ficaram paradas nas próximas 8 semanas (as mais distantes não interessam agora)
    const limite = somarDias(aPartirDe, 7 * (semanas + 8));
    plano.fixos = todas.filter((l) => fixa(l) && l.ocasiao_ipb && l.status !== "publicado" && l.data <= limite)
      .map((l) => `${curta(l.data)} ${l.tema}`);
    if (opcoes.simular) return { simulado: true, plano, resumo: resumir(plano, true) };
    const pedido = await aplicar(tx, plano, motivo, origem);
    return { simulado: false, pedido, plano, resumo: resumir(plano, false, pedido) };
  }) as Promise<Resultado>);
}

/** Desfaz a última remarcação que ainda não foi desfeita (as datas voltam; aprovações não voltam sozinhas). */
export async function desfazerUltima(origem: "autor" | "assistente", simular = false): Promise<Resultado> {
  return comDisparo(sql.begin(async (tx) => {
    const [t] = await tx<{ id: number; args: { passos: Passo[] } }[]>`
      select id::int, args from painel.tarefas
      where tipo = 'remarcar' and args->>'desfaz' is null and args->>'desfeita_por' is null
      order by id desc limit 1`;
    if (!t) throw new Error("Não há remarcação para desfazer.");
    const movimentos = t.args.passos.map((p) => ({ de: p.para, para: p.de, formato: p.formato }));
    const plano = await planejar(tx, movimentos, true);
    if (simular) return { simulado: true, plano, resumo: resumir(plano, true) };
    const pedido = await aplicar(tx, plano, `desfaz a remarcação #${t.id}`, origem, { desfaz: t.id });
    await tx`update painel.tarefas set args = args || ${tx.json({ desfeita_por: pedido } as never)} where id = ${t.id}`;
    return { simulado: false, pedido, plano, resumo: resumir(plano, false, pedido) };
  }) as Promise<Resultado>);
}
