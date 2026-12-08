import "server-only";

export const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;

export function validarData(data: string): string {
  if (!RE_DATA.test(data)) throw new Error("Data inválida. Use AAAA-MM-DD.");
  return data;
}
