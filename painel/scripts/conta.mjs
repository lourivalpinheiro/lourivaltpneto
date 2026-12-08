// Cria a conta do painel ou recupera o acesso. A conta fica no banco (Supabase), só com o HASH da senha.
//
//   npm run conta -- criar            pede e-mail e senha (a senha não aparece na tela)
//   npm run conta -- resetar-2fa      desativa o 2FA; no próximo login aparece um QR code novo
import { randomBytes, scrypt } from "node:crypto";
import readline from "node:readline";
import { promisify } from "node:util";
import { banco, carregarEnv } from "./_comum.mjs";

const PARAMS = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

async function hash(senha) {
  const sal = randomBytes(16);
  const h = await promisify(scrypt)(senha.normalize("NFKC"), sal, 64, PARAMS);
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, sal.toString("base64"), h.toString("base64")].join("$");
}

function perguntar(texto, oculto = false) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (oculto) rl._writeToOutput = (s) => rl.output.write(s.includes(texto) ? s : "");
  return new Promise((ok) => rl.question(texto, (r) => { rl.close(); if (oculto) process.stdout.write("\n"); ok(r); }));
}

carregarEnv();
const sql = banco();
const comando = process.argv[2];
try {
  if (comando === "criar") {
    const email = (process.env.CONTA_EMAIL || (await perguntar("E-mail: "))).trim().toLowerCase();
    const senha = process.env.CONTA_SENHA || (await perguntar("Senha: ", true));
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("E-mail inválido.");
    if (senha.length < 8) throw new Error("Senha muito curta.");
    await sql`
      insert into painel.conta (id, email, senha, versao_sessao) values (1, ${email}, ${await hash(senha)}, ${Date.now()})
      on conflict (id) do update set email = excluded.email, senha = excluded.senha, versao_sessao = excluded.versao_sessao,
        totp = null, totp_pendente = null, atualizado_em = now()`;
    console.log(`Conta criada para ${email}. No primeiro login o painel mostra o QR code do 2FA.`);
  } else if (comando === "resetar-2fa") {
    const r = await sql`update painel.conta set totp = null, totp_pendente = null, versao_sessao = versao_sessao + 1, atualizado_em = now() where id = 1`;
    console.log(r.count ? "2FA desativado. Entre de novo com e-mail e senha para configurar um novo app autenticador." : "Nenhuma conta encontrada.");
  } else {
    console.log("Uso: npm run conta -- criar | resetar-2fa");
  }
} finally {
  await sql.end();
}
