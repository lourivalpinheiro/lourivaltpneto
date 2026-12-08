// Carrega o .env da raiz do projeto (chaves de IA, R2, SESSION_SECRET, LLM_MODELOS),
// que é o mesmo arquivo usado pelos scripts Python. Não sobrescreve variáveis que vieram do ambiente
// (ex.: as da Vercel). Se o .env mudar com o servidor ligado, as variáveis que vieram dele são relidas.
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

const ARQ = path.resolve(process.cwd(), "..", ".env");
const g = globalThis as unknown as { __envRaizEstado?: { mtime: number; doArquivo: Set<string> } };

/** Relê o .env da raiz se ele mudou desde a última leitura. Barato: só um stat por chamada. */
export function atualizarEnv(): void {
  let mtime: number;
  try {
    mtime = statSync(ARQ).mtimeMs;
  } catch {
    return; // sem .env na raiz (ex.: na Vercel)
  }
  const estado = (g.__envRaizEstado ??= { mtime: -1, doArquivo: new Set() });
  if (estado.mtime === mtime) return;
  estado.mtime = mtime;
  let texto: string;
  try {
    texto = readFileSync(ARQ, "utf-8");
  } catch {
    return;
  }
  for (const linha of texto.split(/\r?\n/)) {
    const m = linha.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || linha.trimStart().startsWith("#")) continue;
    const [, nome, bruto] = m;
    const valor = bruto.replace(/^(['"])(.*)\1$/, "$2");
    const livre = process.env[nome] === undefined || process.env[nome] === "";
    if (livre || estado.doArquivo.has(nome)) {
      process.env[nome] = valor;
      estado.doArquivo.add(nome);
    }
  }
}

atualizarEnv();
