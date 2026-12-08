"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CirclePause, CirclePlay, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { EstadoPublicacao } from "@/lib/server/remarcar";
import { pausarPublicacao, retomarPublicacao } from "./acoes";

/** Faixa no topo da pauta: mostra se a publicação automática está pausada e deixa o autor pausar ou retomar. */
export function AvisoPausa({ estado }: { estado: EstadoPublicacao }) {
  const router = useRouter();
  const [ocupado, iniciar] = useTransition();
  const rodar = (fn: () => ReturnType<typeof retomarPublicacao>) =>
    iniciar(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.msg); else toast.error(r.erro);
      router.refresh();
    });

  if (!estado.pausada) {
    return (
      <div className="flex justify-end">
        <Button variant="ghost" size="sm" disabled={ocupado} onClick={() => rodar(() => pausarPublicacao(""))} className="h-11 text-muted-foreground sm:h-8">
          {ocupado ? <LoaderCircle className="animate-spin" /> : <CirclePause />} Pausar publicação
        </Button>
      </div>
    );
  }
  const desde = estado.desde ? new Date(estado.desde).toLocaleDateString("pt-BR", { timeZone: "America/Recife" }) : "";
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 sm:flex-row sm:items-center dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
      <CirclePause className="size-5 shrink-0" />
      <p className="flex-1">
        <span className="font-semibold">Publicação pausada.</span> Nenhum post sai no Instagram, nem os aprovados.
        {estado.motivo && <> Motivo: {estado.motivo}.</>}
        {desde && <span className="text-amber-800 dark:text-amber-300"> (desde {desde}{estado.por === "assistente" ? ", pelo assistente" : ""})</span>}
      </p>
      <Button size="sm" className="h-11 sm:h-8" disabled={ocupado} onClick={() => rodar(retomarPublicacao)}>
        {ocupado ? <LoaderCircle className="animate-spin" /> : <CirclePlay />} Retomar
      </Button>
    </div>
  );
}
