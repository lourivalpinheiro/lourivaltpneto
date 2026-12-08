import { redirect } from "next/navigation";
import { sessaoAtual } from "@/lib/server/sessao";
import { FormCodigo } from "../formularios";
import { Moldura } from "../moldura";

export default async function Pagina2fa() {
  const s = await sessaoAtual();
  if (!s || s.etapa !== "2fa") redirect("/login");
  if (!s.conta.totp?.ativo) redirect("/login/configurar-2fa");
  return (
    <Moldura titulo="Verificação em duas etapas" descricao="Digite o código de 6 dígitos do seu aplicativo autenticador.">
      <FormCodigo rotulo="Verificar" />
    </Moldura>
  );
}
