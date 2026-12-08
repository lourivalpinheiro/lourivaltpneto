// Prepara o banco do painel no Supabase.
//   npm run banco -- esquema         cria as tabelas (painel.*) e as da memória do assistente
//   npm run banco -- migrar-conta    copia painel/dados/conta.json (hash da senha, 2FA, foto) para o banco
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { PAINEL, banco, carregarEnv } from "./_comum.mjs";

carregarEnv();
const sql = banco();
const comando = process.argv[2];
try {
  if (comando === "esquema") {
    await sql.unsafe(readFileSync(path.join(PAINEL, "db", "esquema.sql"), "utf-8"));
    const memoria = PostgresSaver.fromConnString(process.env.DATABASE_URL, { schema: "painel_agente" });
    await memoria.setup();
    await sql.unsafe("alter schema painel_agente owner to postgres; revoke all on schema painel_agente from anon, authenticated;");
    for (const { tablename } of await sql`select tablename from pg_tables where schemaname = 'painel_agente'`)
      await sql.unsafe(`alter table painel_agente.${tablename} enable row level security`);
    await memoria.end?.();
    const t = await sql`select table_schema, table_name from information_schema.tables where table_schema in ('painel', 'painel_agente') order by 1, 2`;
    console.log("Tabelas:", t.map((x) => `${x.table_schema}.${x.table_name}`).join(", "));
  } else if (comando === "migrar-conta") {
    const arq = path.join(process.env.PAINEL_DADOS || path.join(PAINEL, "dados"), "conta.json");
    if (!existsSync(arq)) throw new Error(`Não achei ${arq}. Crie a conta com: npm run conta -- criar`);
    const c = JSON.parse(readFileSync(arq, "utf-8"));
    await sql`
      insert into painel.conta (id, email, senha, versao_sessao, totp, totp_pendente, foto)
      values (1, ${c.email}, ${c.senha}, ${c.versaoSessao}, ${c.totp ? sql.json(c.totp) : null}, ${c.totpPendente ?? null}, null)
      on conflict (id) do update set email = excluded.email, senha = excluded.senha, versao_sessao = excluded.versao_sessao,
        totp = excluded.totp, totp_pendente = excluded.totp_pendente, atualizado_em = now()`;
    console.log(`Conta de ${c.email} copiada para o banco (só o hash da senha).`);
  } else {
    console.log("Uso: npm run banco -- esquema | migrar-conta");
  }
} finally {
  await sql.end();
}
