import { promises as fs } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { DADOS, RAIZ } from "@/lib/server/caminhos";
import { sessaoAtual } from "@/lib/server/sessao";

// Só estes arquivos podem ser servidos (nada de caminhos arbitrários).
const RE_ARTE = /^(posts|reels)\/\d{4}-\d{2}-\d{2}_[a-z0-9-]+\/[a-z0-9_-]+\.png$/;
const TIPOS: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };

export async function GET(_req: Request, { params }: { params: Promise<{ caminho: string[] }> }) {
  const s = await sessaoAtual();
  if (!s || s.etapa !== "ok") return NextResponse.json({ erro: "não autenticado" }, { status: 401 });

  const rel = (await params).caminho.join("/");
  let arquivo: string;
  if (rel === "perfil/foto") {
    if (!s.conta.foto) return new NextResponse(null, { status: 404 });
    arquivo = path.join(DADOS, path.basename(s.conta.foto));
  } else if (RE_ARTE.test(rel)) {
    arquivo = path.join(RAIZ, rel);
  } else {
    return new NextResponse(null, { status: 404 });
  }
  try {
    const dados = await fs.readFile(arquivo);
    return new NextResponse(dados, {
      headers: {
        "Content-Type": TIPOS[path.extname(arquivo).toLowerCase()] ?? "application/octet-stream",
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
