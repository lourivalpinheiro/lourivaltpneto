import { historico } from "@/lib/server/agente";
import { exigirSessao } from "@/lib/server/sessao";
import { Chat } from "./chat";

// /agente           → conversa nova
// /agente?c=<id>    → continua uma conversa salva (o histórico vem do banco)
export default async function PaginaAgente({ searchParams }: PageProps<"/agente">) {
  await exigirSessao();
  const c = (await searchParams).c;
  const id = typeof c === "string" && /^[a-zA-Z0-9-]{8,64}$/.test(c) ? c : null;
  const msgs = id ? await historico(id) : [];
  return <Chat key={id ?? "nova"} conversaSalva={id} inicial={msgs} />;
}
