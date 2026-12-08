"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowDown, ArrowUp, Check, Copy, Menu, MessageSquarePlus, RotateCcw, Sparkles, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Gaveta, GavetaConteudo, GavetaFechar, GavetaTitulo } from "@/components/ui/gaveta";
import type { ConversaResumo } from "@/lib/server/agente";
import { ListaConversas } from "./conversas";

type Msg = { de: "eu" | "agente"; texto: string; imagens?: string[]; ferramentas?: string[]; erro?: boolean; parada?: boolean };

const SUGESTOES = [
  { titulo: "O que tenho para revisar", texto: "O que tenho para revisar nesta semana?" },
  { titulo: "Refazer um texto", texto: "Gere o texto do post da próxima terça com um tom mais evangelístico." },
  { titulo: "Outra cara para a arte", texto: "Troque o layout da arte do próximo post de domingo por outro." },
  { titulo: "Novo post", texto: "Crie um post para o próximo sábado convidando para a reunião da UMP, com base em Salmos 133.1." },
];

// nome de cada ferramenta: [enquanto roda, depois de feita]
const FERRAMENTAS: Record<string, [string, string]> = {
  listar_pauta: ["Consultando a pauta", "Consultou a pauta"],
  ver_post: ["Lendo o post", "Leu o post"],
  mudar_layout: ["Trocando o layout da arte", "Trocou o layout"],
  gerar_texto: ["Pedindo o texto", "Pediu o texto"],
  editar_slide: ["Editando o slide", "Editou o slide"],
  editar_legenda: ["Editando a legenda", "Editou a legenda"],
  gerar_arte: ["Pedindo a arte", "Pediu a arte"],
  alterar_calendario: ["Mexendo no calendário", "Mexeu no calendário"],
  pausar_publicacao: ["Pausando a publicação", "Pausou a publicação"],
  retomar_publicacao: ["Retomando a publicação", "Retomou a publicação"],
  remarcar_posts: ["Remarcando datas", "Remarcou datas"],
  adiar_calendario: ["Adiando o calendário", "Adiou o calendário"],
  desfazer_remarcacao: ["Desfazendo a remarcação", "Desfez a remarcação"],
  editar_cenas: ["Editando as cenas", "Editou as cenas"],
  gerar_narracao: ["Pedindo a narração", "Pediu a narração"],
  ajustar_voz: ["Ajustando a voz", "Ajustou a voz"],
};
const nomeFerramenta = (f: string, i: 0 | 1) => FERRAMENTAS[f]?.[i] ?? f.replace(/_/g, " ");

const novoId = () => crypto.randomUUID();
const tituloDe = (t: string) => { const s = t.replace(/\s+/g, " ").trim(); return s.length > 70 ? `${s.slice(0, 67)}…` : s; };

// ------------------------------------------------------------------ markdown
const MD: Components = {
  a: ({ href = "", children, ...p }) =>
    href.startsWith("/")
      ? <Link href={href} className="font-medium text-primary underline underline-offset-2">{children}</Link>
      : <a href={href} target="_blank" rel="noreferrer noopener" className="font-medium text-primary underline underline-offset-2" {...p}>{children}</a>,
  code: ({ className, children, ...p }: ComponentProps<"code">) =>
    /language-/.test(className ?? "")
      ? <code className={className} {...p}>{children}</code>
      : <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.9em]" {...p}>{children}</code>,
  pre: ({ children }) => <pre className="overflow-x-auto rounded-lg border bg-muted/60 p-3 font-mono text-[13px] leading-relaxed">{children}</pre>,
  table: ({ children }) => <div className="overflow-x-auto"><table className="w-full border-collapse text-sm">{children}</table></div>,
  th: ({ children }) => <th className="border-b px-2 py-1.5 text-left font-semibold">{children}</th>,
  td: ({ children }) => <td className="border-b px-2 py-1.5 align-top">{children}</td>,
};

function Markdown({ texto }: { texto: string }) {
  return (
    <div className="grid gap-3 leading-relaxed break-words [&_blockquote]:border-l-4 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_h1]:text-lg [&_h1]:font-bold [&_h2]:text-base [&_h2]:font-bold [&_h3]:font-semibold [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-6 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-6">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD}>{texto}</ReactMarkdown>
    </div>
  );
}

function BotaoCopiar({ texto }: { texto: string }) {
  const [copiou, setCopiou] = useState(false);
  return (
    <Button
      variant="ghost" size="icon" className="size-11 text-muted-foreground md:size-8"
      aria-label={copiou ? "Resposta copiada" : "Copiar resposta"}
      onClick={async () => {
        await navigator.clipboard.writeText(texto).catch(() => {});
        setCopiou(true);
        setTimeout(() => setCopiou(false), 1800);
      }}
    >
      {copiou ? <Check className="size-4" /> : <Copy className="size-4" />}
    </Button>
  );
}

function Pensando({ etapa, desde }: { etapa: string | null; desde: number }) {
  const [agora, setAgora] = useState(desde);
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 1000); return () => clearInterval(t); }, []);
  const seg = Math.round((agora - desde) / 1000);
  return (
    <div role="status" className="flex items-center gap-3 text-sm text-muted-foreground">
      <span className="flex gap-1" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-2 animate-bounce rounded-full bg-primary/70 motion-reduce:animate-pulse" style={{ animationDelay: `${i * 150}ms` }} />
        ))}
      </span>
      <span>{etapa ? `${etapa}…` : "Pensando…"}{seg >= 12 && <span className="text-xs"> ({seg} s; pedidos com ferramentas podem levar até 1 minuto)</span>}</span>
    </div>
  );
}

// ------------------------------------------------------------------ tela
/** Conversa com o assistente, no jeito dos apps de chat. O histórico fica no banco; o endereço (/agente?c=…) diz qual conversa está aberta. */
export function Chat({ conversaSalva, inicial, conversas, abrirLista = false }: {
  conversaSalva: string | null; inicial: Msg[]; conversas: ConversaResumo[]; abrirLista?: boolean;
}) {
  const router = useRouter();
  const [conversa, setConversa] = useState(() => conversaSalva ?? novoId());
  const [salva, setSalva] = useState(conversaSalva !== null);
  const [msgs, setMsgs] = useState<Msg[]>(inicial);
  const [texto, setTexto] = useState("");
  const [pendente, setPendente] = useState<{ desde: number; etapa: string | null } | null>(null);
  const [lista, setLista] = useState(conversas);
  const [listaBase, setListaBase] = useState(conversas);
  const [gaveta, setGaveta] = useState(abrirLista);
  const [noFim, setNoFim] = useState(true);
  const rolagem = useRef<HTMLDivElement>(null);
  const caixa = useRef<HTMLTextAreaElement>(null);
  const parar = useRef<AbortController | null>(null);
  const seguir = useRef(true); // rolar sozinho enquanto o autor estiver no fim da conversa

  // lista nova do servidor (apagou, trocou de conversa): substitui a local
  if (conversas !== listaBase) { setListaBase(conversas); setLista(conversas); }

  const titulo = lista.find((c) => c.id === conversa)?.titulo || (msgs.length ? "Conversa" : "Nova conversa");

  const irParaOFim = useCallback((suave = true) => {
    const el = rolagem.current;
    if (!el) return;
    const calmo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: suave && !calmo ? "smooth" : "instant" });
  }, []);

  useLayoutEffect(() => { irParaOFim(false); }, [irParaOFim]);
  useEffect(() => { if (seguir.current) irParaOFim(); }, [msgs, pendente, irParaOFim]);

  function aoRolar() {
    const el = rolagem.current!;
    const perto = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
    seguir.current = perto;
    setNoFim(perto);
  }

  // caixa de texto cresce com o conteúdo (até ~8 linhas)
  useLayoutEffect(() => {
    const el = caixa.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [texto]);

  async function enviar(mensagem: string) {
    mensagem = mensagem.trim();
    if (!mensagem || pendente) return;
    setMsgs((m) => [...m, { de: "eu", texto: mensagem }]);
    setTexto("");
    seguir.current = true;
    if (!salva) {
      // a conversa ganha endereço próprio e entra no histórico
      window.history.replaceState(null, "", `/agente?c=${conversa}`);
      const agora = new Date().toISOString();
      setLista((l) => [{ id: conversa, titulo: tituloDe(mensagem), mensagens: 1, criadaEm: agora, atualizadaEm: agora }, ...l]);
      setSalva(true);
    } else {
      setLista((l) => {
        const atual = l.find((c) => c.id === conversa);
        return atual ? [{ ...atual, atualizadaEm: new Date().toISOString() }, ...l.filter((c) => c.id !== conversa)] : l;
      });
    }
    const ctrl = new AbortController();
    parar.current = ctrl;
    setPendente({ desde: Date.now(), etapa: null });
    try {
      const r = await fetch("/api/agente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversa, mensagem }),
        signal: ctrl.signal,
      });
      if (r.status === 401) { router.push("/login"); return; }
      if (!r.ok || !r.body) {
        const d = await r.json().catch(() => ({}));
        setMsgs((m) => [...m, { de: "agente", texto: d.erro ?? "O assistente não respondeu.", erro: true }]);
        return;
      }
      // resposta em linhas JSON: etapas (ferramentas em uso) e, no fim, a resposta
      const leitor = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let resto = "", terminou = false;
      for (;;) {
        const { value, done } = await leitor.read();
        if (done) break;
        resto += value;
        const linhas = resto.split("\n");
        resto = linhas.pop() ?? "";
        for (const l of linhas.filter(Boolean)) {
          const d = JSON.parse(l);
          if (d.etapa) setPendente((p) => p && { ...p, etapa: nomeFerramenta(d.etapa.ferramentas.at(-1), 0) });
          else if (d.fim) { terminou = true; setMsgs((m) => [...m, { de: "agente", texto: d.fim.resposta, imagens: d.fim.imagens, ferramentas: d.fim.ferramentas }]); }
          else if (d.erro) { terminou = true; setMsgs((m) => [...m, { de: "agente", texto: d.erro, erro: true }]); }
        }
      }
      if (!terminou) setMsgs((m) => [...m, { de: "agente", texto: "A resposta foi interrompida no meio. Tente de novo.", erro: true }]);
    } catch (e) {
      const parou = e instanceof DOMException && e.name === "AbortError";
      setMsgs((m) => [...m, parou
        ? { de: "agente", texto: "Você parou a resposta. Se algum pedido já tinha ido para a fila, ele continua lá.", parada: true }
        : { de: "agente", texto: "Não consegui falar com o servidor. Confira a internet e tente de novo.", erro: true }]);
    } finally {
      parar.current = null;
      setPendente(null);
      caixa.current?.focus({ preventScroll: true });
    }
  }

  function nova() {
    parar.current?.abort();
    setConversa(novoId());
    setSalva(false);
    setMsgs([]);
    setTexto("");
    window.history.replaceState(null, "", "/agente");
    setTimeout(() => caixa.current?.focus(), 0);
  }

  const ultimaPergunta = [...msgs].reverse().find((m) => m.de === "eu")?.texto;

  const lateral = (fechar?: () => void) => (
    <ListaConversas conversas={lista} atual={salva ? conversa : null} aoNova={nova} aoEscolher={fechar} />
  );

  return (
    <div className="-mx-4 -mt-5 -mb-28 flex h-[calc(100dvh-7rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] min-w-0 md:-mx-6 md:-my-6 md:h-[calc(100dvh-3.5rem-env(safe-area-inset-top))]">
      {/* histórico: barra lateral no computador */}
      <aside className="hidden w-72 shrink-0 flex-col border-r bg-muted/30 md:flex" aria-label="Histórico de conversas">
        {lateral()}
      </aside>

      {/* histórico: gaveta no celular */}
      <Gaveta open={gaveta} onOpenChange={setGaveta}>
        <GavetaConteudo aria-label="Histórico de conversas">
          <div className="flex items-center justify-between border-b px-3 py-2">
            <GavetaTitulo className="font-heading text-lg font-bold">Conversas</GavetaTitulo>
            <GavetaFechar render={<Button variant="ghost" size="sm" className="h-11" />}>Fechar</GavetaFechar>
          </div>
          {lateral(() => setGaveta(false))}
        </GavetaConteudo>
      </Gaveta>

      <section className="relative flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-1 border-b px-2 py-1.5 md:px-4">
          <Button variant="ghost" size="icon" className="size-11 md:hidden" aria-label="Abrir histórico de conversas" onClick={() => setGaveta(true)}>
            <Menu className="size-5" />
          </Button>
          <h1 className="min-w-0 flex-1 truncate px-1 text-sm font-medium md:text-base">{titulo}</h1>
          <Button variant="ghost" size="icon" className="size-11 md:hidden" aria-label="Nova conversa" onClick={nova}>
            <MessageSquarePlus className="size-5" />
          </Button>
        </div>

        <div ref={rolagem} onScroll={aoRolar} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div
            role="log" aria-live="polite" aria-relevant="additions" aria-busy={pendente !== null} aria-label="Conversa com o assistente"
            className="mx-auto grid w-full max-w-3xl gap-7 px-4 py-6 md:px-6"
          >
            {msgs.length === 0 && (
              <div className="grid gap-6 pt-6 md:pt-14">
                <div className="grid gap-2 text-center">
                  <Sparkles className="mx-auto size-8 text-primary" aria-hidden />
                  <h2 className="font-heading text-2xl font-bold md:text-3xl">Como posso ajudar hoje?</h2>
                  <p className="text-sm text-muted-foreground">Peça textos, artes e mudanças no calendário. A aprovação continua sendo sua.</p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {SUGESTOES.map((s) => (
                    <button
                      key={s.titulo} onClick={() => enviar(s.texto)}
                      className="min-h-11 rounded-xl border bg-card p-3 text-left text-sm transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      <span className="block font-medium">{s.titulo}</span>
                      <span className="block text-muted-foreground">{s.texto}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {msgs.map((m, i) => m.de === "eu" ? (
              <div key={i} className="flex justify-end">
                <p className="max-w-[85%] rounded-3xl rounded-br-lg bg-secondary px-4 py-2.5 whitespace-pre-wrap break-words text-secondary-foreground">
                  <span className="sr-only">Você: </span>{m.texto}
                </p>
              </div>
            ) : (
              <article key={i} className="group grid min-w-0 gap-2" aria-label="Resposta do assistente">
                {!!m.ferramentas?.length && (
                  <ul className="flex flex-wrap gap-1.5" aria-label="O que o assistente fez">
                    {[...new Set(m.ferramentas)].map((f) => (
                      <li key={f} className="rounded-full border bg-muted/50 px-2.5 py-0.5 text-xs text-muted-foreground">{nomeFerramenta(f, 1)}</li>
                    ))}
                  </ul>
                )}
                {m.erro ? (
                  <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-destructive">
                    <p>{m.texto}</p>
                    {i === msgs.length - 1 && ultimaPergunta && (
                      <Button variant="outline" size="sm" className="mt-2 h-11 md:h-8" onClick={() => enviar(ultimaPergunta)} disabled={pendente !== null}>
                        <RotateCcw /> Tentar de novo
                      </Button>
                    )}
                  </div>
                ) : m.parada ? (
                  <p className="text-sm text-muted-foreground italic">{m.texto}</p>
                ) : (
                  <Markdown texto={m.texto} />
                )}
                {!!m.imagens?.length && (
                  <div className="grid grid-cols-3 gap-2 sm:max-w-md">
                    {m.imagens.map((src) => (
                      <a key={src} href={src} target="_blank" rel="noreferrer" className="rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={src} alt="Arte gerada" className="aspect-[4/5] w-full rounded-md border object-cover" />
                      </a>
                    ))}
                  </div>
                )}
                {!m.erro && !m.parada && (
                  <div className="-ml-2 flex md:opacity-60 md:transition-opacity md:group-hover:opacity-100 md:focus-within:opacity-100">
                    <BotaoCopiar texto={m.texto} />
                  </div>
                )}
              </article>
            ))}

            {pendente && <Pensando etapa={pendente.etapa} desde={pendente.desde} />}
          </div>
        </div>

        {!noFim && (
          <Button
            variant="outline" size="icon" aria-label="Ir para o fim da conversa"
            className="absolute bottom-28 left-1/2 z-10 size-11 -translate-x-1/2 rounded-full bg-background shadow-md md:size-10"
            onClick={() => { seguir.current = true; irParaOFim(); }}
          >
            <ArrowDown className="size-5" />
          </Button>
        )}

        <form className="mx-auto w-full max-w-3xl px-3 pt-1 pb-3 md:px-6 md:pb-4" onSubmit={(e) => { e.preventDefault(); enviar(texto); }}>
          <div className="rounded-3xl border bg-card shadow-sm transition-shadow focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30">
            <textarea
              ref={caixa}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => {
                // Enter envia e Shift+Enter quebra a linha (no celular, o Enter do teclado quebra a linha e o botão envia)
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                  e.preventDefault();
                  enviar(texto);
                }
              }}
              placeholder="Escreva para o assistente…"
              aria-label="Mensagem para o assistente"
              rows={1}
              maxLength={4000}
              enterKeyHint="send"
              className="block max-h-56 min-h-12 w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-base outline-none placeholder:text-muted-foreground md:text-sm"
            />
            <div className="flex items-center justify-between gap-2 px-2 pb-2">
              <span className="hidden pl-2 text-xs text-muted-foreground md:block">Enter envia · Shift+Enter quebra a linha</span>
              <span className="md:hidden" />
              {pendente ? (
                <Button type="button" size="icon" className="size-11 rounded-full md:size-9" aria-label="Parar a resposta" onClick={() => parar.current?.abort()}>
                  <Square className="size-4 fill-current" />
                </Button>
              ) : (
                <Button type="submit" size="icon" className="size-11 rounded-full md:size-9" aria-label="Enviar" disabled={!texto.trim()}>
                  <ArrowUp className="size-5" />
                </Button>
              )}
            </div>
          </div>
          <p className="mt-1.5 text-center text-[11px] text-muted-foreground">O assistente pode errar. Confira citações e datas antes de aprovar.</p>
        </form>
      </section>
    </div>
  );
}
