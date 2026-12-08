import "server-only";
import { createHash } from "node:crypto";
import { validarData } from "./caminhos";
import { sql } from "./db";
import { AVISO_FILA, enfileirar } from "./conteudo";

// Layouts das artes (post e carrossel). A mesma lista e a mesma regra de escolha estão em ferramentas/gerar_posts.py:
// os dias de postagem (terça, quinta, domingo) seguem a sequência abaixo, que não repete vizinhos próximos;
// "layout" no conteudo.json fixa um deles.
export const LAYOUTS = ["curva", "faixa", "circulo", "marfim", "simbolo", "grade", "gigante", "moldura"] as const;
export type Layout = (typeof LAYOUTS)[number];
export const SIMBOLOS = ["cruz", "biblia", "lampada", "trigo", "estrela", "coroa", "broto"] as const;

export const DESCRICAO_LAYOUT: Record<Layout, string> = {
  curva: "clássico: fundo verde em degradê com a linha curva em limão",
  faixa: "bloco verde em cima e marfim embaixo, com borda em onda",
  circulo: "anéis de luz atrás do texto, tudo centralizado",
  marfim: "papel marfim, régua verde à esquerda, visual de livro",
  simbolo: "desenho grande em traço fino (cruz vazia, Bíblia, lâmpada, trigo, estrela, coroa ou broto)",
  grade: "papel pontilhado, bloco limão com o número e rodapé verde",
  gigante: "cartaz: título enorme em caixa alta e número vazado",
  moldura: "cartão marfim sobre o verde, etiqueta presa na borda",
};

const INICIO = Date.UTC(2026, 0, 5, 12); // uma segunda-feira, ao meio-dia (UTC)
const dia = (d: string) => new Date(`${d}T12:00:00Z`);
const hash = (t: string) => BigInt(`0x${createHash("sha1").update(t).digest("hex")}`);

/** Posição do dia na sequência de dias de postagem (terça, quinta, domingo); null nos outros dias. */
function vaga(d: Date): number | null {
  const pos = ({ 2: 0, 4: 1, 0: 2 } as Record<number, number>)[d.getUTCDay()];
  if (pos === undefined) return null;
  return Math.floor(Math.round((d.getTime() - INICIO) / 86_400_000) / 7) * 3 + pos;
}

/** Layout que a arte usa quando o post não fixa um (mesma conta do gerar_posts.py). */
export function layoutAutomatico(data: string, pasta: string): Layout {
  const d = dia(data);
  const v = vaga(d);
  if (v !== null) return LAYOUTS[v % LAYOUTS.length];
  const vizinhos = new Set<Layout>();
  for (const passo of [-1, 1]) {
    const x = new Date(d);
    for (let achados = 0; achados < 2;) {
      x.setUTCDate(x.getUTCDate() + passo);
      const vx = vaga(x);
      if (vx !== null) { vizinhos.add(LAYOUTS[vx % LAYOUTS.length]); achados++; }
    }
  }
  const opcoes = LAYOUTS.filter((l) => !vizinhos.has(l));
  return opcoes[Number(hash(`${data}|${pasta.split("/").pop()}`) % BigInt(opcoes.length))];
}

/**
 * Fixa o layout da arte de um post e pede a arte de novo. "outro" troca por um diferente do atual;
 * "automatico" volta para a escolha pela data.
 */
export async function mudarLayout(data: string, pedido: Layout | "outro" | "automatico", simbolo?: (typeof SIMBOLOS)[number]) {
  validarData(data);
  const [p] = await sql<{ pasta: string; formato: string; status: string; conteudo: Record<string, unknown> }[]>`
    select pasta, formato, status, conteudo from painel.posts where data = ${data}`;
  if (!p) throw new Error(`O post de ${data} ainda não tem texto. Gere o texto primeiro.`);
  if (p.status === "publicado") throw new Error(`O post de ${data} já foi publicado; a arte não muda mais.`);
  if (!Array.isArray(p.conteudo.slides)) throw new Error("Só posts e carrosséis têm layout de arte (vídeos e reels não).");
  const fixo = LAYOUTS.includes(p.conteudo.layout as Layout) ? (p.conteudo.layout as Layout) : null;
  const atual = fixo ?? layoutAutomatico(data, p.pasta);
  let novo: Layout | null;
  if (pedido === "automatico") novo = null;
  else if (pedido === "outro") {
    const opcoes = LAYOUTS.filter((l) => l !== atual);
    novo = opcoes[Number(hash(`${data}|${atual}|${Date.now()}`) % BigInt(opcoes.length))];
  } else novo = pedido;

  const j = structuredClone(p.conteudo);
  if (novo) j.layout = novo; else delete j.layout;
  if (simbolo) j.simbolo = simbolo;
  j.status = "rascunho";
  await sql`
    update painel.posts set conteudo = ${sql.json(j as never)}, status = 'rascunho', aprovado_em = null,
      pendente_local = true, atualizado_em = now()
    where data = ${data}`;
  await enfileirar("gerar_arte", data);
  const final = novo ?? layoutAutomatico(data, p.pasta);
  return `Layout de ${data}: ${atual} → ${final} (${DESCRICAO_LAYOUT[final]})${novo ? "" : ", escolhido pela data"}. `
    + `O post voltou para rascunho e a arte nova foi pedida. ${AVISO_FILA}`;
}
