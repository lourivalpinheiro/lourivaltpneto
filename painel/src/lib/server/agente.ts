import "server-only";
import "./env-raiz";
import { AIMessage, SystemMessage, type BaseMessage } from "@langchain/core/messages";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { tool } from "@langchain/core/tools";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatGroq } from "@langchain/groq";
import { END, MemorySaver, MessagesAnnotation, START, StateGraph } from "@langchain/langgraph";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import { z } from "zod";
import * as conteudo from "./conteudo";

const PADRAO =
  "gemini:gemini-3.5-flash,gemini:gemini-3-flash-preview,gemini:gemini-flash-latest," +
  "gemini:gemini-flash-lite-latest,groq:openai/gpt-oss-120b,groq:openai/gpt-oss-20b";

const hoje = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Recife" });
const somarDias = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00`);
  x.setDate(x.getDate() + n);
  return x.toISOString().slice(0, 10);
};
const dataSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Data no formato AAAA-MM-DD");

// ------------------------------------------------------------- ferramentas
const ferramentas = [
  tool(
    async ({ de, ate }) => {
      const itens = await conteudo.listar(de ?? hoje(), ate ?? somarDias(de ?? hoje(), 14));
      return JSON.stringify(itens.map(({ data, dia, formato, serie, tema, base, ocasiao_ipb, status }) =>
        ({ data, dia, formato, serie, tema, base, ocasiao_ipb, status })));
    },
    {
      name: "listar_pauta",
      description: "Lista as entradas do calendário de postagens entre duas datas, com o status de cada uma (rascunho, aprovado, sem texto...). Sem datas: próximas duas semanas.",
      schema: z.object({ de: dataSchema.optional(), ate: dataSchema.optional() }),
    },
  ),
  tool(
    async ({ data }) => {
      const d = await conteudo.detalhe(data);
      return JSON.stringify({ ...d, imagens: d.imagens.length });
    },
    {
      name: "ver_post",
      description: "Mostra tudo de um post: entrada do calendário, slides, legenda, roteiro (reels), status e o que precisa ser conferido.",
      schema: z.object({ data: dataSchema }),
    },
  ),
  tool(
    async ({ data, instrucoes }) => {
      const d = await conteudo.gerarTexto(data, instrucoes ?? "");
      return JSON.stringify({ ok: true, status: d.status, slides: d.slides, legenda: d.legenda, imagens: d.imagens, verificar: d.verificar });
    },
    {
      name: "gerar_texto",
      description: "Gera (ou refaz) com IA o texto de um post, carrossel ou roteiro de reels a partir da entrada do calendário, e já gera as artes. Aceita instruções extras do autor. Não funciona em posts aprovados.",
      schema: z.object({ data: dataSchema, instrucoes: z.string().optional().describe("Orientações extras, ex.: 'tom mais evangelístico, falar com quem está longe da igreja'") }),
    },
  ),
  tool(
    async ({ data, slide, campos }) => {
      const imagens = await conteudo.editarSlide(data, slide, campos as Record<string, string>);
      return JSON.stringify({ ok: true, imagens, aviso: "Post voltou para rascunho." });
    },
    {
      name: "editar_slide",
      description: "Altera campos de um slide (1 = primeiro) e gera a arte de novo. Em títulos, *palavra* vira destaque verde-limão. Campo vazio remove o campo.",
      schema: z.object({
        data: dataSchema,
        slide: z.number().int().min(1),
        campos: z.object({
          tipo: z.enum(["capa", "texto", "citacao", "final"]).optional(),
          tema: z.enum(["escuro", "claro"]).optional(),
          etiqueta: z.string().optional(), titulo: z.string().optional(), subtitulo: z.string().optional(),
          corpo: z.string().optional(), texto: z.string().optional(), versiculo: z.string().optional(),
          referencia: z.string().optional(), chamada: z.string().optional(),
        }),
      }),
    },
  ),
  tool(
    async ({ data, legenda }) => {
      await conteudo.salvarLegenda(data, legenda);
      return "Legenda salva. O post voltou para rascunho.";
    },
    {
      name: "editar_legenda",
      description: "Substitui a legenda de um post pelo texto informado.",
      schema: z.object({ data: dataSchema, legenda: z.string().min(1) }),
    },
  ),
  tool(
    async ({ data }) => JSON.stringify({ ok: true, imagens: await conteudo.gerarArte(data) }),
    {
      name: "gerar_arte",
      description: "Gera de novo as imagens (PNG) de um post ou carrossel a partir do texto atual.",
      schema: z.object({ data: dataSchema }),
    },
  ),
  tool(
    async ({ data, ...campos }) => {
      const limpos = Object.fromEntries(Object.entries(campos).filter(([, v]) => v !== undefined));
      return JSON.stringify({ ok: true, entrada: await conteudo.alterarCalendario(data, limpos) });
    },
    {
      name: "alterar_calendario",
      description: "Cria ou altera a entrada do calendário numa data (formato, série, tema, base bíblica/confessional, notas). Para um post novo, informe ao menos formato e tema; depois use gerar_texto.",
      schema: z.object({
        data: dataSchema,
        formato: z.enum(["post", "carrossel", "reels", "story"]).optional(),
        serie: z.string().optional(), tema: z.string().optional(),
        base: z.string().optional().describe("Ex.: 'Rm 8.1; BCW 33'"),
        ocasiao_ipb: z.string().optional(), notas: z.string().optional(),
      }),
    },
  ),
];

const SISTEMA = () => `Você é o assistente de conteúdo de um jovem presbiteriano (IPB), o autor, que mantém um perfil no Instagram para proclamar o evangelho com base na Bíblia e na fé reformada (Confissão de Fé e Catecismos de Westminster).

Hoje é ${hoje()}. Dias de postagem: terça, quinta e domingo, mais as datas do Calendário Oficial da IPB.

Como trabalhar:
- Use as ferramentas para consultar e alterar o calendário, gerar textos, editar slides e legendas e gerar artes. Não invente o estado dos posts: consulte.
- Datas relativas ("quinta que vem", "amanhã") devem ser convertidas para AAAA-MM-DD a partir de hoje.
- Você NÃO aprova nem publica posts: a aprovação é sempre do autor, no painel. Todo conteúdo novo ou editado fica como rascunho.
- Todo conteúdo deve ser cristocêntrico e fiel às Escrituras (Almeida Revista e Atualizada) e aos padrões de Westminster. Nunca invente versículos, citações ou fatos históricos.
- Ao terminar, responda em português, de forma breve: o que foi feito e o que o autor precisa conferir (citações listadas em "verificar").
- Se uma ferramenta der erro, explique o problema em linguagem simples e sugira o próximo passo.`;

// ----------------------------------------------------------------- modelo
function construirModelo() {
  const cadeia = (process.env.LLM_MODELOS || PADRAO).split(",").map((s) => s.trim()).filter(Boolean);
  const modelos: BaseChatModel[] = [];
  for (const item of cadeia) {
    const [prov, ...resto] = item.split(":");
    const model = resto.join(":");
    if (prov === "gemini" && process.env.GEMINI_API_KEY) {
      modelos.push(new ChatGoogleGenerativeAI({ model, apiKey: process.env.GEMINI_API_KEY, temperature: 0.4, maxRetries: 0 }));
    } else if (prov === "groq" && process.env.GROQ_API_KEY) {
      modelos.push(new ChatGroq({ model, apiKey: process.env.GROQ_API_KEY, temperature: 0.4, maxRetries: 0 }));
    }
  }
  if (!modelos.length) throw new Error("Nenhum modelo configurado: confira GEMINI_API_KEY/GROQ_API_KEY e LLM_MODELOS no .env.");
  // Troca automática: se um modelo falhar (cota esgotada, sobrecarga, indisponível), tenta o próximo.
  const comFerramentas = modelos.map((m) => m.bindTools!(ferramentas));
  return comFerramentas[0].withFallbacks(comFerramentas.slice(1));
}

function construirGrafo() {
  const modelo = construirModelo();
  const agente = async (state: typeof MessagesAnnotation.State) => {
    const resposta = await modelo.invoke([new SystemMessage(SISTEMA()), ...state.messages]);
    return { messages: [resposta] };
  };
  const proximo = (state: typeof MessagesAnnotation.State) => {
    const ultima = state.messages.at(-1) as AIMessage;
    return ultima.tool_calls?.length ? "ferramentas" : END;
  };
  return new StateGraph(MessagesAnnotation)
    .addNode("agente", agente)
    .addNode("ferramentas", new ToolNode(ferramentas, { handleToolErrors: true }))
    .addEdge(START, "agente")
    .addConditionalEdges("agente", proximo, ["ferramentas", END])
    .addEdge("ferramentas", "agente")
    .compile({ checkpointer: memoria() });
}

function memoria() {
  const g = globalThis as unknown as { __memoriaAgente?: MemorySaver };
  return (g.__memoriaAgente ??= new MemorySaver());
}

let grafo: ReturnType<typeof construirGrafo> | null = null;

function textoDe(m: BaseMessage): string {
  const c = m.content;
  if (typeof c === "string") return c;
  return c.map((p) => ("text" in p && typeof p.text === "string" ? p.text : "")).join("");
}

export async function conversar(conversa: string, mensagem: string) {
  grafo ??= construirGrafo();
  const antes = (await grafo.getState({ configurable: { thread_id: conversa } })).values.messages?.length ?? 0;
  const r = await grafo.invoke(
    { messages: [{ role: "user", content: mensagem }] },
    { configurable: { thread_id: conversa }, recursionLimit: 30 },
  );
  const novas = r.messages.slice(antes);
  const imagens = new Set<string>();
  const usadas: string[] = [];
  for (const m of novas) {
    if (m.getType() === "tool") {
      usadas.push(String((m as unknown as { name?: string }).name ?? "ferramenta"));
      for (const url of textoDe(m).match(/\/api\/arquivo\/[^"\\\s]+\.png\?v=\d+/g) ?? []) imagens.add(url);
    }
  }
  const ultima = r.messages.at(-1)!;
  return {
    resposta: textoDe(ultima) || "(sem resposta)",
    ferramentas: usadas,
    imagens: [...imagens],
    modelo: String((ultima.response_metadata as Record<string, unknown>)?.model_name ?? ""),
  };
}
