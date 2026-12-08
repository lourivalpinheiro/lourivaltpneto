"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Bot, History, LoaderCircle, MessageSquarePlus, SendHorizontal, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type Msg = { de: "eu" | "agente"; texto: string; imagens?: string[]; ferramentas?: string[]; erro?: boolean };

const SUGESTOES = [
  "O que tenho para revisar nesta semana?",
  "Gere o texto do post da próxima terça com um tom mais evangelístico.",
  "No carrossel de 17/12, deixe o título da capa mais curto e gere a arte de novo.",
  "Crie um post para o próximo sábado convidando para a reunião da UMP, com base em Sl 133.1.",
];

const novoId = () => crypto.randomUUID();

/** Conversa com o assistente. O histórico fica no banco; o endereço (/agente?c=…) diz qual conversa está aberta. */
export function Chat({ conversaSalva, inicial }: { conversaSalva: string | null; inicial: Msg[] }) {
  const router = useRouter();
  const [conversa, setConversa] = useState(() => conversaSalva ?? novoId());
  const [msgs, setMsgs] = useState<Msg[]>(inicial);
  const [texto, setTexto] = useState("");
  const [pensando, setPensando] = useState(false);
  const fim = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const calmo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    fim.current?.scrollIntoView({ behavior: msgs.length > inicial.length && !calmo ? "smooth" : "instant" });
  }, [msgs, pensando, inicial.length]);

  async function enviar(mensagem: string) {
    mensagem = mensagem.trim();
    if (!mensagem || pensando) return;
    setMsgs((m) => [...m, { de: "eu", texto: mensagem }]);
    setTexto("");
    // a conversa ganha endereço próprio: dá para voltar a ela depois (tela Conversas)
    if (!window.location.search.includes(conversa)) window.history.replaceState(null, "", `/agente?c=${conversa}`);
    setPensando(true);
    try {
      const r = await fetch("/api/agente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversa, mensagem }),
      });
      if (r.status === 401) { router.push("/login"); return; }
      const d = await r.json();
      setMsgs((m) => [...m, d.erro
        ? { de: "agente", texto: d.erro, erro: true }
        : { de: "agente", texto: d.resposta, imagens: d.imagens, ferramentas: d.ferramentas }]);
    } catch {
      setMsgs((m) => [...m, { de: "agente", texto: "Não consegui falar com o servidor.", erro: true }]);
    } finally {
      setPensando(false);
    }
  }

  function nova() {
    setConversa(novoId());
    setMsgs([]);
    window.history.replaceState(null, "", "/agente");
  }

  return (
    <div className="mx-auto flex h-[calc(100svh-12rem-env(safe-area-inset-bottom))] min-w-0 max-w-3xl flex-col gap-3 md:h-[calc(100svh-7rem)] md:gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-bold md:text-3xl">Assistente</h1>
          <p className="hidden text-sm text-muted-foreground sm:block">Peça textos, artes e mudanças no calendário. A aprovação continua sendo sua.</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="ghost" size="lg" nativeButton={false} render={<Link href="/agente/conversas" />} aria-label="Conversas anteriores">
            <History /><span className="hidden sm:inline">Conversas</span>
          </Button>
          <Button variant="outline" size="lg" onClick={nova} disabled={pensando} aria-label="Nova conversa">
            <MessageSquarePlus /><span className="hidden sm:inline">Nova conversa</span>
          </Button>
        </div>
      </div>

      <Card className="min-h-0 flex-1 overflow-y-auto p-3 md:p-4" role="log" aria-live="polite" aria-label="Conversa com o assistente">
        {msgs.length === 0 && (
          <div className="grid gap-3 py-2 text-center md:py-6">
            <Bot className="mx-auto size-8 text-primary md:size-10" />
            <p className="text-muted-foreground">Experimente:</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {SUGESTOES.map((s) => (
                <button key={s} onClick={() => enviar(s)} className="rounded-lg border p-3 text-left text-sm transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="grid gap-4">
          {msgs.map((m, i) => (
            <div key={i} className={cn("flex", m.de === "eu" ? "justify-end" : "justify-start")}>
              <div className={cn(
                "max-w-[90%] min-w-0 rounded-2xl px-3.5 py-2.5 text-sm break-words md:max-w-[85%] md:px-4",
                m.de === "eu" ? "bg-primary text-primary-foreground" : m.erro ? "bg-destructive/10 text-destructive" : "bg-muted",
              )}>
                {m.de === "agente" ? (
                  <div className="grid gap-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:leading-relaxed [&_ul]:list-disc [&_ul]:pl-5">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.texto}</ReactMarkdown>
                  </div>
                ) : <p className="whitespace-pre-wrap">{m.texto}</p>}
                {!!m.imagens?.length && (
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {m.imagens.map((src) => (
                      <a key={src} href={src} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={src} alt="Arte gerada" className="aspect-[4/5] w-full rounded-md border object-cover" />
                      </a>
                    ))}
                  </div>
                )}
                {!!m.ferramentas?.length && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {m.ferramentas.map((f, j) => (
                      <Badge key={j} variant="outline" className="gap-1 text-[10px]"><Wrench className="size-3" />{f}</Badge>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
          {pensando && (
            <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" /> Trabalhando… (gerar texto e arte pode levar 1 minuto)
            </div>
          )}
          <div ref={fim} />
        </div>
      </Card>

      <form
        className="flex items-end gap-2"
        onSubmit={(e) => { e.preventDefault(); enviar(texto); }}
      >
        <Textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(pointer: fine)").matches) { e.preventDefault(); enviar(texto); } }}
          placeholder="Escreva sua mensagem…"
          aria-label="Mensagem para o assistente"
          rows={2}
          className="max-h-40 min-h-12 resize-none text-base md:text-sm"
          disabled={pensando}
        />
        <Button type="submit" size="icon-lg" disabled={pensando || !texto.trim()} aria-label="Enviar">
          <SendHorizontal />
        </Button>
      </form>
    </div>
  );
}
