"use client";

import { Download, ImageOff, TriangleAlert } from "lucide-react";
import type { Arte, Detalhe, Slide } from "@/lib/server/conteudo";

const TIPO_SLIDE: Record<string, string> = { capa: "Capa", texto: "Texto", citacao: "Citação", final: "Final" };
const dois = (n: number) => String(n).padStart(2, "0");

type Item = { numero: number; slide: Slide | null; arte: Arte | null };

/**
 * Junta cada slide do texto com a arte dele: com um slide só, a arte é post.png; com vários, 01.png, 02.png…
 * (é assim que ferramentas/gerar_posts.py grava). Devolve também o que falta e o que sobrou.
 */
export function montarGaleria(post: Pick<Detalhe, "slides" | "artes">) {
  const nomes = post.slides.length > 1 ? post.slides.map((_, i) => `${dois(i + 1)}.png`) : post.slides.length ? ["post.png"] : [];
  const itens: Item[] = post.slides.map((slide, i) => ({ numero: i + 1, slide, arte: post.artes.find((a) => a.nome === nomes[i]) ?? null }));
  const sobras = post.artes.filter((a) => !nomes.includes(a.nome));
  // sem texto ainda (ou texto sem slides): mostra as artes que existirem, na ordem dos arquivos
  if (!post.slides.length) sobras.forEach((arte, i) => itens.push({ numero: i + 1, slide: null, arte }));
  return { itens, faltam: itens.filter((i) => !i.arte).map((i) => i.numero), sobras: post.slides.length ? sobras : [] };
}

/** Texto principal do slide, sem os asteriscos de destaque. */
function resumoSlide(s: Slide) {
  return (s.titulo || s.texto || s.corpo || "").replace(/\*/g, "").replace(/\s+/g, " ").trim();
}

export function GaleriaArtes({ post, aguardando }: { post: Detalhe; aguardando: boolean }) {
  const { itens, faltam, sobras } = montarGaleria(post);
  const total = itens.length;
  if (!total) return <p className="text-sm text-muted-foreground">Ainda sem arte. Gere o texto primeiro; a arte vem junto.</p>;

  return (
    <div className="grid gap-3">
      {faltam.length > 0 && !aguardando && (
        <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          {faltam.length === total
            ? "As artes ainda não foram geradas. Toque em Gerar arte."
            : `Falta${faltam.length > 1 ? "m as artes" : " a arte"} ${faltam.join(", ").replace(/, (\d+)$/, " e $1")} de ${total}. Toque em Gerar arte para refazer todas.`}
        </p>
      )}
      {post.formato === "carrossel" && post.slides.length === 1 && (
        <p className="text-sm text-muted-foreground">Este carrossel tem só 1 slide: no Instagram ele sai como post de arte única. Para ter mais artes, gere outra versão do texto.</p>
      )}
      {post.formato === "post" && post.slides.length > 1 && (
        <p className="text-sm text-muted-foreground">Este post tem {post.slides.length} slides: no Instagram ele sai como carrossel.</p>
      )}
      {total > 1 && <p className="text-xs text-muted-foreground sm:hidden">Arraste para o lado para ver as {total} artes, na ordem do Instagram.</p>}

      <ol className="sem-barra -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0"
        aria-label={total > 1 ? `As ${total} artes do carrossel, em ordem` : "Arte do post"}>
        {itens.map(({ numero, slide, arte }) => (
          <li key={numero} className="grid w-[78%] shrink-0 snap-center content-start gap-1.5 sm:w-auto">
            <figure className="group relative overflow-hidden rounded-lg border">
              {arte ? (
                <a href={arte.src} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={arte.src} alt={`Arte ${numero} de ${total}: ${slide ? resumoSlide(slide) : post.tema}`} className="aspect-[4/5] w-full object-cover" loading="lazy" />
                </a>
              ) : (
                <div className="flex aspect-[4/5] w-full flex-col items-center justify-center gap-2 bg-muted p-4 text-center text-sm text-muted-foreground">
                  <ImageOff className="size-8" aria-hidden="true" />
                  {aguardando ? "Sendo gerada…" : "Arte ainda não gerada"}
                </div>
              )}
              {total > 1 && (
                <span className="absolute top-1.5 left-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-xs font-semibold text-white">{numero}/{total}</span>
              )}
              {arte && (
                <a
                  href={arte.src}
                  download={`${post.data}_${dois(numero)}.png`}
                  className="absolute right-1.5 bottom-1.5 rounded-md bg-black/60 p-2 text-white sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100 sm:focus:opacity-100"
                  aria-label={`Baixar arte ${numero}`}
                >
                  <Download className="size-4" />
                </a>
              )}
            </figure>
            {slide && total > 1 && (
              <div className="grid gap-0.5 text-xs leading-snug">
                <span className="font-medium">{TIPO_SLIDE[slide.tipo] ?? slide.tipo}</span>
                <span className="line-clamp-2 text-muted-foreground">{resumoSlide(slide)}</span>
              </div>
            )}
          </li>
        ))}
      </ol>

      {sobras.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Há {sobras.length === 1 ? "1 arte a mais" : `${sobras.length} artes a mais`} ({sobras.map((a) => a.nome).join(", ")}), de uma versão anterior do texto.{" "}
          {sobras.length === 1 ? "Ela não entra no post; gerar a arte de novo a remove." : "Elas não entram no post; gerar a arte de novo as remove."}
        </p>
      )}
    </div>
  );
}
