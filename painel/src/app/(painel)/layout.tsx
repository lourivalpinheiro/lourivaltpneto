import { exigirSessao } from "@/lib/server/sessao";
import { Cabecalho } from "@/components/cabecalho";

export default async function LayoutPainel({ children }: LayoutProps<"/">) {
  const { conta } = await exigirSessao();
  const foto = conta.foto ? `/api/arquivo/perfil/foto?v=${encodeURIComponent(conta.foto)}` : null;
  return (
    <>
      <Cabecalho email={conta.email} foto={foto} />
      <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 pt-5 pb-28 md:px-6 md:py-6">{children}</main>
    </>
  );
}
