"use client";

import Link from "next/link";
import { useMemo, useTransition } from "react";
import { toast } from "sonner";
import { ImageIcon, LoaderCircle, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { dataCurta, nomeTipo, StatusBadge, TIPO, TipoBadge } from "@/components/status";
import type { Resumo } from "@/lib/server/conteudo";
import { rodarRotina } from "./acoes";

function CartaoPost({ item, hoje }: { item: Resumo; hoje: string }) {
  const passado = item.data < hoje;
  const Icone = TIPO[item.formato]?.icone ?? ImageIcon;
  // no carrossel, o número de artes que o texto pede (ou, sem texto ainda, as que já existem)
  const total = item.formato === "carrossel" ? item.slides || item.artes : 0;
  const conteudo = (
    <Card className={`group h-full gap-0 overflow-hidden p-0 transition-shadow hover:shadow-md ${passado ? "bg-muted/60" : ""}`}>
      <div className="relative aspect-[4/5] bg-gradient-to-br from-[#13643f] via-[#0D5131] to-[#063A23]">
        {item.capa ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.capa} alt="" className={`h-full w-full object-cover ${item.formato === "animacao" ? "object-top" : ""} ${passado ? "opacity-50 grayscale" : ""}`} loading="lazy" />
        ) : (
          <div className="flex h-full items-center justify-center text-[#B9D532]/70">
            <Icone className="size-10" />
          </div>
        )}
        {/* tipo à vista em cima da imagem, como o ícone do Instagram */}
        <div className="absolute right-1.5 bottom-1.5 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-1 text-[11px] font-semibold text-white sm:right-2 sm:bottom-2"
          title={nomeTipo(item.formato, total)}>
          <Icone className="size-3.5" aria-hidden="true" />
          {total > 1 && <span>{total}</span>}
        </div>
        <div className="absolute top-1.5 left-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-semibold text-white sm:top-2 sm:left-2 sm:px-2 sm:py-1 sm:text-xs">
          {dataCurta(item.data, item.dia)}{passado ? " · passou" : ""}
        </div>
        <StatusBadge status={item.status} className="absolute bottom-1.5 left-1.5 sm:top-2 sm:right-2 sm:bottom-auto sm:left-auto" />
      </div>
      <div className="grid gap-1.5 p-2.5 sm:p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <TipoBadge formato={item.formato} total={total} />
          {item.ocasiao_ipb && <Badge className="bg-[#B9D532] text-[#063A23]">IPB</Badge>}
        </div>
        <p className="line-clamp-2 text-sm leading-snug font-medium">{item.tema}</p>
        <p className="truncate text-xs text-muted-foreground">{item.serie}{item.base ? ` · ${item.base}` : ""}</p>
      </div>
    </Card>
  );
  if (item.formato === "story") return <div title="Stories são feitos direto no app">{conteudo}</div>;
  return (
    <Link href={`/post/${item.data}`} prefetch={false} aria-label={`${dataCurta(item.data, item.dia)}, ${nomeTipo(item.formato, total)}: ${item.tema}`}
      className="rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/60">
      {conteudo}
    </Link>
  );
}

function Grade({ itens, hoje, vazio }: { itens: Resumo[]; hoje: string; vazio: string }) {
  if (!itens.length) return <p className="py-16 text-center text-muted-foreground">{vazio}</p>;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
      {itens.map((i) => <CartaoPost key={i.data + i.formato} item={i} hoje={hoje} />)}
    </div>
  );
}

export function ListaPauta({ itens, hoje }: { itens: Resumo[]; hoje: string }) {
  const [rodando, iniciar] = useTransition();
  const futuros = useMemo(() => itens.filter((i) => i.data >= hoje), [itens, hoje]);
  const revisar = futuros.filter((i) => i.status === "rascunho");
  const aprovados = futuros.filter((i) => i.status === "aprovado");
  const semTexto = futuros.filter((i) => i.status === "sem texto");

  return (
    <div className="grid min-w-0 gap-5 md:gap-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-heading text-3xl font-bold">Pauta</h1>
          <p className="text-sm text-muted-foreground">
            {revisar.length} para revisar · {aprovados.length} aprovados · {semTexto.length} sem texto
          </p>
        </div>
        <Button
          variant="outline"
          size="lg"
          className="shrink-0"
          aria-label="Rodar rotina agora"
          disabled={rodando}
          onClick={() => iniciar(async () => {
            const r = await rodarRotina();
            if (r.ok) toast.success(r.msg, { duration: 8000 });
            else toast.error(r.erro);
          })}
        >
          {rodando ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}
          <span className="hidden sm:inline">{rodando ? "Pedindo…" : "Rodar rotina agora"}</span>
        </Button>
      </div>

      <Tabs defaultValue="revisar" className="min-w-0">
        <TabsList className="sem-barra h-10! w-full justify-start overflow-x-auto sm:w-fit">
          <TabsTrigger value="revisar" className="flex-none px-3">Revisar ({revisar.length})</TabsTrigger>
          <TabsTrigger value="aprovados" className="flex-none px-3">Aprovados ({aprovados.length})</TabsTrigger>
          <TabsTrigger value="proximos" className="flex-none px-3">Próximos</TabsTrigger>
          <TabsTrigger value="todos" className="flex-none px-3">Todos</TabsTrigger>
        </TabsList>
        <TabsContent value="revisar" className="pt-4">
          <Grade itens={revisar} hoje={hoje} vazio="Nada para revisar agora. 🙌" />
        </TabsContent>
        <TabsContent value="aprovados" className="pt-4">
          <Grade itens={aprovados} hoje={hoje} vazio="Nenhum post aprovado ainda." />
        </TabsContent>
        <TabsContent value="proximos" className="pt-4">
          <Grade itens={futuros} hoje={hoje} vazio="Calendário vazio." />
        </TabsContent>
        <TabsContent value="todos" className="pt-4">
          <Grade itens={itens} hoje={hoje} vazio="Calendário vazio." />
        </TabsContent>
      </Tabs>
    </div>
  );
}
