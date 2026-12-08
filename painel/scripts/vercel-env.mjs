// Copia as variáveis do .env da raiz para o projeto na Vercel (ambiente de produção).
// Rode você mesmo, uma vez (e de novo se trocar alguma chave):   npm run vercel-env
// Os valores vão direto do seu .env para a Vercel, sem aparecer na tela.
import { spawnSync } from "node:child_process";
import { carregarEnv } from "./_comum.mjs";

carregarEnv();
const NOMES = ["DATABASE_URL", "SESSION_SECRET", "GEMINI_API_KEY", "GROQ_API_KEY", "LLM_MODELOS",
  "R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "GITHUB_DISPARO_TOKEN"];
const vercel = (args, entrada) => spawnSync("vercel", args, { input: entrada, encoding: "utf-8", shell: process.platform === "win32" });
NOMES.push("VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_CONTATO"); // avisos no celular (npm run avisos -- chaves)

let faltam = [];
for (const nome of NOMES) {
  const valor = process.env[nome];
  if (!valor) { faltam.push(nome); continue; }
  vercel(["env", "rm", nome, "production", "--yes"]);
  const r = vercel(["env", "add", nome, "production"], valor);
  console.log(`${r.status === 0 ? "ok   " : "ERRO "} ${nome}${r.status === 0 ? "" : `: ${(r.stderr || r.stdout).trim().split("\n").at(-1)}`}`);
}
if (faltam.length) console.log(`\nSem valor no .env (não enviadas): ${faltam.join(", ")}`);
console.log("\nPublicando de novo para as variáveis valerem…");
const d = vercel(["deploy", "--prod", "--yes"]);
console.log(d.status === 0 ? "Pronto: https://lourivaltpneto-painel.vercel.app" : `Falhou ao publicar: ${(d.stderr || "").slice(-400)}`);
