import "server-only";

// Vídeos e narrações dos reels animados rodam no GitHub Actions (.github/workflows/gerar-video.yml).
// O painel põe o pedido na fila (painel.tarefas, args.onde = "nuvem") e avisa o GitHub para começar já.
// Sem o token, o workflow confere a fila sozinho a cada 15 minutos; se a nuvem não pegar o pedido em
// 30 minutos, o computador do autor faz (painel/scripts/sincronizar.mjs).
//
//   VIDEO_ONDE            nuvem (padrão) ou pc
//   GITHUB_DISPARO_TOKEN  token de acesso fino do GitHub, só deste repositório, permissão "Actions: read and write"
//   GITHUB_REPO           dono/repositório (padrão: lourivalpinheiro/lourivaltpneto)

export const ondeGerarVideo = (): "nuvem" | "pc" => (process.env.VIDEO_ONDE?.trim().toLowerCase() === "pc" ? "pc" : "nuvem");

/** Avisa o GitHub para rodar o vídeo/narração agora. Devolve false se não houver token ou se o GitHub recusar. */
export const dispararNuvem = (tarefa: number) => dispararWorkflow("gerar-video.yml", { tarefa: String(tarefa) });

/** Os outros pedidos (texto, arte, calendário, rotina) também rodam no GitHub (.github/workflows/executor.yml),
 * a não ser que EXECUTOR=pc na Vercel devolva esse trabalho ao computador do autor. */
export const ondeExecutar = (): "nuvem" | "pc" => (process.env.EXECUTOR?.trim().toLowerCase() === "pc" ? "pc" : "nuvem");
export const dispararExecutor = () => dispararWorkflow("executor.yml", {});

async function dispararWorkflow(arquivo: string, inputs: Record<string, string>): Promise<boolean> {
  const token = process.env.GITHUB_DISPARO_TOKEN?.trim();
  if (!token) return false;
  const repo = process.env.GITHUB_REPO?.trim() || "lourivalpinheiro/lourivaltpneto";
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${arquivo}/dispatches`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
      body: JSON.stringify({ ref: "main", inputs }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (r.status !== 204) console.error(`GitHub recusou o disparo do workflow: ${r.status}`);
    return r.status === 204;
  } catch (e) {
    console.error("Falha ao disparar o workflow:", e);
    return false;
  }
}
