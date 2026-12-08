import { redirect } from "next/navigation";

// O histórico agora fica ao lado do chat (barra lateral no computador, gaveta no celular).
export default function PaginaConversas() {
  redirect("/agente?conversas=1");
}
