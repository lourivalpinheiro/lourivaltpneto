import { exigirSessao } from "@/lib/server/sessao";
import { ChatCliente } from "./chat-cliente";

export default async function PaginaAgente() {
  await exigirSessao();
  return <ChatCliente />;
}
