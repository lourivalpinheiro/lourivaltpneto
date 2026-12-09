"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import {
  ArrowLeft, AudioLines, BookOpen, Check, Clapperboard, Clock, Copy, Download, ExternalLink, ImagePlay, LoaderCircle, RotateCcw, Save, Sparkles, TriangleAlert, Undo2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { dataCurta, StatusBadge, TipoBadge } from "@/components/status";
import { GaleriaArtes, montarGaleria } from "./galeria-artes";
import { Input } from "@/components/ui/input";
import type { Cena, Detalhe, InfoGeracao } from "@/lib/server/conteudo";
import { referencias, type Fonte } from "@/lib/referencias";
import { aprovar, gerarArte, gerarNarracao, gerarTexto, salvarCenas, salvarLegenda, voltarParaRascunho, type Resultado } from "../../acoes";

const NOME_TAREFA: Record<string, string> = {
  gerar_texto: "Gerar o texto", gerar_arte: "Gerar a arte", gerar_video: "Gerar o vídeo", gerar_audio: "Gerar a narração",
  alterar_calendario: "Atualizar o calendário", rotina: "Rodar a rotina",
};
const VISUAIS = ["pergunta", "pessoa", "multidao", "criacao", "cruz", "tumulo_vazio", "biblia", "coroa", "coracao", "luz", "caminho", "correntes", "balanca", "tabuas", "pao_calice", "agua", "mundo", "igreja", "trono", "estrela", "lampada", "ovelha", "versiculo", "texto"];

/** Fundo musical do vídeo pronto (video.json): para o autor saber se o vídeo já está no padrão. */
function somDoVideo(info: InfoGeracao | null) {
  const t = info?.trilha;
  if (!t) return "Sem fundo musical (feito antes do padrão ou com o fundo desligado): peça ao assistente para refazer, se quiser.";
  const nivel = (x: number) => (x === 1 ? "" : ` (volume ${String(x).replace(".", ",")})`);
  if (!t.volume) return `Sem fundo musical; com transições${nivel(t.transicoes)}.`;
  return `Com fundo musical suave${nivel(t.volume)}${t.transicoes ? ` e transições${nivel(t.transicoes)}` : ", sem sopro nem sino"}.`;
}

export function EditorPost({ post }: { post: Detalhe }) {
  const router = useRouter();
  const [ocupado, iniciar] = useTransition();
  const [acao, setAcao] = useState("");
  const [legenda, setLegenda] = useState(post.legenda);
  const [instrucoes, setInstrucoes] = useState("");
  const chaveVerificar = post.verificar.join("\u241f");
  const [conferidosDe, setConferidosDe] = useState({ chave: chaveVerificar, marcados: post.verificar.map(() => false) });
  // texto novo com outra lista de citações: a conferência recomeça
  const conferidos = conferidosDe.chave === chaveVerificar ? conferidosDe.marcados : post.verificar.map(() => false);
  const setConferidos = (f: (a: boolean[]) => boolean[]) => setConferidosDe({ chave: chaveVerificar, marcados: f(conferidos) });

  const [cenas, setCenas] = useState<Cena[]>(post.cenas);
  const cenasMudaram = JSON.stringify(cenas) !== JSON.stringify(post.cenas);
  const animacao = post.formato === "animacao";
  const naFila = post.tarefas.filter((t) => t.status === "pendente" || t.status === "rodando");
  const comErro = post.tarefas.find((t) => t.status === "erro");

  // enquanto um pedido está na fila ou rodando, a página se atualiza sozinha
  useEffect(() => {
    if (!naFila.length) return;
    const id = setInterval(() => router.refresh(), 10000);
    return () => clearInterval(id);
  }, [naFila.length, router]);

    const legendaMudou = legenda.trim() !== post.legenda.trim();
  const temTexto = post.status !== "sem texto";

  function rodar(nome: string, fn: () => Promise<Resultado>) {
    setAcao(nome);
    iniciar(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.msg, { duration: 8000 });
      else toast.error(r.erro, { duration: 10000 });
      router.refresh();
    });
  }

  const pendencia = !temTexto ? "Gere o texto primeiro" : animacao && !post.video ? "Falta o vídeo" : naFila.length ? "Aguarde o pedido na fila"
    : legendaMudou || cenasMudaram ? "Salve as mudanças antes" : "";
  const faltam = conferidos.filter((x) => !x).length;
  // falta só conferir: o botão leva até a lista (antes ele só ficava cinza, e no celular a lista fica longe)
  function irParaConferir() {
    const el = document.getElementById("conferir");
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
    el?.classList.add("ring-2", "ring-primary");
    setTimeout(() => el?.classList.remove("ring-2", "ring-primary"), 2500);
    toast.info(`Marque ${faltam === 1 ? "o item" : `os ${faltam} itens`} de "Conferir antes de aprovar" depois de abrir cada fonte.`);
  }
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
      variant={!pendencia && faltam ? "outline" : "default"}
      onClick={() => (faltam ? irParaConferir() : rodar("aprovar", () => aprovar(post.data)))}
    >
      {ocupado && acao === "aprovar" ? <LoaderCircle className="animate-spin" /> : <Check />}
      {pendencia ? `Aprovar · ${pendencia.toLowerCase()}`
        : faltam ? `Conferir ${faltam === 1 ? "1 item" : `${faltam} itens`} para aprovar` : "Aprovar"}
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
          <Link href="/" className="-my-1.5 flex w-fit items-center gap-1 py-1.5 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> Pauta
          </Link>
          <h1 className="font-heading text-2xl leading-tight font-bold break-words md:text-3xl">{post.tema}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{dataCurta(post.data, post.dia)}</span>
            <TipoBadge formato={post.formato} total={post.formato === "carrossel" ? post.slides.length || post.artes.length : 0} />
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

      {naFila.map((t) => (
        <div key={t.id} className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40 p-3 text-sm text-amber-950 dark:text-amber-100">
          {t.status === "rodando" ? <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin" /> : <Clock className="mt-0.5 size-4 shrink-0" />}
          <p>
            <b>{NOME_TAREFA[t.tipo] ?? t.tipo}</b>: {t.status === "rodando" ? "sendo feito agora" : "na fila; começa em poucos minutos"}
            {" "}(pedido em {t.criadoEm}). Esta página se atualiza sozinha.
          </p>
        </div>
      ))}
      {!naFila.length && comErro && (
        <details className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
          <summary className="flex cursor-pointer items-center gap-2 font-medium text-destructive">
            <TriangleAlert className="size-4" /> {NOME_TAREFA[comErro.tipo] ?? comErro.tipo} deu erro ({comErro.criadoEm})
          </summary>
          <pre className="mt-2 max-h-48 overflow-auto text-xs whitespace-pre-wrap text-muted-foreground">{comErro.resultado?.slice(-1500)}</pre>
        </details>
      )}

      <div className="grid min-w-0 gap-5 pb-16 md:gap-6 md:pb-0 lg:grid-cols-[1.4fr_1fr]">
        <div className="grid min-w-0 content-start gap-5 md:gap-6">
          {animacao ? (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>Vídeo</CardTitle>
                  <CardDescription>
                    {!post.video ? "Ainda sem vídeo." : <>
                      {post.videoInfo?.voz === "gemini"
                        ? "Reels animado, 1080×1920, narrado com a voz do Gemini (não é a sua)."
                        : post.videoInfo?.voz === "gravada" ? "Reels animado, 1080×1920, narrado com a sua gravação."
                        : "Reels animado, 1080×1920, narrado com a sua voz."}
                      {" "}{somDoVideo(post.videoInfo)}
                    </>}
                  </CardDescription>
                  <CardAction className="flex flex-wrap justify-end gap-2">
                    <Button variant="ghost" size="sm" className="h-11 sm:h-8" disabled={ocupado || !temTexto || naFila.length > 0}
                      onClick={() => rodar("narracao", () => gerarNarracao(post.data))} title="Gera só o áudio, mais rápido, para ouvir antes do vídeo">
                      {ocupado && acao === "narracao" ? <LoaderCircle className="animate-spin" /> : <AudioLines />} Só a narração
                    </Button>
                    <Button variant="outline" size="sm" className="h-11 sm:h-8" disabled={ocupado || !temTexto || naFila.length > 0} onClick={() => rodar("arte", () => gerarArte(post.data))}>
                      {ocupado && acao === "arte" ? <LoaderCircle className="animate-spin" /> : <Clapperboard />} {post.video ? "Refazer" : "Gerar vídeo"}
                    </Button>
                  </CardAction>
                </CardHeader>
                {post.narracao && (
                  <CardContent className="grid gap-1.5">
                    <p className="text-sm font-medium" id="previa-narracao">
                      Prévia da narração{post.narracaoInfo?.voz === "gemini" ? " (voz do Gemini)" : ""}
                    </p>
                    <audio key={post.narracao} src={post.narracao} controls preload="metadata" className="w-full" aria-labelledby="previa-narracao" />
                  </CardContent>
                )}
                {post.video && (
                  <CardContent className="grid justify-items-center gap-3">
                    <video key={post.video} src={post.video} poster={post.capa ?? undefined} controls playsInline preload="metadata"
                      className="aspect-[9/16] max-h-[70svh] w-full max-w-sm rounded-xl border bg-black object-contain" />
                    <a href={post.video} download={`${post.data}_animacao.mp4`} className="flex items-center gap-1.5 text-sm text-primary hover:underline">
                      <Download className="size-4" /> Baixar vídeo para postar
                    </a>
                  </CardContent>
                )}
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Cenas</CardTitle>
                  <CardDescription>A narração é o que a voz fala; o texto aparece grande na tela. Salvar pede um vídeo novo.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4">
                  {cenas.map((c, i) => {
                    const mudar = (campo: keyof Cena, valor: string) => setCenas((a) => a.map((x, j) => (j === i ? { ...x, [campo]: valor } : x)));
                    return (
                      <div key={i} className="grid gap-2 rounded-lg border p-3">
                        <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{i + 1}</span>
                          <Input value={c.texto} onChange={(e) => mudar("texto", e.target.value)} aria-label={`Texto na tela da cena ${i + 1}`} className="h-9 min-w-0 flex-1 font-semibold uppercase" />
                          <select value={c.visual} onChange={(e) => mudar("visual", e.target.value)} aria-label={`Ilustração da cena ${i + 1}`}
                            className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:w-auto sm:max-w-36 sm:shrink-0">
                            {VISUAIS.map((v) => <option key={v} value={v}>{v.replace("_", " ")}</option>)}
                          </select>
                        </div>
                        <Textarea value={c.narracao} onChange={(e) => mudar("narracao", e.target.value)} rows={3} aria-label={`Narração da cena ${i + 1}`} className="text-base md:text-sm" />
                      </div>
                    );
                  })}
                  {cenasMudaram && (
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" onClick={() => setCenas(post.cenas)}><RotateCcw /> Desfazer</Button>
                      <Button disabled={ocupado} onClick={() => rodar("cenas", () => salvarCenas(post.data,
                        cenas.map((c, i) => ({ numero: i + 1, campos: c })).filter((m, i) => JSON.stringify(m.campos) !== JSON.stringify(post.cenas[i]))))}>
                        {ocupado && acao === "cenas" ? <LoaderCircle className="animate-spin" /> : <Save />} Salvar e gerar vídeo
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          ) : post.formato === "reels" ? (
            <Card>
              <CardHeader><CardTitle>Roteiro</CardTitle><CardDescription>Para você gravar. Depois eu ajudo a editar o vídeo.</CardDescription></CardHeader>
              <CardContent className="prose prose-sm max-w-none [&_table]:w-full [&_td]:border [&_td]:p-2 [&_th]:border [&_th]:p-2 [&_th]:bg-muted [&_h1]:font-heading [&_h1]:text-xl [&_h2]:mt-4 [&_h2]:font-semibold">
                {post.roteiro ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{post.roteiro}</ReactMarkdown> : <p className="text-muted-foreground">Ainda sem roteiro.</p>}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>{post.formato === "carrossel" ? "Artes do carrossel" : "Arte"}</CardTitle>
                <CardDescription>
                  {!post.artes.length ? "Ainda sem arte."
                    : post.slides.length > 1 ? (() => {
                      const prontas = montarGaleria(post).itens.filter((i) => i.arte).length;
                      return `${prontas === post.slides.length ? prontas : `${prontas} de ${post.slides.length}`} artes, 1080×1350, na ordem em que saem no Instagram.`;
                    })()
                    : "Arte única, 1080×1350."}
                </CardDescription>
                <CardAction>
                  <Button variant="outline" size="sm" className="h-11 sm:h-8" disabled={ocupado || !temTexto} onClick={() => rodar("arte", () => gerarArte(post.data))}>
                    {ocupado && acao === "arte" ? <LoaderCircle className="animate-spin" /> : <ImagePlay />} Gerar arte
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent>
                <GaleriaArtes post={post} aguardando={naFila.some((x) => x.tipo === "gerar_arte" || x.tipo === "gerar_texto")} />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Legenda</CardTitle>
              <CardDescription>Editar volta o post para rascunho.</CardDescription>
              <CardAction>
                <Button variant="outline" size="sm" className="h-11 sm:h-8" onClick={() => { navigator.clipboard.writeText(legenda); toast.success("Legenda copiada."); }}>
                  <Copy /> Copiar
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className="grid gap-3">
              <Textarea value={legenda} onChange={(e) => setLegenda(e.target.value)} rows={14} className="font-[inherit] text-base md:text-sm" aria-label="Legenda do post" aria-describedby="contador-legenda" />
              {(() => {
                const hashtags = (legenda.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
                const passou = legenda.length > 2200 || hashtags > 30;
                return (
                  <p id="contador-legenda" className={`text-xs ${passou ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                    {legenda.length}/2200 caracteres · {hashtags}/30 hashtags{passou ? " · o Instagram não aceita mais que isso" : ""}
                  </p>
                );
              })()}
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
          {post.paraVoce && (
            <Card className="border-primary/30 bg-primary/5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><BookOpen className="size-4 text-primary" /> Para você (não é publicado)</CardTitle>
                <CardDescription>Leia antes de aprovar. Só publique o que você entende e conseguiria explicar com as suas palavras.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 text-sm leading-relaxed">
                <p>{post.paraVoce.resumo}</p>
                {post.paraVoce.perguntas?.length > 0 && (
                  <div className="grid gap-2">
                    <p className="font-medium">Se alguém perguntar</p>
                    {post.paraVoce.perguntas.map((q, i) => (
                      <div key={i} className="rounded-md border bg-background p-3">
                        <p className="font-medium">{q.pergunta}</p>
                        <p className="mt-1 text-muted-foreground">{q.resposta}</p>
                      </div>
                    ))}
                  </div>
                )}
                {post.paraVoce.pastor && (
                  <p className="rounded-md bg-background p-3"><span className="font-medium">Até onde ir: </span>{post.paraVoce.pastor}</p>
                )}
              </CardContent>
            </Card>
          )}

          <Card id="conferir" className="scroll-mt-20 transition-shadow">
            <CardHeader>
              <CardTitle>Conferir antes de aprovar</CardTitle>
              <CardDescription>Abra cada fonte e compare palavra por palavra. Bíblia: Almeida Revista e Atualizada (ARA). Catecismos e Confissão: compare também com a edição usada na sua igreja, porque as traduções variam um pouco.</CardDescription>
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
                  <span className="grid gap-1.5">
                    <span>{v}</span>
                    <LinksFonte fontes={referencias(v)} />
                  </span>
                </Label>
              ))}
              {(() => {
                const listadas = new Set(post.verificar.flatMap((v) => referencias(v).map((f) => f.rotulo)));
                const texto = [legenda, ...post.slides.map((s) => Object.values(s).join(" ")), ...cenas.map((c) => `${c.narracao ?? ""} ${c.referencia ?? ""}`)].join(" ");
                const extras = referencias(texto).filter((f) => !listadas.has(f.rotulo));
                return extras.length > 0 && (
                  <div className="grid gap-1.5 border-t pt-3">
                    <p className="text-sm font-medium">Também citado na legenda, nos slides ou nas cenas</p>
                    <LinksFonte fontes={extras} />
                  </div>
                );
              })()}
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
                <Button variant={temTexto ? "outline" : "default"} disabled={ocupado || naFila.length > 0} onClick={() => rodar("texto", () => gerarTexto(post.data, instrucoes))}>
                  {ocupado && acao === "texto" ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
                  {temTexto ? "Gerar outra versão" : animacao ? "Gerar roteiro e vídeo" : "Gerar texto e arte"}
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

function LinksFonte({ fontes }: { fontes: Fonte[] }) {
  if (!fontes.length) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {fontes.map((f) => (
        <a key={f.rotulo} href={f.url} target="_blank" rel="noopener noreferrer"
          className="inline-flex min-h-8 items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium text-primary hover:bg-muted"
          onClick={(e) => e.stopPropagation()}>
          <ExternalLink className="size-3.5" /> {f.rotulo}
        </a>
      ))}
    </span>
  );
}
