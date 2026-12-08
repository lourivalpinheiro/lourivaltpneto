// Carrega o .env da raiz do projeto (chaves de IA, SESSION_SECRET, LLM_MODELOS),
// que é o mesmo arquivo usado pelos scripts Python. Não sobrescreve o que já existe.
import { readFileSync } from "node:fs";
import path from "node:path";

const g = globalThis as unknown as { __envRaiz?: boolean };
if (!g.__envRaiz) {
  g.__envRaiz = true;
  try {
    const texto = readFileSync(path.resolve(process.cwd(), "..", ".env"), "utf-8");
    for (const linha of texto.split(/\r?\n/)) {
      const m = linha.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m || linha.trimStart().startsWith("#")) continue;
      const valor = m[2].replace(/^(['"])(.*)\1$/, "$2");
      if (process.env[m[1]] === undefined || process.env[m[1]] === "") process.env[m[1]] = valor;
    }
  } catch {
    /* sem .env na raiz */
  }
}

export {};
