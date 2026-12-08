"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { LoaderCircle, MessageSquarePlus, MessagesSquare, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import type { ConversaResumo } from "@/lib/server/agente";
import { cn } from "@/lib/utils";
import { apagarConversa, apagarTodas } from "./acoes";

const FUSO = "America/Recife";

/** Agrupa como os apps de chat: Hoje, Ontem, Últimos 7 dias, Mais antigas. */
function grupo(iso: string) {
  const dia = (x: Date) => x.toLocaleDateString("sv-SE", { timeZone: FUSO });
  const d = dia(new Date(iso));
  const hoje = new Date();
  if (d === dia(hoje)) return "Hoje";
  if (d === dia(new Date(hoje.getTime() - 86_400_000))) return "Ontem";
  if (d >= dia(new Date(hoje.getTime() - 7 * 86_400_000))) return "Últimos 7 dias";
  return "Mais antigas";
}

/** Histórico de conversas: barra lateral no computador e gaveta no celular. */
export function ListaConversas({ conversas, atual, aoNova, aoEscolher }: {
  conversas: ConversaResumo[];
  atual: string | null;
  aoNova: () => void;
  aoEscolher?: () => void;
}) {
  const router = useRouter();
  const [ocupado, iniciar] = useTransition();
  const [apagar, setApagar] = useState<ConversaResumo | "todas" | null>(null);

  function confirmar() {
    const alvo = apagar;
    if (!alvo) return;
    iniciar(async () => {
      const r = alvo === "todas" ? await apagarTodas() : await apagarConversa(alvo.id);
      if (r.ok) toast.success(alvo === "todas" ? "Todas as conversas foram apagadas." : "Conversa apagada.");
      else toast.error(r.erro);
      setApagar(null);
      if (r.ok && (alvo === "todas" || alvo.id === atual)) { aoNova(); router.push("/agente"); }
      router.refresh();
    });
  }

  const grupos = new Map<string, ConversaResumo[]>();
  for (const c of conversas) {
    const g = grupo(c.atualizadaEm);
    grupos.set(g, [...(grupos.get(g) ?? []), c]);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="p-3">
        <Button variant="outline" className="h-11 w-full justify-start md:h-10" onClick={() => { aoNova(); aoEscolher?.(); }}>
          <MessageSquarePlus /> Nova conversa
        </Button>
      </div>
      <nav aria-label="Conversas anteriores" className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {conversas.length === 0 ? (
          <div className="grid place-items-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
            <MessagesSquare className="size-8" />
            As conversas com o assistente ficam salvas aqui.
          </div>
        ) : (
          [...grupos].map(([nome, itens]) => (
            <div key={nome} className="mb-3">
              <p className="px-2.5 pt-2 pb-1 text-xs font-medium text-muted-foreground">{nome}</p>
              <ul className="grid gap-0.5">
                {itens.map((c) => (
                  <li key={c.id} className="group relative">
                    <Link
                      href={`/agente?c=${c.id}`}
                      onClick={aoEscolher}
                      aria-current={c.id === atual ? "page" : undefined}
                      className={cn(
                        "block min-h-11 truncate rounded-lg py-2.5 pr-11 pl-2.5 text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring md:min-h-9 md:py-2",
                        c.id === atual && "bg-muted font-medium",
                      )}
                    >
                      {c.titulo || "Conversa sem título"}
                    </Link>
                    <Button
                      variant="ghost" size="icon" aria-label={`Apagar a conversa "${c.titulo || "sem título"}"`} onClick={() => setApagar(c)}
                      className="absolute top-1/2 right-0.5 size-10 -translate-y-1/2 text-muted-foreground hover:text-destructive focus-visible:opacity-100 md:size-8 md:opacity-0 md:group-hover:opacity-100"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </nav>
      {conversas.length > 1 && (
        <div className="border-t p-2">
          <Button variant="ghost" size="sm" className="h-11 w-full justify-start text-muted-foreground hover:text-destructive md:h-8" onClick={() => setApagar("todas")}>
            <Trash2 /> Apagar todas
          </Button>
        </div>
      )}

      <Dialog open={apagar !== null} onOpenChange={(aberto) => { if (!aberto && !ocupado) setApagar(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{apagar === "todas" ? `Apagar as ${conversas.length} conversas?` : "Apagar esta conversa?"}</DialogTitle>
            <DialogDescription>
              {apagar === "todas"
                ? "Todo o histórico com o assistente será apagado de vez. Posts, datas e aprovações não mudam."
                : <>&ldquo;{typeof apagar === "object" && apagar ? apagar.titulo : ""}&rdquo; será apagada de vez. Posts, datas e aprovações não mudam.</>}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" disabled={ocupado} />}>Cancelar</DialogClose>
            <Button variant="destructive" onClick={confirmar} disabled={ocupado}>
              {ocupado ? <LoaderCircle className="animate-spin" /> : <Trash2 />} Apagar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
