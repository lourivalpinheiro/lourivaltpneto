import "@/lib/server/env-raiz";
import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";

const COOKIE = "sessao_painel";

async function etapa(token?: string): Promise<string | null> {
  const s = process.env.SESSION_SECRET;
  if (!token || !s) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(s), { algorithms: ["HS256"] });
    return String(payload.etapa);
  } catch {
    return null;
  }
}

// Primeira barreira: sem sessão completa (senha + 2FA), só as telas de login.
// Cada página, Server Action e rota confere a sessão de novo (exigirSessao).
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const e = await etapa(request.cookies.get(COOKIE)?.value);

  if (pathname.startsWith("/login")) {
    if (e === "ok") return NextResponse.redirect(new URL("/", request.url));
    return NextResponse.next();
  }
  if (e === "ok") return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ erro: "não autenticado" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  // sw.js, manifesto e ícones ficam abertos: o celular os busca sem a sessão (para instalar o painel e receber avisos)
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|icone-).*)"],
};
