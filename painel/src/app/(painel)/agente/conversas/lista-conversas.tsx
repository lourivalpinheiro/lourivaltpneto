"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ArrowLeft, LoaderCircle, MessageSquarePlus, MessagesSquare, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import type { ConversaResumo } from "@/lib/server/agente";
import { apagarConversa, apagarTodas } from "../acoes";

const FUSO = "America/Recife";

function quando(iso: string) {
  const d = new Date(iso);
  const dia = (x: Date) => x.toLocaleDateString("sv-SE", { timeZone: FUSO });
  const hoje = new Date();
  const ontem = new Date(hoje.getTime() - 86_400_000);
  const hora = d.toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });
  if (dia(d) === dia(hoje)) return `hoje, ${hora}`;
  if (dia(d) === dia(ontem)) return `ontem, ${hora}`;
  return d.toLocaleDateString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "short" }).replace(".", "") + `, ${hora}`;
}

/** Lista das conversas com o assistente: continuar ou apagar (com confirmação). */
export function ListaConversas({ conversas }: { conversas: ConversaResumo[] }) {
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
      router.refresh();
    });
  }

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/agente" className="mb-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> Assistente
          </Link>
          <h1 className="font-heading text-2xl font-bold md:text-3xl">Conversas</h1>
          <p className="text-sm text-muted-foreground">Continue de onde parou ou apague o que não precisa mais.</p>
        </div>
        <Button size="lg" className="shrink-0" nativeButton={false} render={<Link href="/agente" />}>
          <MessageSquarePlus /><span className="hidden sm:inline">Nova conversa</span>
        </Button>
      </div>

      {conversas.length === 0 ? (
        <Card className="grid place-items-center gap-3 p-10 text-center">
          <MessagesSquare className="size-10 text-muted-foreground" />
          <p className="font-medium">Nenhuma conversa ainda</p>
          <p className="text-sm text-muted-foreground">As conversas com o assistente aparecem aqui.</p>
        </Card>
      ) : (
        <Card className="gap-0 divide-y p-0">
          {conversas.map((c) => (
            <div key={c.id} className="flex items-center gap-2 p-1.5 pr-2">
              <Link href={`/agente?c=${c.id}`} className="min-w-0 flex-1 rounded-md px-2.5 py-2 transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                <p className="truncate font-medium">{c.titulo || "Conversa sem título"}</p>
                <p className="text-xs text-muted-foreground">
                  {quando(c.atualizadaEm)} · {c.mensagens} {c.mensagens === 1 ? "mensagem" : "mensagens"}
                </p>
              </Link>
              <Button variant="ghost" size="icon" aria-label={`Apagar a conversa "${c.titulo}"`} onClick={() => setApagar(c)}
                className="size-11 shrink-0 text-muted-foreground hover:text-destructive sm:size-9">
                <Trash2 />
              </Button>
            </div>
          ))}
        </Card>
      )}

      {conversas.length > 1 && (
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" className="h-11 text-muted-foreground hover:text-destructive sm:h-8" onClick={() => setApagar("todas")}>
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
