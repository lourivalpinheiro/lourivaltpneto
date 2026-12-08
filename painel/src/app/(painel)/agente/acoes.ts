"use server";

import { revalidatePath } from "next/cache";
import { apagarConversa as apagar, apagarTodasConversas } from "@/lib/server/agente";
import { exigirSessao } from "@/lib/server/sessao";

export type Resultado = { ok: true } | { ok: false; erro: string };

async function executar(fn: () => Promise<unknown>): Promise<Resultado> {
  await exigirSessao();
  try {
    await fn();
    revalidatePath("/agente", "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Erro inesperado." };
  }
}

export async function apagarConversa(id: string) {
  return executar(() => apagar(id));
}

export async function apagarTodas() {
  return executar(() => apagarTodasConversas());
}
