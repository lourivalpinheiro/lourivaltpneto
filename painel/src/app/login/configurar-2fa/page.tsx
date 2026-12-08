import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { uriTotp } from "@/lib/server/conta";
import { sessaoAtual } from "@/lib/server/sessao";
import { FormCodigo } from "../formularios";
import { Moldura } from "../moldura";

export default async function PaginaConfigurar2fa() {
  const s = await sessaoAtual();
  if (!s || s.etapa !== "2fa") redirect("/login");
  if (s.conta.totp?.ativo) redirect("/login/2fa");
  const segredo = s.conta.totpPendente;
  if (!segredo) redirect("/login");

  const svg = await QRCode.toString(uriTotp(segredo, s.conta.email), { type: "svg", margin: 1, width: 200 });
  const grupos = segredo.match(/.{1,4}/g)!.join(" ");

  return (
    <Moldura
      titulo="Ative a verificação em duas etapas"
      descricao="Escaneie o QR code com o Google Authenticator, Microsoft Authenticator ou outro app autenticador e digite o código gerado."
    >
      <div className="grid gap-5">
        <div className="mx-auto rounded-lg border bg-white p-2" dangerouslySetInnerHTML={{ __html: svg }} />
        <details className="text-center text-sm text-muted-foreground">
          <summary className="cursor-pointer">Não consigo escanear</summary>
          <p className="mt-2">Digite esta chave no app:</p>
          <code className="mt-1 block font-mono text-xs break-all text-foreground select-all">{grupos}</code>
        </details>
        <FormCodigo rotulo="Ativar e entrar" />
      </div>
    </Moldura>
  );
}
