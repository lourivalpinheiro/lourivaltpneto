"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import {
  ArrowLeft, Check, Copy, Download, ImagePlay, LoaderCircle, RotateCcw, Sparkles, Undo2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { dataCurta, FORMATO, StatusBadge } from "@/components/status";
import type { Detalhe } from "@/lib/server/conteudo";
import { aprovar, gerarArte, gerarTexto, salvarLegenda, voltarParaRascunho, type Resultado } from "../../acoes";

export function EditorPost({ post }: { post: Detalhe }) {
  const router = useRouter();
  const [ocupado, iniciar] = useTransition();
  const [acao, setAcao] = useState("");
  const [legenda, setLegenda] = useState(post.legenda);
  const [instrucoes, setInstrucoes] = useState("");
  const [conferidos, setConferidos] = useState<boolean[]>(post.verificar.map(() => false));

  const tudoConferido = conferidos.every(Boolean);
  const legendaMudou = legenda.trim() !== post.legenda.trim();
  const temTexto = post.status !== "sem texto";

  function rodar(nome: string, fn: () => Promise<Resultado>) {
    setAcao(nome);
    iniciar(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.msg);
      else toast.error(r.erro, { duration: 10000 });
      router.refresh();
    });
  }

  const pendencia = !temTexto ? "Gere o texto primeiro" : legendaMudou ? "Salve a legenda antes" : !tudoConferido ? "Marque os itens conferidos" : "";
  const botaoStatus = post.status === "aprovado" ? (
    <Button size="lg" variant="outline" className="w-full md:w-auto" disabled={ocupado} onClick={() => rodar("rascunho", () => voltarParaRascunho(post.data))}>
      {ocupado && acao === "rascunho" ? <LoaderCircle className="animate-spin" /> : <Undo2 />} Voltar para rascunho
    </Button>
  ) : (
    <Button
      size="lg"
      className="w-full md:w-auto"
      disabled={ocupado || !!pendencia || post.formato === "story"}
      title={pendencia}
      onClick={() => rodar("aprovar", () => aprovar(post.data))}
    >
      {ocupado && acao === "aprovar" ? <LoaderCircle className="animate-spin" /> : <Check />}
      {pendencia ? `Aprovar · ${pendencia.toLowerCase()}` : "Aprovar"}
    </Button>
  );

  return (
    <div className="grid min-w-0 gap-5 md:gap-6">
      {/* no celular a ação principal fica fixa acima da barra de navegação */}
      <div className="fixed inset-x-0 bottom-[calc(3.6rem+env(safe-area-inset-bottom))] z-20 border-t bg-background/95 p-3 backdrop-blur md:hidden">
        {botaoStatus}
      </div>
      <div className="flex items-start justify-between gap-4">
        <div className="grid min-w-0 gap-1">
          <Link href="/" className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> Pauta
          </Link>
          <h1 className="font-heading text-2xl leading-tight font-bold break-words md:text-3xl">{post.tema}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{dataCurta(post.data, post.dia)}</span>
            <Badge variant="secondary">{FORMATO[post.formato] ?? post.formato}</Badge>
            <StatusBadge status={post.status} />
            <span>{post.serie}</span>
            {post.base && <span>· {post.base}</span>}
          </div>
          {post.ocasiao_ipb && (
            <p className="text-sm"><Badge className="mr-2 bg-[#B9D532] text-[#063A23]">Calendário IPB</Badge>{post.ocasiao_ipb}</p>
          )}
        </div>
        <div className="hidden md:flex">{botaoStatus}</div>
      </div>

      <div className="grid min-w-0 gap-5 pb-16 md:gap-6 md:pb-0 lg:grid-cols-[1.4fr_1fr]">
        <div className="grid min-w-0 content-start gap-5 md:gap-6">
          {post.formato === "reels" ? (
            <Card>
              <CardHeader><CardTitle>Roteiro</CardTitle><CardDescription>Para você gravar. Depois eu ajudo a editar o vídeo.</CardDescription></CardHeader>
              <CardContent className="prose prose-sm max-w-none [&_table]:w-full [&_td]:border [&_td]:p-2 [&_th]:border [&_th]:p-2 [&_th]:bg-muted [&_h1]:font-heading [&_h1]:text-xl [&_h2]:mt-4 [&_h2]:font-semibold">
                {post.roteiro ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{post.roteiro}</ReactMarkdown> : <p className="text-muted-foreground">Ainda sem roteiro.</p>}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Artes</CardTitle>
                <CardDescription>{post.imagens.length ? `${post.imagens.length} imagem(ns), 1080×1350` : "Ainda sem arte."}</CardDescription>
                <CardAction>
                  <Button variant="outline" size="sm" disabled={ocupado || !temTexto} onClick={() => rodar("arte", () => gerarArte(post.data))}>
                    {ocupado && acao === "arte" ? <LoaderCircle className="animate-spin" /> : <ImagePlay />} Gerar arte
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent>
                <div className="sem-barra -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0">
                  {post.imagens.map((src, i) => (
                    <figure key={src} className="group relative w-[78%] shrink-0 snap-center overflow-hidden rounded-lg border sm:w-auto">
                      <a href={src} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={src} alt={`Slide ${i + 1}`} className="aspect-[4/5] w-full object-cover" />
                      </a>
                      <a
                        href={src}
                        download={`${post.data}_${String(i + 1).padStart(2, "0")}.png`}
                        className="absolute right-1.5 bottom-1.5 rounded-md bg-black/60 p-2 text-white sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100 sm:focus:opacity-100"
                        aria-label={`Baixar slide ${i + 1}`}
                      >
                        <Download className="size-4" />
                      </a>
                    </figure>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Legenda</CardTitle>
              <CardDescription>Editar volta o post para rascunho.</CardDescription>
              <CardAction>
                <Button variant="outline" size="sm" onClick={() => { navigator.clipboard.writeText(legenda); toast.success("Legenda copiada."); }}>
                  <Copy /> Copiar
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className="grid gap-3">
              <Textarea value={legenda} onChange={(e) => setLegenda(e.target.value)} rows={14} className="font-[inherit] text-sm" />
              <div className="flex justify-end gap-2">
                {legendaMudou && <Button variant="ghost" onClick={() => setLegenda(post.legenda)}><RotateCcw /> Desfazer</Button>}
                <Button variant="secondary" disabled={!legendaMudou || ocupado} onClick={() => rodar("legenda", () => salvarLegenda(post.data, legenda))}>
                  {ocupado && acao === "legenda" && <LoaderCircle className="animate-spin" />} Salvar legenda
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="grid min-w-0 content-start gap-5 md:gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Conferir antes de aprovar</CardTitle>
              <CardDescription>Confira cada citação na Bíblia (ARA) e na edição da Cultura Cristã.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              {post.verificar.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma citação listada pela IA. Ainda assim, leia o post inteiro.</p>}
              {post.verificar.map((v, i) => (
                <Label key={i} className="flex items-start gap-3 rounded-md py-1 font-normal leading-snug">
                  <Checkbox
                    checked={conferidos[i]}
                    onCheckedChange={(c) => setConferidos((a) => a.map((x, j) => (j === i ? Boolean(c) : x)))}
                    className="mt-0.5"
                  />
                  <span>{v}</span>
                </Label>
              ))}
              {post.geradoPor && <p className="text-xs text-muted-foreground">Gerado por {post.geradoPor}</p>}
            </CardContent>
          </Card>

          {post.status !== "aprovado" && post.formato !== "story" && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Sparkles className="size-4 text-primary" /> {temTexto ? "Gerar outra versão" : "Gerar texto"}</CardTitle>
                <CardDescription>A IA escreve a partir do calendário. Você pode orientar o tom, o público ou o foco.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3">
                <Textarea
                  value={instrucoes}
                  onChange={(e) => setInstrucoes(e.target.value)}
                  placeholder="Ex.: fale com quem está longe da igreja; use uma ilustração do dia a dia; carrossel com 6 slides."
                  rows={4}
                />
                <Button variant={temTexto ? "outline" : "default"} disabled={ocupado} onClick={() => rodar("texto", () => gerarTexto(post.data, instrucoes))}>
                  {ocupado && acao === "texto" ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
                  {ocupado && acao === "texto" ? "Gerando (pode levar 1 min)…" : temTexto ? "Gerar outra versão" : "Gerar texto e arte"}
                </Button>
              </CardContent>
            </Card>
          )}

          {post.notas && (
            <Card>
              <CardHeader><CardTitle>Notas do calendário</CardTitle></CardHeader>
              <CardContent className="text-sm text-muted-foreground">{post.notas}</CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
