// Utilidades compartilhadas pelos scripts locais (banco, sincronizador, variáveis da Vercel).
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { AwsClient } from "aws4fetch";

export const PAINEL = path.resolve(import.meta.dirname, "..");
export const RAIZ = path.resolve(PAINEL, "..");

/** Lê o .env da raiz do projeto sem sobrescrever o que já estiver no ambiente. */
export function carregarEnv() {
  const arq = path.join(RAIZ, ".env");
  if (!existsSync(arq)) return;
  for (const linha of readFileSync(arq, "utf-8").split(/\r?\n/)) {
    const m = linha.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

export function banco() {
  if (!process.env.DATABASE_URL) throw new Error("Falta DATABASE_URL no .env");
  return postgres(process.env.DATABASE_URL, { prepare: false, ssl: "require", max: 2, connect_timeout: 20, onnotice: () => {} });
}

export function r2() {
  const { R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
  if (!R2_ENDPOINT || !R2_BUCKET || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) return null;
  const cli = new AwsClient({ accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY, service: "s3", region: "auto" });
  const url = (chave) => `${R2_ENDPOINT.replace(/\/$/, "")}/${R2_BUCKET}/${chave.split("/").map(encodeURIComponent).join("/")}`;
  return {
    async enviar(chave, corpo, tipo) {
      const r = await cli.fetch(url(chave), { method: "PUT", body: corpo, headers: { "Content-Type": tipo, "Content-Length": String(corpo.length) } });
      if (!r.ok) throw new Error(`R2 PUT ${chave}: ${r.status} ${(await r.text()).slice(0, 200)}`);
    },
    /** Link de leitura assinado e temporário (o Instagram baixa as mídias por ele). */
    async assinar(chave, validadeSeg = 3 * 3600) {
      const u = new URL(url(chave));
      u.searchParams.set("X-Amz-Expires", String(validadeSeg));
      return (await cli.sign(u.toString(), { method: "GET", aws: { signQuery: true } })).url;
    },
    /** Baixa um objeto; null se não existir. */
    async baixar(chave) {
      const r = await cli.fetch(url(chave), { method: "GET" });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`R2 GET ${chave}: ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    },
    async apagar(chave) {
      const r = await cli.fetch(url(chave), { method: "DELETE" });
      if (!r.ok && r.status !== 404) throw new Error(`R2 DELETE ${chave}: ${r.status}`);
    },
  };
}

export const TIPOS = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".mp4": "video/mp4", ".m4a": "audio/mp4" };
