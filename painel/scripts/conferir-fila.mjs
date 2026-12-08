// Conferência rápida do executor na nuvem (.github/workflows/executor.yml): há trabalho para o GitHub fazer?
// Conta pedidos pendentes (menos vídeo e narração, que são do gerar-video.yml) e edições do painel que ainda
// não desceram para os arquivos do repositório. Não imprime textos dos posts (os logs do Actions são públicos).
import { appendFileSync } from "node:fs";
import { banco, carregarEnv } from "./_comum.mjs";

carregarEnv();
const sql = banco();
try {
  const [{ pedidos }] = await sql`select count(*)::int as pedidos from painel.tarefas
    where status = 'pendente' and tipo not in ('gerar_video', 'gerar_audio')`;
  const [{ edicoes }] = await sql`select count(*)::int as edicoes from painel.posts where pendente_local`;
  console.log(`${pedidos} pedido(s) na fila e ${edicoes} edição(ões) do painel para descer`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `trabalho=${pedidos + edicoes}\n`);
} finally {
  await sql.end({ timeout: 5 });
}
