import "server-only";
import { sql } from "./db";

// Painel de um único usuário: um limite global de tentativas erradas basta.
// Fica no banco porque na Vercel cada requisição pode cair numa instância diferente.
const JANELA_MIN = 15;
const MAXIMO = 5;

/** Minutos restantes de bloqueio, ou 0 se pode tentar. */
export async function bloqueio(): Promise<number> {
  await sql`delete from painel.falhas_login where em < now() - make_interval(mins => ${JANELA_MIN})`;
  const [r] = await sql<{ n: number; primeira: Date | null }[]>`
    select count(*)::int as n, min(em) as primeira from painel.falhas_login`;
  if (r.n < MAXIMO || !r.primeira) return 0;
  return Math.max(1, Math.ceil((r.primeira.getTime() + JANELA_MIN * 60000 - Date.now()) / 60000));
}

export async function registrarFalha() {
  await sql`insert into painel.falhas_login default values`;
}

export async function zerarFalhas() {
  await sql`delete from painel.falhas_login`;
}
