import { AtivarAvisos } from "@/components/avisos";
import { Card } from "@/components/ui/card";
import { chavePublicaPush } from "@/lib/server/avisos";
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
      <Card className="gap-3 p-5">
        <h2 className="font-heading text-lg font-bold">Avisos no celular</h2>
        <AtivarAvisos chavePublica={chavePublicaPush()} />
      </Card>
      <p className="text-center text-xs text-muted-foreground">
        Verificação em duas etapas: {conta.totp?.ativo ? "ativa ✅" : "inativa"}
      </p>
    </div>
  );
}
