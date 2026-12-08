"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Bell, BellOff, BellRing, CheckCheck, CircleAlert, CircleCheck, LoaderCircle, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

type Aviso = { id: number; tipo: string; ok: boolean; titulo: string; corpo: string; url: string; criadoEm: string; lido: boolean };
type Estado = { avisos: Aviso[]; naoLidos: number; chavePublica: string | null };

const FUSO = "America/Recife";
const INTERVALO = 60_000;

function quando(iso: string) {
  const d = new Date(iso);
  const min = Math.round((Date.now() - d.getTime()) / 60_000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const dia = (x: Date) => x.toLocaleDateString("sv-SE", { timeZone: FUSO });
  const hora = d.toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });
  if (dia(d) === dia(new Date())) return `hoje, ${hora}`;
  return `${d.toLocaleDateString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit" })}, ${hora}`;
}

async function api(corpo?: unknown): Promise<Response> {
  return fetch("/api/avisos", corpo
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) }
    : { cache: "no-store" });
}

// ------------------------------------------------------------------ Web Push no aparelho
const base64ParaBytes = (b64: string) => {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

type SituacaoPush = "carregando" | "sem-suporte" | "instalar" | "sem-chaves" | "bloqueado" | "desligado" | "ligado";

function nomeAparelho() {
  const ua = navigator.userAgent;
  const so = /iPhone|iPad/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : "Aparelho";
  const nav = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "navegador";
  return `${so} · ${nav}`;
}

/** Liga e desliga os avisos neste aparelho. Serve no sino e na tela Perfil. */
export function useAvisosNoAparelho(chavePublica: string | null) {
  const [situacao, setSituacao] = useState<SituacaoPush>("carregando");
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const instalado = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        if (vivo) setSituacao(ios && !instalado ? "instalar" : "sem-suporte");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => null);
      const sub = await reg?.pushManager.getSubscription().catch(() => null);
      if (!vivo) return;
      if (!chavePublica) setSituacao("sem-chaves");
      else if (Notification.permission === "denied") setSituacao("bloqueado");
      else setSituacao(sub ? "ligado" : "desligado");
    })();
    return () => { vivo = false; };
  }, [chavePublica]);

  const ligar = useCallback(async () => {
    if (!chavePublica) return;
    setOcupado(true);
    try {
      const permissao = await Notification.requestPermission();
      if (permissao !== "granted") { setSituacao(permissao === "denied" ? "bloqueado" : "desligado"); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription())
        ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ParaBytes(chavePublica) }));
      const r = await api({ acao: "inscrever", inscricao: sub.toJSON(), aparelho: nomeAparelho() });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro ?? "Não consegui salvar a inscrição.");
      setSituacao("ligado");
      toast.success("Avisos ligados neste aparelho.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não consegui ligar os avisos.");
    } finally {
      setOcupado(false);
    }
  }, [chavePublica]);

  const desligar = useCallback(async () => {
    setOcupado(true);
    try {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) { await api({ acao: "cancelar", endpoint: sub.endpoint }); await sub.unsubscribe(); }
      setSituacao("desligado");
      toast.success("Avisos desligados neste aparelho.");
    } finally {
      setOcupado(false);
    }
  }, []);

  const testar = useCallback(async () => {
    setOcupado(true);
    try {
      const r = await api({ acao: "teste" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) toast.error(d.erro ?? "O teste falhou.");
      else toast.success("Aviso de teste enviado. Deve chegar em alguns segundos.");
    } finally {
      setOcupado(false);
    }
  }, []);

  return { situacao, ocupado, ligar, desligar, testar };
}

/** Bloco "Avisos neste aparelho": botão grande para ligar no celular, com as explicações de cada caso. */
export function AtivarAvisos({ chavePublica, compacto = false }: { chavePublica: string | null; compacto?: boolean }) {
  const { situacao, ocupado, ligar, desligar, testar } = useAvisosNoAparelho(chavePublica);
  const texto: Record<SituacaoPush, string> = {
    carregando: "Conferindo este aparelho…",
    "sem-suporte": "Este navegador não recebe avisos. No celular, use o Chrome (Android) ou o painel instalado na tela inicial (iPhone).",
    instalar: "No iPhone, os avisos só funcionam com o painel na tela inicial: toque em Compartilhar → Adicionar à Tela de Início, abra o painel por lá e ative aqui.",
    "sem-chaves": "Os avisos no celular ainda não foram configurados no servidor (chaves VAPID). Os avisos continuam aparecendo neste sino.",
    bloqueado: "As notificações estão bloqueadas para o painel neste navegador. Libere nas configurações do site e tente de novo.",
    desligado: "Receba no celular quando um vídeo, uma arte ou um texto ficar pronto, e quando um post sair (ou falhar) no Instagram.",
    ligado: "Avisos ligados neste aparelho.",
  };
  return (
    <div className={cn("grid gap-2", compacto ? "text-xs" : "text-sm")}>
      <p className="text-muted-foreground">{texto[situacao]}</p>
      <div className="flex flex-wrap gap-2">
        {situacao === "desligado" && (
          <Button onClick={ligar} disabled={ocupado} className="h-11 sm:h-9">
            {ocupado ? <LoaderCircle className="animate-spin" /> : <BellRing />} Ativar avisos neste aparelho
          </Button>
        )}
        {situacao === "ligado" && (
          <>
            <Button variant="outline" onClick={testar} disabled={ocupado} className="h-11 sm:h-9">
              {ocupado ? <LoaderCircle className="animate-spin" /> : <Send />} Enviar teste
            </Button>
            <Button variant="ghost" onClick={desligar} disabled={ocupado} className="h-11 text-muted-foreground sm:h-9">
              <BellOff /> Desligar
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ sino
/** Sino no cabeçalho: lista dos avisos recentes, contador de não lidos e toast quando chega um novo. */
export function Sino() {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [aberto, setAberto] = useState(false);
  const maiorId = useRef<number | null>(null);

  const carregar = useCallback(async () => {
    const r = await api().catch(() => null);
    if (!r?.ok) return;
    const d = (await r.json()) as Estado;
    const topo = d.avisos[0]?.id ?? 0;
    // avisos que chegaram desde a última olhada (e não na primeira carga) viram um toast
    if (maiorId.current !== null) {
      for (const a of d.avisos.filter((x) => x.id > maiorId.current! && !x.lido).reverse()) {
        (a.ok ? toast.success : toast.error)(a.titulo, { description: a.corpo || undefined, action: { label: "Abrir", onClick: () => { window.location.href = a.url; } } });
      }
    }
    maiorId.current = Math.max(maiorId.current ?? 0, topo);
    setEstado(d);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- primeira carga dos avisos
    carregar();
    const t = setInterval(() => { if (document.visibilityState === "visible") carregar(); }, INTERVALO);
    const aoVoltar = () => { if (document.visibilityState === "visible") carregar(); };
    const doSw = (e: MessageEvent) => { if (e.data?.tipo === "aviso") carregar(); };
    document.addEventListener("visibilitychange", aoVoltar);
    navigator.serviceWorker?.addEventListener("message", doSw);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", aoVoltar);
      navigator.serviceWorker?.removeEventListener("message", doSw);
    };
  }, [carregar]);

  async function marcar(ids: number[] | "todos") {
    setEstado((e) => e && {
      ...e,
      naoLidos: ids === "todos" ? 0 : Math.max(0, e.naoLidos - e.avisos.filter((a) => ids.includes(a.id) && !a.lido).length),
      avisos: e.avisos.map((a) => (ids === "todos" || ids.includes(a.id) ? { ...a, lido: true } : a)),
    });
    await api({ acao: "lidos", ids }).catch(() => {});
  }

  const n = estado?.naoLidos ?? 0;
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger
        className="relative grid size-11 place-items-center rounded-full text-[#F4F1E8] outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-[#B9D532] md:size-9"
        aria-label={n ? `Avisos: ${n} não ${n === 1 ? "lido" : "lidos"}` : "Avisos"}
      >
        <Bell className="size-5" />
        {n > 0 && (
          <span aria-hidden className="absolute top-1 right-1 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-[#B9D532] px-1 text-[10px] leading-none font-bold text-[#063A23] md:top-0 md:right-0">
            {n > 9 ? "9+" : n}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent className="p-0">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
          <PopoverTitle className="font-heading text-base font-bold">Avisos</PopoverTitle>
          {n > 0 && (
            <Button variant="ghost" size="sm" className="h-9 text-xs" onClick={() => marcar("todos")}>
              <CheckCheck /> Marcar como lidos
            </Button>
          )}
        </div>
        {!estado ? (
          <div className="grid place-items-center p-6"><LoaderCircle className="size-5 animate-spin text-muted-foreground" /></div>
        ) : estado.avisos.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Nenhum aviso ainda. Quando um vídeo, arte ou publicação ficar pronto, aparece aqui.</p>
        ) : (
          <ul className="max-h-[50svh] divide-y overflow-y-auto">
            {estado.avisos.map((a) => (
              <li key={a.id}>
                <Link
                  href={a.url}
                  onClick={() => { setAberto(false); if (!a.lido) marcar([a.id]); }}
                  className={cn("flex gap-3 px-4 py-3 outline-none transition-colors hover:bg-muted focus-visible:bg-muted", !a.lido && "bg-primary/5")}
                >
                  {a.ok ? <CircleCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-label="Concluído" />
                    : <CircleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-label="Falhou" />}
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-sm", !a.lido && "font-semibold")}>{a.titulo}</span>
                    {a.corpo && <span className="block truncate text-xs text-muted-foreground">{a.corpo}</span>}
                    <span className="block text-[11px] text-muted-foreground">{quando(a.criadoEm)}</span>
                  </span>
                  {!a.lido && <span className="mt-2 size-2 shrink-0 rounded-full bg-primary" aria-label="Não lido" />}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {estado && (
          <div className="border-t bg-muted/40 px-4 py-3">
            <AtivarAvisos chavePublica={estado.chavePublica} compacto />
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
