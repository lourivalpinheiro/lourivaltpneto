import { NextResponse } from "next/server";
import { avisoDeTeste, chavePublicaPush, listarAvisos, marcarLidos, removerInscricao, salvarInscricao, type Inscricao } from "@/lib/server/avisos";
import { sessaoAtual } from "@/lib/server/sessao";

// Sino do painel e inscrição do celular nos avisos (Web Push).
async function autorizado(req: Request) {
  const s = await sessaoAtual();
  if (!s || s.etapa !== "ok") return NextResponse.json({ erro: "não autenticado" }, { status: 401 });
  const origem = req.headers.get("origin");
  if (req.method !== "GET" && origem && new URL(origem).host !== req.headers.get("host"))
    return NextResponse.json({ erro: "origem não permitida" }, { status: 403 });
  return null;
}

export async function GET(req: Request) {
  const negado = await autorizado(req);
  if (negado) return negado;
  return NextResponse.json({ ...(await listarAvisos()), chavePublica: chavePublicaPush() }, { headers: { "Cache-Control": "no-store" } });
}

type Pedido =
  | { acao: "lidos"; ids: number[] | "todos" }
  | { acao: "inscrever"; inscricao: Inscricao; aparelho?: string }
  | { acao: "cancelar"; endpoint: string }
  | { acao: "teste" };

export async function POST(req: Request) {
  const negado = await autorizado(req);
  if (negado) return negado;
  const p = (await req.json().catch(() => null)) as Pedido | null;
  try {
    switch (p?.acao) {
      case "lidos":
        await marcarLidos(p.ids === "todos" ? "todos" : (Array.isArray(p.ids) ? p.ids.map(Number).filter(Number.isInteger).slice(0, 200) : []));
        return NextResponse.json({ ok: true });
      case "inscrever":
        await salvarInscricao(p.inscricao, String(p.aparelho ?? ""));
        return NextResponse.json({ ok: true });
      case "cancelar":
        await removerInscricao(String(p.endpoint ?? ""));
        return NextResponse.json({ ok: true });
      case "teste":
        if (!chavePublicaPush()) return NextResponse.json({ erro: "As chaves dos avisos ainda não foram configuradas." }, { status: 400 });
        return NextResponse.json({ ok: true, enviados: await avisoDeTeste() });
      default:
        return NextResponse.json({ erro: "pedido inválido" }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ erro: e instanceof Error ? e.message : "erro" }, { status: 400 });
  }
}
