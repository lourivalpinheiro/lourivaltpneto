import { NextResponse } from "next/server";
import { conversar } from "@/lib/server/agente";
import { sessaoAtual } from "@/lib/server/sessao";

export const maxDuration = 300; // limite da Vercel; pedidos longos (texto, arte, vídeo) vão para a fila do PC

export async function POST(req: Request) {
  const s = await sessaoAtual();
  if (!s || s.etapa !== "ok") return NextResponse.json({ erro: "não autenticado" }, { status: 401 });

  // proteção extra contra CSRF: só aceita chamadas da própria origem
  const origem = req.headers.get("origin");
  if (origem && new URL(origem).host !== req.headers.get("host")) {
    return NextResponse.json({ erro: "origem não permitida" }, { status: 403 });
  }

  const corpo = (await req.json().catch(() => null)) as { conversa?: string; mensagem?: string } | null;
  const conversa = String(corpo?.conversa ?? "").slice(0, 64);
  const mensagem = String(corpo?.mensagem ?? "").trim().slice(0, 4000);
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(conversa) || !mensagem) {
    return NextResponse.json({ erro: "pedido inválido" }, { status: 400 });
  }
  try {
    return NextResponse.json(await conversar(conversa, mensagem));
  } catch (e) {
    console.error(e);
    return NextResponse.json({ erro: e instanceof Error ? e.message : "erro no agente" }, { status: 500 });
  }
}
