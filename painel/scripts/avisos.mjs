// Avisos no celular (Web Push).
//   npm run avisos -- chaves    cria as chaves VAPID e grava no .env da raiz (não mostra a chave privada)
//   npm run avisos -- enviar    entrega agora os avisos pendentes
//   npm run avisos -- teste     cria um aviso de teste e entrega (confira se chegou no celular)
// Depois de criar as chaves, rode `npm run vercel-env` para a Vercel recebê-las.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { RAIZ, banco, carregarEnv } from "./_comum.mjs";
import { enviarAvisos, gerarChaves, temChavesPush } from "./avisos-envio.mjs";

carregarEnv();
const comando = process.argv[2];

if (comando === "chaves") {
  const arq = path.join(RAIZ, ".env");
  const atual = existsSync(arq) ? readFileSync(arq, "utf-8") : "";
  if (/^\s*VAPID_PRIVATE_KEY\s*=/m.test(atual)) {
    console.log("O .env já tem VAPID_PRIVATE_KEY. Nada mudou (trocar as chaves desliga os celulares já inscritos).");
  } else {
    const { publicKey, privateKey } = gerarChaves();
    appendFileSync(arq, `${atual && !atual.endsWith("\n") ? "\n" : ""}# avisos no celular (Web Push)\nVAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}\n`);
    console.log("Chaves VAPID gravadas no .env da raiz. Agora rode: npm run vercel-env");
  }
} else if (comando === "enviar" || comando === "teste") {
  if (!temChavesPush()) { console.log("Faltam as chaves: rode npm run avisos -- chaves"); process.exit(1); }
  const sql = banco();
  try {
    if (comando === "teste") {
      await sql`insert into painel.avisos (tipo, ok, titulo, corpo, url) values ('teste', true, 'Teste de aviso', 'Se você está lendo isto no celular, os avisos funcionam.', '/')`;
    }
    const [{ n }] = await sql`select count(*)::int as n from painel.inscricoes_push`;
    const enviados = await enviarAvisos(sql, console.log);
    console.log(`${enviados} aviso(s) processado(s) para ${n} aparelho(s) inscrito(s).`);
  } finally {
    await sql.end();
  }
} else {
  console.log("Uso: npm run avisos -- chaves | enviar | teste");
}
