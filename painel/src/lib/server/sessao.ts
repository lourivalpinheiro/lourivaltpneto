import "server-only";
import "./env-raiz";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { jwtVerify, SignJWT } from "jose";
import { lerConta } from "./conta";

export const COOKIE = "sessao_painel";
const DURACAO = { "2fa": 5 * 60, ok: 12 * 60 * 60 } as const; // segundos
export type Etapa = keyof typeof DURACAO;

function chave(): Uint8Array {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET ausente ou curta no .env da raiz.");
  return new TextEncoder().encode(s);
}

export async function lerToken(token?: string): Promise<{ etapa: Etapa; v: number } | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, chave(), { algorithms: ["HS256"] });
    if (payload.etapa !== "2fa" && payload.etapa !== "ok") return null;
    return { etapa: payload.etapa, v: Number(payload.v ?? 0) };
  } catch {
    return null;
  }
}

export async function iniciarSessao(etapa: Etapa, versao: number): Promise<void> {
  const token = await new SignJWT({ etapa, v: versao })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${DURACAO[etapa]}s`)
    .sign(chave());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: DURACAO[etapa],
  });
}

export async function encerrarSessao(): Promise<void> {
  (await cookies()).delete(COOKIE);
}

export async function sessaoAtual() {
  const dados = await lerToken((await cookies()).get(COOKIE)?.value);
  if (!dados) return null;
  const conta = await lerConta();
  if (!conta || dados.v !== conta.versaoSessao) return null;
  return { ...dados, conta };
}

/** Use em toda página, Server Action e rota protegida. */
export async function exigirSessao() {
  const s = await sessaoAtual();
  if (!s || s.etapa !== "ok") redirect("/login");
  return s;
}
