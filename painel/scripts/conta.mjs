// Cria a conta do painel ou recupera o acesso. Roda só na sua máquina.
//
//   npm run conta -- criar            pede e-mail e senha (a senha não aparece na tela)
//   npm run conta -- resetar-2fa      desativa o 2FA; no próximo login aparece um QR code novo
//
// Grava painel/dados/conta.json (fora do git) apenas com o HASH da senha (scrypt).
import { randomBytes, scrypt } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { promisify } from "node:util";

const ARQ = path.join(process.env.PAINEL_DADOS || path.resolve(import.meta.dirname, "..", "dados"), "conta.json");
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

const comando = process.argv[2];

if (comando === "criar") {
  const email = (process.env.CONTA_EMAIL || (await perguntar("E-mail: "))).trim().toLowerCase();
  const senha = process.env.CONTA_SENHA || (await perguntar("Senha: ", true));
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("E-mail inválido.");
  if (senha.length < 8) throw new Error("Senha muito curta.");
  let foto = null;
  try { foto = JSON.parse(await fs.readFile(ARQ, "utf-8")).foto ?? null; } catch {}
  await fs.mkdir(path.dirname(ARQ), { recursive: true });
  const conta = { email, senha: await hash(senha), versaoSessao: Date.now(), totp: null, totpPendente: null, foto };
  await fs.writeFile(ARQ, JSON.stringify(conta, null, 2), { mode: 0o600 });
  console.log(`Conta criada para ${email}. No primeiro login o painel mostra o QR code do 2FA.`);
} else if (comando === "resetar-2fa") {
  const conta = JSON.parse(await fs.readFile(ARQ, "utf-8"));
  conta.totp = null;
  conta.totpPendente = null;
  conta.versaoSessao += 1;
  await fs.writeFile(ARQ, JSON.stringify(conta, null, 2), { mode: 0o600 });
  console.log("2FA desativado. Entre de novo com e-mail e senha para configurar um novo app autenticador.");
} else {
  console.log("Uso: npm run conta -- criar | resetar-2fa");
}
