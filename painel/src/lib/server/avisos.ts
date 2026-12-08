import "server-only";
import "./env-raiz";
import { after } from "next/server";
import { enviarAvisos, temChavesPush } from "../../../scripts/avisos-envio.mjs";
import { sql } from "./db";

// Avisos de "ficou pronto": nascem no banco (gatilhos em db/esquema.sql) e vão para o celular por Web Push.
export type Aviso = {
  id: number; tipo: string; ok: boolean; titulo: string; corpo: string; url: string; criadoEm: string; lido: boolean;
};

export async function listarAvisos(limite = 30): Promise<{ avisos: Aviso[]; naoLidos: number }> {
  const [avisos, [{ n }]] = await Promise.all([
    sql<Aviso[]>`
      select id::int, tipo, ok, titulo, corpo, url, criado_em::text as "criadoEm", lido_em is not null as lido
      from painel.avisos order by id desc limit ${limite}`,
    sql<{ n: number }[]>`select count(*)::int as n from painel.avisos where lido_em is null`,
  ]);
  // quem abre o painel também entrega o que estiver parado (ex.: pedido concluído enquanto o PC desligava)
  if (temChavesPush()) after(() => enviarAvisos(sql, (m) => console.log(m)));
  return { avisos, naoLidos: n };
}

export async function marcarLidos(ids: number[] | "todos") {
  if (ids === "todos") await sql`update painel.avisos set lido_em = now() where lido_em is null`;
  else if (ids.length) await sql`update painel.avisos set lido_em = now() where lido_em is null and id = any(${ids}::bigint[])`;
}

export const chavePublicaPush = () => process.env.VAPID_PUBLIC_KEY ?? null;

export type Inscricao = { endpoint: string; keys: { p256dh: string; auth: string } };

export async function salvarInscricao(i: Inscricao, aparelho: string) {
  const url = new URL(i.endpoint); // só serviços de push conhecidos (o servidor faz POST para esse endereço)
  const permitido = /(^|\.)(googleapis\.com|mozilla\.com|mozaws\.net|push\.apple\.com|notify\.windows\.com)$/.test(url.hostname);
  if (url.protocol !== "https:" || !permitido) throw new Error("Serviço de push desconhecido.");
  if (!i.keys?.p256dh || !i.keys?.auth) throw new Error("Inscrição incompleta.");
  await sql`
    insert into painel.inscricoes_push (endpoint, chaves, aparelho) values (${i.endpoint}, ${sql.json(i.keys)}, ${aparelho.slice(0, 120)})
    on conflict (endpoint) do update set chaves = excluded.chaves, aparelho = excluded.aparelho, falhas = 0`;
}

export async function removerInscricao(endpoint: string) {
  await sql`delete from painel.inscricoes_push where endpoint = ${endpoint}`;
}

/** Aviso de teste para conferir se o celular recebe. */
export async function avisoDeTeste() {
  await sql`insert into painel.avisos (tipo, ok, titulo, corpo, url)
    values ('teste', true, 'Avisos ligados', 'É assim que vão chegar os avisos de vídeos, artes e publicações prontos.', '/')`;
  return enviarAvisos(sql, (m) => console.log(m));
}
