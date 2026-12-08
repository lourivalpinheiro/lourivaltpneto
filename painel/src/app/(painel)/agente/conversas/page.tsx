import { listarConversas } from "@/lib/server/agente";
import { exigirSessao } from "@/lib/server/sessao";
import { ListaConversas } from "./lista-conversas";

export default async function PaginaConversas() {
  await exigirSessao();
  return <ListaConversas conversas={await listarConversas()} />;
}
