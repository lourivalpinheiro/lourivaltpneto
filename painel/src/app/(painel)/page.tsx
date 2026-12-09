import { listar } from "@/lib/server/conteudo";
import { exigirSessao } from "@/lib/server/sessao";
import { estadoPublicacao } from "@/lib/server/remarcar";
import { AvisoPausa } from "./aviso-pausa";
import { ListaPauta } from "./lista-pauta";

function dataIso(deslocamentoDias: number) {
  const d = new Date();
  d.setDate(d.getDate() + deslocamentoDias);
  return d.toLocaleDateString("sv-SE", { timeZone: "America/Recife" });
}

export default async function PaginaPauta() {
  await exigirSessao();
  const hoje = dataIso(0);
  // o calendário inteiro daqui para frente (as imagens dos cartões só carregam quando aparecem na tela)
  const [itens, publicacao] = await Promise.all([listar(dataIso(-14), "9999-12-31"), estadoPublicacao()]);
  return (
    <div className="grid gap-4">
      <AvisoPausa estado={publicacao} />
      <ListaPauta itens={itens} hoje={hoje} />
    </div>
  );
}
