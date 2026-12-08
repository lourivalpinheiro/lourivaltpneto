"use server";

import { redirect } from "next/navigation";
import {
  conferirCodigo, conferirSenha, lerConta, novoSegredoTotp, salvarConta,
} from "@/lib/server/conta";
import { bloqueio, registrarFalha, zerarFalhas } from "@/lib/server/limite";
import { encerrarSessao, iniciarSessao, sessaoAtual } from "@/lib/server/sessao";

export type Estado = { erro?: string; email?: string } | undefined;

const MSG_BLOQUEIO = (m: number) => `Muitas tentativas. Tente de novo em ${m} minuto(s).`;

export async function entrar(_: Estado, form: FormData): Promise<Estado> {
  const espera = await bloqueio();
  if (espera) return { erro: MSG_BLOQUEIO(espera) };

  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const senha = String(form.get("senha") ?? "");
  const conta = await lerConta();
  if (!conta) return { erro: "Conta ainda não configurada. Rode o script de criação da conta." };

  const ok = email === conta.email.toLowerCase() && (await conferirSenha(senha, conta.senha));
  if (!ok) {
    await registrarFalha();
    return { erro: "E-mail ou senha incorretos.", email };
  }
  if (!conta.totp?.ativo) {
    conta.totpPendente = novoSegredoTotp();
    await salvarConta(conta);
  }
  await iniciarSessao("2fa", conta.versaoSessao);
  redirect(conta.totp?.ativo ? "/login/2fa" : "/login/configurar-2fa");
}

export async function confirmarCodigo(_: Estado, form: FormData): Promise<Estado> {
  const espera = await bloqueio();
  if (espera) return { erro: MSG_BLOQUEIO(espera) };

  const s = await sessaoAtual();
  if (!s || s.etapa !== "2fa") redirect("/login");
  const conta = s.conta;
  const codigo = String(form.get("codigo") ?? "").replace(/\D/g, "");

  // primeiro acesso: ativa o 2FA com o segredo pendente
  const ativando = !conta.totp?.ativo;
  const segredo = ativando ? conta.totpPendente : conta.totp!.segredo;
  if (!segredo) redirect("/login");

  const passo = conferirCodigo(segredo, conta.email, codigo, conta.totp?.ultimoPasso ?? 0);
  if (passo === null) {
    await registrarFalha();
    return { erro: "Código inválido ou já usado. Confira o horário do celular e tente de novo." };
  }
  conta.totp = { segredo, ativo: true, ultimoPasso: passo };
  conta.totpPendente = null;
  await salvarConta(conta);
  await zerarFalhas();
  await iniciarSessao("ok", conta.versaoSessao);
  redirect("/");
}

export async function sair() {
  await encerrarSessao();
  redirect("/login");
}
