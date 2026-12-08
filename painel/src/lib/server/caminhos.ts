import "server-only";
import path from "node:path";

/** Raiz do projeto (a pasta acima de painel/). */
export const RAIZ = path.resolve(process.cwd(), "..");
/** Dados privados do painel (conta, foto). Fica fora do git. */
export const DADOS = process.env.PAINEL_DADOS
  ? path.resolve(process.env.PAINEL_DADOS)
  : path.resolve(process.cwd(), "dados");

export const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;

export function validarData(data: string): string {
  if (!RE_DATA.test(data)) throw new Error("Data inválida. Use AAAA-MM-DD.");
  return data;
}
