import "server-only";

// Painel de um único usuário: um limite global de tentativas erradas basta.
const JANELA = 15 * 60 * 1000;
const MAXIMO = 5;

const g = globalThis as unknown as { __falhasLogin?: number[] };
const falhas = (g.__falhasLogin ??= []);

function limpar() {
  const corte = Date.now() - JANELA;
  while (falhas.length && falhas[0] < corte) falhas.shift();
}

/** Minutos restantes de bloqueio, ou 0 se pode tentar. */
export function bloqueio(): number {
  limpar();
  if (falhas.length < MAXIMO) return 0;
  return Math.ceil((falhas[0] + JANELA - Date.now()) / 60000);
}

export function registrarFalha() {
  falhas.push(Date.now());
}

export function zerarFalhas() {
  falhas.length = 0;
}
