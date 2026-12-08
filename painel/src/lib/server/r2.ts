import "server-only";
import { atualizarEnv } from "./env-raiz";
import { AwsClient } from "aws4fetch";

// Cloudflare R2 (API compatível com S3). Os arquivos ficam privados;
// o painel entrega links assinados que valem por pouco tempo, só para quem está logado.
function config() {
  atualizarEnv(); // chaves do R2 colocadas no .env com o painel ligado passam a valer sem reiniciar
  const { R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
  if (!R2_ENDPOINT || !R2_BUCKET || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY)
    throw new Error("Armazenamento R2 não configurado (R2_ACCESS_KEY_ID e R2_SECRET_ACCESS_KEY).");
  const cliente = new AwsClient({ accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY, service: "s3", region: "auto" });
  return { cliente, base: `${R2_ENDPOINT.replace(/\/$/, "")}/${R2_BUCKET}` };
}

const caminho = (chave: string) => chave.split("/").map(encodeURIComponent).join("/");

/** Link de leitura assinado. A data é arredondada para a hora: o link fica igual por um tempo e o navegador aproveita o cache. */
export async function linkAssinado(chave: string, validadeSeg = 2 * 3600): Promise<string> {
  const { cliente, base } = config();
  const agora = new Date();
  agora.setUTCMinutes(0, 0, 0);
  const datetime = agora.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const url = new URL(`${base}/${caminho(chave)}`);
  url.searchParams.set("X-Amz-Expires", String(validadeSeg));
  const assinado = await cliente.sign(url.toString(), { method: "GET", aws: { signQuery: true, datetime } });
  return assinado.url;
}

export async function enviarArquivo(chave: string, corpo: Uint8Array, tipo: string): Promise<void> {
  const { cliente, base } = config();
  const r = await cliente.fetch(`${base}/${caminho(chave)}`, { method: "PUT", body: new Uint8Array(corpo), headers: { "Content-Type": tipo } });
  if (!r.ok) throw new Error(`Falha ao enviar o arquivo (${r.status}).`);
}

export async function apagarArquivo(chave: string): Promise<void> {
  const { cliente, base } = config();
  const r = await cliente.fetch(`${base}/${caminho(chave)}`, { method: "DELETE" });
  if (!r.ok && r.status !== 404) throw new Error(`Falha ao apagar o arquivo (${r.status}).`);
}
