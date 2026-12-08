import { historico, listarConversas } from "@/lib/server/agente";
import { exigirSessao } from "@/lib/server/sessao";
import { Chat } from "./chat";

// /agente             → conversa nova
// /agente?c=<id>      → continua uma conversa salva (o histórico vem do banco)
// /agente?conversas=1 → abre o histórico (no celular, a gaveta)
export default async function PaginaAgente({ searchParams }: PageProps<"/agente">) {
  await exigirSessao();
  const p = await searchParams;
  const id = typeof p.c === "string" && /^[a-zA-Z0-9-]{8,64}$/.test(p.c) ? p.c : null;
  const [msgs, conversas] = await Promise.all([id ? historico(id) : [], listarConversas()]);
  return <Chat key={id ?? "nova"} conversaSalva={id} inicial={msgs} conversas={conversas} abrirLista={p.conversas === "1"} />;
}
