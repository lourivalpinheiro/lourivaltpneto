import "server-only";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import * as OTPAuth from "otpauth";
import { sql } from "./db";

const scryptAsync = promisify(scrypt) as (
  senha: string,
  sal: Buffer,
  tamanho: number,
  opcoes: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

const PARAMS = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const EMISSOR = "Painel lourivaltpneto";

export type Conta = {
  email: string;
  senha: string; // scrypt$N$r$p$sal$hash
  versaoSessao: number; // muda ao trocar a senha: derruba sessões antigas
  totp: { segredo: string; ativo: boolean; ultimoPasso: number } | null;
  totpPendente?: string | null;
  foto?: string | null; // chave do arquivo no R2
};

type Linha = { email: string; senha: string; versao_sessao: string; totp: Conta["totp"]; totp_pendente: string | null; foto: string | null };

export async function lerConta(): Promise<Conta | null> {
  const [l] = await sql<Linha[]>`select email, senha, versao_sessao, totp, totp_pendente, foto from painel.conta where id = 1`;
  if (!l) return null;
  return { email: l.email, senha: l.senha, versaoSessao: Number(l.versao_sessao), totp: l.totp, totpPendente: l.totp_pendente, foto: l.foto };
}

export async function salvarConta(c: Conta): Promise<void> {
  await sql`
    update painel.conta set email = ${c.email}, senha = ${c.senha}, versao_sessao = ${c.versaoSessao},
      totp = ${c.totp ? sql.json(c.totp) : null}, totp_pendente = ${c.totpPendente ?? null}, foto = ${c.foto ?? null},
      atualizado_em = now()
    where id = 1`;
}

export async function gerarHash(senha: string): Promise<string> {
  const sal = randomBytes(16);
  const hash = await scryptAsync(senha.normalize("NFKC"), sal, 64, PARAMS);
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, sal.toString("base64"), hash.toString("base64")].join("$");
}

export async function conferirSenha(senha: string, guardado: string): Promise<boolean> {
  const [alg, N, r, p, sal, hash] = guardado.split("$");
  if (alg !== "scrypt") return false;
  const esperado = Buffer.from(hash, "base64");
  const calculado = await scryptAsync(senha.normalize("NFKC"), Buffer.from(sal, "base64"), esperado.length, {
    N: Number(N), r: Number(r), p: Number(p), maxmem: PARAMS.maxmem,
  });
  return calculado.length === esperado.length && timingSafeEqual(calculado, esperado);
}

/** Regras mínimas para uma senha nova. Devolve a mensagem de erro ou null. */
export function problemaNaSenha(senha: string): string | null {
  if (senha.length < 10) return "A senha precisa ter pelo menos 10 caracteres.";
  const tipos = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(senha)).length;
  if (tipos < 3) return "Use pelo menos três tipos: minúsculas, maiúsculas, números e símbolos.";
  return null;
}

function totpDe(segredo: string, email: string) {
  return new OTPAuth.TOTP({
    issuer: EMISSOR, label: email, algorithm: "SHA1", digits: 6, period: 30,
    secret: OTPAuth.Secret.fromBase32(segredo),
  });
}

export function novoSegredoTotp(): string {
  return new OTPAuth.Secret({ size: 20 }).base32;
}

export function uriTotp(segredo: string, email: string): string {
  return totpDe(segredo, email).toString();
}

/** Confere o código e devolve o passo de tempo usado (para impedir reutilização), ou null. */
export function conferirCodigo(segredo: string, email: string, codigo: string, ultimoPasso = 0): number | null {
  if (!/^\d{6}$/.test(codigo)) return null;
  const delta = totpDe(segredo, email).validate({ token: codigo, window: 1 });
  if (delta === null) return null;
  const passo = Math.floor(Date.now() / 1000 / 30) + delta;
  return passo > ultimoPasso ? passo : null;
}
