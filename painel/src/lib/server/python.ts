import "server-only";
import { execFile } from "node:child_process";
import path from "node:path";
import { RAIZ } from "./caminhos";

/** Roda um script de ferramentas/ com o Python do sistema (o mesmo da tarefa agendada). */
export function rodarPython(script: string, args: string[], timeoutMs = 10 * 60 * 1000) {
  return new Promise<{ ok: boolean; saida: string }>((resolve) => {
    execFile(
      process.env.PYTHON || "python",
      ["-u", path.join(RAIZ, "ferramentas", script), ...args],
      {
        cwd: RAIZ,
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 10 * 1024 * 1024,
        env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      },
      (erro, stdout, stderr) => {
        const saida = `${stdout}${stderr}`.trim();
        resolve({ ok: !erro, saida: saida.slice(-4000) });
      },
    );
  });
}
