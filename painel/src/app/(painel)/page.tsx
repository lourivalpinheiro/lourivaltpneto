import { listar } from "@/lib/server/conteudo";
import { exigirSessao } from "@/lib/server/sessao";
import { ListaPauta } from "./lista-pauta";

function dataIso(deslocamentoDias: number) {
  const d = new Date();
  d.setDate(d.getDate() + deslocamentoDias);
  return d.toLocaleDateString("sv-SE", { timeZone: "America/Recife" });
}

export default async function PaginaPauta() {
  await exigirSessao();
  const hoje = dataIso(0);
  const itens = await listar(dataIso(-14), dataIso(60));
  return <ListaPauta itens={itens} hoje={hoje} />;
}
