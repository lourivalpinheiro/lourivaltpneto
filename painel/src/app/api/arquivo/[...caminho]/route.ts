import { NextResponse } from "next/server";
import { linkAssinado } from "@/lib/server/r2";
import { sessaoAtual } from "@/lib/server/sessao";

// Só estas chaves do R2 podem ser abertas (nada de caminhos arbitrários).
const RE_MIDIA = /^midia\/(posts|reels)\/\d{4}-\d{2}-\d{2}_[a-z0-9-]+\/[a-z0-9_-]+\.(png|mp4|m4a)$/;

/** Confere a sessão e redireciona para um link assinado e temporário do arquivo no R2. */
export async function GET(_req: Request, { params }: { params: Promise<{ caminho: string[] }> }) {
  const s = await sessaoAtual();
  if (!s || s.etapa !== "ok") return NextResponse.json({ erro: "não autenticado" }, { status: 401 });

  const rel = (await params).caminho.join("/");
  let chave: string | null = null;
  if (rel === "perfil/foto") chave = s.conta.foto ?? null;
  else if (RE_MIDIA.test(rel)) chave = rel;
  if (!chave) return new NextResponse(null, { status: 404 });

  try {
    return NextResponse.redirect(await linkAssinado(chave), {
      status: 302,
      headers: { "Cache-Control": "private, max-age=1800", "Referrer-Policy": "no-referrer" },
    });
  } catch {
    return new NextResponse(null, { status: 503 });
  }
}
