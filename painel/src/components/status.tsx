import type { LucideIcon } from "lucide-react";
import { Clapperboard, GalleryHorizontalEnd, ImageIcon, Sparkles, Video } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const ESTILO: Record<string, string> = {
  rascunho: "bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-900",
  aprovado: "bg-emerald-100 text-emerald-900 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-900",
  publicado: "bg-sky-100 text-sky-900 border-sky-200 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-900",
  "sem texto": "bg-muted text-muted-foreground",
  story: "bg-violet-100 text-violet-900 border-violet-200 dark:bg-violet-950/60 dark:text-violet-200 dark:border-violet-900",
};
const ROTULO: Record<string, string> = {
  rascunho: "Para revisar", aprovado: "Aprovado", publicado: "Publicado", "sem texto": "Sem texto", story: "Story",
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge variant="outline" className={cn(ESTILO[status] ?? ESTILO["sem texto"], className)}>
      {ROTULO[status] ?? status}
    </Badge>
  );
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export function dataCurta(data: string, dia?: string) {
  const [, m, d] = data.split("-");
  return `${dia ? `${dia}, ` : ""}${d} ${MESES[Number(m) - 1]}`;
}

/** Tipo de cada post, com nome, ícone e cor próprios (diferentes das cores de status). */
export const TIPO: Record<string, { nome: string; icone: LucideIcon; cor: string }> = {
  post: { nome: "Post · arte única", icone: ImageIcon,
    cor: "bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800/60 dark:text-slate-100 dark:border-slate-700" },
  carrossel: { nome: "Carrossel", icone: GalleryHorizontalEnd,
    cor: "bg-indigo-100 text-indigo-900 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-200 dark:border-indigo-900" },
  animacao: { nome: "Reels animado", icone: Clapperboard,
    cor: "bg-fuchsia-100 text-fuchsia-900 border-fuchsia-200 dark:bg-fuchsia-950/60 dark:text-fuchsia-200 dark:border-fuchsia-900" },
  reels: { nome: "Reels gravado", icone: Video,
    cor: "bg-rose-100 text-rose-900 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-900" },
  story: { nome: "Story", icone: Sparkles,
    cor: "bg-violet-100 text-violet-900 border-violet-200 dark:bg-violet-950/60 dark:text-violet-200 dark:border-violet-900" },
};

export const FORMATO: Record<string, string> = Object.fromEntries(Object.entries(TIPO).map(([k, t]) => [k, t.nome]));

const artes = (n: number) => `${n} ${n === 1 ? "arte" : "artes"}`;

/** Nome do tipo; no carrossel, com o número de artes quando já se sabe. */
export function nomeTipo(formato: string, total = 0) {
  const nome = TIPO[formato]?.nome ?? formato;
  return formato === "carrossel" && total > 0 ? `${nome} · ${artes(total)}` : nome;
}

export function TipoBadge({ formato, total = 0, className }: { formato: string; total?: number; className?: string }) {
  const t = TIPO[formato];
  const Icone = t?.icone ?? ImageIcon;
  return (
    <Badge variant="outline" className={cn(t?.cor ?? "bg-muted text-muted-foreground", className)}>
      <Icone aria-hidden="true" /> {nomeTipo(formato, total)}
    </Badge>
  );
}
