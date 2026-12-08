import { exigirSessao } from "@/lib/server/sessao";
import { FormFoto, FormSenha } from "./formularios";

export default async function PaginaPerfil() {
  const { conta } = await exigirSessao();
  return (
    <div className="mx-auto grid max-w-2xl gap-6">
      <div>
        <h1 className="font-heading text-3xl font-bold">Perfil</h1>
        <p className="text-sm text-muted-foreground">{conta.email}</p>
      </div>
      <FormFoto foto={conta.foto ? `/api/arquivo/perfil/foto?v=${encodeURIComponent(conta.foto)}` : null} inicial={conta.email[0]?.toUpperCase() ?? "?"} />
      <FormSenha />
      <p className="text-center text-xs text-muted-foreground">
        Verificação em duas etapas: {conta.totp?.ativo ? "ativa ✅" : "inativa"}
      </p>
    </div>
  );
}
