"use server";

import { revalidatePath } from "next/cache";
import * as conteudo from "@/lib/server/conteudo";
import { rodarPython } from "@/lib/server/python";
import { exigirSessao } from "@/lib/server/sessao";

export type Resultado = { ok: true; msg?: string } | { ok: false; erro: string };

async function executar(fn: () => Promise<unknown>, msg?: string): Promise<Resultado> {
  await exigirSessao(); // toda ação confere a sessão de novo
  try {
    await fn();
    revalidatePath("/", "layout");
    return { ok: true, msg };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Erro inesperado." };
  }
}

export async function aprovar(data: string) {
  return executar(() => conteudo.definirStatus(data, "aprovado"), "Post aprovado.");
}

export async function voltarParaRascunho(data: string) {
  return executar(() => conteudo.definirStatus(data, "rascunho"), "Post voltou para rascunho.");
}

export async function salvarLegenda(data: string, legenda: string) {
  return executar(() => conteudo.salvarLegenda(data, legenda), "Legenda salva.");
}

export async function gerarTexto(data: string, instrucoes: string) {
  return executar(() => conteudo.gerarTexto(data, instrucoes), "Texto gerado. Confira antes de aprovar.");
}

export async function gerarArte(data: string) {
  return executar(() => conteudo.gerarArte(data), "Arte gerada.");
}

export async function rodarRotina() {
  return executar(async () => {
    const r = await rodarPython("rotina.py", []);
    if (!r.ok) throw new Error(r.saida);
  }, "Rotina concluída: textos e artes atualizados.");
}
