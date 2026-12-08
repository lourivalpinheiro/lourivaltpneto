import { notFound } from "next/navigation";
import { detalhe } from "@/lib/server/conteudo";
import { RE_DATA } from "@/lib/server/caminhos";
import { exigirSessao } from "@/lib/server/sessao";
import { EditorPost } from "./editor-post";

export default async function PaginaPost({ params }: { params: Promise<{ data: string }> }) {
  await exigirSessao();
  const { data } = await params;
  if (!RE_DATA.test(data)) notFound();
  const post = await detalhe(data).catch(() => null);
  if (!post) notFound();
  return <EditorPost post={post} />;
}
