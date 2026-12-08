import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const ESTILO: Record<string, string> = {
  rascunho: "bg-amber-100 text-amber-900 border-amber-200",
  aprovado: "bg-emerald-100 text-emerald-900 border-emerald-200",
  publicado: "bg-sky-100 text-sky-900 border-sky-200",
  "sem texto": "bg-muted text-muted-foreground",
  story: "bg-violet-100 text-violet-900 border-violet-200",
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

export const FORMATO: Record<string, string> = { post: "Post", carrossel: "Carrossel", reels: "Reels", animacao: "Animação", story: "Story" };
