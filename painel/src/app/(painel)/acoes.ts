"use server";

import { revalidatePath } from "next/cache";
import * as conteudo from "@/lib/server/conteudo";
import * as datas from "@/lib/server/remarcar";
import { exigirSessao } from "@/lib/server/sessao";

export type Resultado = { ok: true; msg?: string } | { ok: false; erro: string };

async function executar(fn: () => Promise<unknown>, msg?: string): Promise<Resultado> {
  await exigirSessao(); // toda ação confere a sessão de novo
  try {
    const r = await fn();
    if (typeof r === "string" && !msg) msg = r;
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
  return executar(() => conteudo.gerarTexto(data, instrucoes));
}

export async function gerarArte(data: string) {
  return executar(() => conteudo.gerarArte(data));
}

export async function rodarRotina() {
  return executar(() => conteudo.rodarRotina());
}

export async function salvarCenas(data: string, mudancas: { numero: number; campos: Partial<conteudo.Cena> }[]) {
  return executar(() => conteudo.editarCenas(data, mudancas));
}

export async function gerarNarracao(data: string) {
  return executar(() => conteudo.gerarNarracao(data));
}

export async function pausarPublicacao(motivo: string) {
  return executar(() => datas.pausarPublicacao(motivo || "pausado pelo autor no painel", "autor"),
    "Publicação pausada: nada sai no Instagram até você retomar.");
}

export async function retomarPublicacao() {
  return executar(() => datas.retomarPublicacao("autor"), "Publicação retomada: posts aprovados saem às 19h do dia de cada um.");
}
