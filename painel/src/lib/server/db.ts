import "server-only";
import "./env-raiz";
import postgres from "postgres";

// Supabase pelo pooler em modo transação (porta 6543): sem prepared statements.
const g = globalThis as unknown as { __sql?: postgres.Sql };

export const sql: postgres.Sql =
  g.__sql ??
  (g.__sql = postgres(process.env.DATABASE_URL ?? "postgres://faltando-DATABASE_URL", {
    prepare: false,
    ssl: "require",
    max: 3,
    idle_timeout: 20,
    connect_timeout: 15,
    onnotice: () => {},
  }));
