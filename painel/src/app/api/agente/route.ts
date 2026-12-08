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
  // Resposta em linhas JSON (NDJSON): {"etapa":{...}} enquanto as ferramentas rodam e, no fim, {"fim":{...}} ou {"erro":"..."}.
  // Se a tela parar (botão "parar" ou fechou a aba), o pedido é cancelado aqui também.
  const enc = new TextEncoder();
  const corpoResposta = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      const enviar = (obj: unknown) => { try { ctrl.enqueue(enc.encode(JSON.stringify(obj) + "\n")); } catch { /* tela já fechou */ } };
      try {
        enviar({ fim: await conversar(conversa, mensagem, { signal: req.signal, aoEtapa: (etapa) => enviar({ etapa }) }) });
      } catch (e) {
        if (!req.signal.aborted) {
          console.error(e);
          enviar({ erro: e instanceof Error ? e.message : "erro no agente" });
        }
      } finally {
        try { ctrl.close(); } catch { /* já fechado */ }
      }
    },
  });
  return new Response(corpoResposta, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}
