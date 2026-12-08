"use client";

import { Moon, Sun } from "lucide-react";
import { ThemeProvider, useTheme } from "next-themes";
import { cn } from "@/lib/utils";

/** Tema claro/escuro. Padrão: o mesmo do celular ou computador; a escolha fica salva no navegador. */
export function ProvedorTema({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      {children}
    </ThemeProvider>
  );
}

/** Botão sol/lua: alterna entre claro e escuro. Os ícones trocam por CSS, sem piscar ao carregar. */
export function BotaoTema({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
      className={cn("grid size-9 place-items-center rounded-full outline-none transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-[#B9D532]", className)}
      aria-label="Alternar modo claro ou escuro"
      title="Modo claro / escuro"
    >
      <Moon className="size-5 dark:hidden" />
      <Sun className="hidden size-5 dark:block" />
    </button>
  );
}

/** Opções do menu da conta: claro, escuro ou igual ao sistema. */
export function useTemaEscolhido() {
  const { theme, setTheme } = useTheme();
  return { tema: theme ?? "system", escolher: setTheme };
}
