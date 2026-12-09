"""Rotina de terça, quinta e domingo.

1. Para cada entrada do calendário nos próximos 14 dias que ainda não tem texto,
   gera o conteúdo com IA (Gemini/Groq) (status "rascunho").
2. Gera as artes (PNG) dos próximos 7 dias que ainda não têm arte ou cujo texto mudou.
3. Atualiza o arquivo pauta.md na raiz com o que vem por aí e o que precisa de revisão.

Uso:
    python ferramentas/rotina.py                      # o que o agendamento roda
    python ferramentas/rotina.py --ate 2027-12-31     # gerar textos de todo o ano de uma vez
    python ferramentas/rotina.py --data 2027-01-05    # só uma data (refaz se usar --refazer)
    python ferramentas/rotina.py --sem-groq           # só mostra o que faria

Para aprovar um post: abra o conteudo.json e troque "status": "rascunho" por "aprovado".
"""
import argparse
import csv
import json
import os
import re
import sys
import traceback
import unicodedata
from datetime import date, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import assinatura  # noqa: E402
import gerar_posts  # noqa: E402
import gerar_video  # noqa: E402
import gerar_texto  # noqa: E402
import llm  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
LOG = RAIZ / "logs" / "rotina.log"


def log(msg: str) -> None:
    linha = f"{datetime.now():%Y-%m-%d %H:%M:%S}  {msg}"
    print(linha)
    LOG.parent.mkdir(exist_ok=True)
    with LOG.open("a", encoding="utf-8") as f:
        f.write(linha + "\n")


def calendario() -> list[dict]:
    linhas = []
    for arq in sorted((RAIZ / "calendario").glob("*.csv")):
        with arq.open(encoding="utf-8-sig", newline="") as f:
            linhas += list(csv.DictReader(f, delimiter=";"))
    return sorted(linhas, key=lambda l: l["data"])


def slug(texto: str) -> str:
    t = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")[:40].rstrip("-")


def pasta_de(e: dict, criar: bool) -> Path | None:
    base = RAIZ / ("reels" if e["formato"] == "reels" else "posts")
    achadas = sorted(base.glob(f"{e['data']}_*"))
    if achadas:
        return achadas[0]
    if not criar:
        return None
    p = base / f"{e['data']}_{slug(e['tema'])}"
    p.mkdir(parents=True)
    return p


def tem_texto(p: Path | None, formato: str) -> bool:
    return bool(p) and (p / ("roteiro.md" if formato == "reels" else "conteudo.json")).exists()


def exemplo() -> dict | None:
    arq = next((RAIZ / "posts").glob("_arquivo/2026-12-10_*/conteudo.json"), None)
    if not arq:
        return None
    d = json.loads(arq.read_text(encoding="utf-8"))
    return {"slides": d["slides"]}


def para_voce_md(pv: dict | None) -> str:
    """Explicação para o autor no roteiro dos reels (não é publicada)."""
    if not pv:
        return ""
    perguntas = "\n".join(f"- **{q.get('pergunta', '')}** {q.get('resposta', '')}" for q in pv.get("perguntas", []))
    return (f"\n## Para você (não é publicado)\n\n{pv.get('resumo', '')}\n\n**Se perguntarem:**\n\n{perguntas}\n\n"
            f"**Até onde ir:** {pv.get('pastor', '')}\n")


def escrever(p: Path, e: dict, d: dict) -> None:
    (p / "legenda.txt").write_text(d["legenda"].strip() + "\n", encoding="utf-8")
    meta = {"data": e["data"], "formato": e["formato"], "serie": e["serie"], "tema": e["tema"],
            "base": e["base"], "ocasiao_ipb": e["ocasiao_ipb"], "status": "rascunho",
            "gerado_por": d.get("modelo", "ia"), "verificar": d.get("verificar", []),
            "para_voce": d.get("para_voce")}  # explicação só para o autor (não é publicada)
    if e["formato"] == "reels":
        verif = "\n".join(f"- [ ] {v}" for v in meta["verificar"]) or "- (nada)"
        (p / "roteiro.md").write_text(
            f"<!-- status: rascunho · gerado por {meta['gerado_por']} -->\n\n{d['roteiro_md'].strip()}\n\n"
            f"## Conferir antes de gravar\n\n{verif}\n" + para_voce_md(meta["para_voce"]), encoding="utf-8")
    elif e["formato"] == "animacao":
        meta.update(titulo=d["titulo"], etiqueta=d.get("etiqueta", ""), cenas=d["cenas"])
        # o ajuste de fundo musical é gosto do autor, não do texto: sobrevive ao texto refeito (a voz, não:
        # uma gravação só vale para o texto que foi gravado)
        try:
            antigo = json.loads((p / "conteudo.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            antigo = {}
        if "trilha" in antigo:
            meta["trilha"] = antigo["trilha"]
        (p / "conteudo.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    else:
        meta["slides"] = d["slides"]
        (p / "conteudo.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")


def precisa_arte(p: Path) -> bool:
    """Refaz só quando o que aparece na arte/vídeo mudou (aprovar ou editar a legenda não conta)."""
    cj = p / "conteudo.json"
    if not cj.exists():
        return False
    animacao = json.loads(cj.read_text(encoding="utf-8")).get("formato") == "animacao"
    pronto = (p / "video.mp4").exists() if animacao else any(p.glob("*.png"))
    if pronto and not (p / ".html" / "assinatura.txt").exists():
        assinatura.marcar(p)  # arte feita antes desta regra: considera em dia
    return not pronto or not assinatura.em_dia(p)


def status_de(p: Path | None, formato: str) -> str:
    if not p:
        return "sem texto"
    if formato == "reels":
        arq = p / "roteiro.md"
        if not arq.exists():
            return "sem texto"
        m = re.search(r"status:\s*(\w+)", arq.read_text(encoding="utf-8")[:200])
        return m.group(1) if m else "rascunho"
    cj = p / "conteudo.json"
    return json.loads(cj.read_text(encoding="utf-8")).get("status", "rascunho") if cj.exists() else "sem texto"


def pauta(entradas: list[dict], hoje: date) -> None:
    fim = hoje + timedelta(days=14)
    out = [f"# Pauta — atualizada em {datetime.now():%d/%m/%Y %H:%M}", "",
           "Para aprovar: no `conteudo.json` troque `\"status\": \"rascunho\"` por `\"aprovado\"` "
           "(no reels, a primeira linha do `roteiro.md`).", "",
           "| Data | Formato | Tema | Status | Pasta |", "|---|---|---|---|---|"]
    pendencias = []
    for e in entradas:
        dt = date.fromisoformat(e["data"])
        if not (hoje <= dt <= fim):
            continue
        p = pasta_de(e, criar=False)
        st = "story (fazer no app)" if e["formato"] == "story" else status_de(p, e["formato"])
        link = f"[{p.relative_to(RAIZ).as_posix()}]({p.relative_to(RAIZ).as_posix()})" if p else "—"
        out.append(f"| {e['dia']} {dt:%d/%m} | {e['formato']} | {e['tema']} | {st} | {link} |")
        cj = p / "conteudo.json" if p else None
        if cj and cj.exists():
            d = json.loads(cj.read_text(encoding="utf-8"))
            if d.get("status", "rascunho") == "rascunho" and d.get("verificar"):
                pendencias.append(f"**{dt:%d/%m} — {e['tema']}**")
                pendencias += [f"- [ ] {v}" for v in d["verificar"]]
    if pendencias:
        out += ["", "## Conferir antes de publicar", ""] + pendencias
    (RAIZ / "pauta.md").write_text("\n".join(out) + "\n", encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dias-texto", type=int, default=14)
    ap.add_argument("--dias-arte", type=int, default=7)
    ap.add_argument("--ate", help="gerar textos até esta data (AAAA-MM-DD)")
    ap.add_argument("--data", help="processar só esta data")
    ap.add_argument("--refazer", action="store_true", help="gera de novo mesmo se já existir")
    ap.add_argument("--instrucoes", default="", help="orientações extras para a IA")
    ap.add_argument("--sem-groq", "--sem-ia", dest="sem_groq", action="store_true")
    ap.add_argument("--hoje", help=argparse.SUPPRESS)
    a = ap.parse_args()

    llm.carregar_env()
    if os.environ.get("EXECUTOR", "").strip().lower() == "nuvem" and os.environ.get("GITHUB_ACTIONS") != "true":
        log("rotina: quem roda agora é o GitHub Actions (EXECUTOR=nuvem no .env); nada a fazer no PC")
        return
    hoje = date.fromisoformat(a.hoje) if a.hoje else date.today()
    lim_texto = date.fromisoformat(a.ate) if a.ate else hoje + timedelta(days=a.dias_texto)
    lim_arte = hoje + timedelta(days=a.dias_arte)
    entradas = calendario()
    if a.data:
        alvo = [e for e in entradas if e["data"] == a.data]
        if not alvo:  # sem isto o pedido terminaria "feito" sem ter feito nada
            log(f"{a.data} ERRO: a data não está na planilha do calendário (a mudança de calendário ainda não chegou?)")
            sys.exit(1)
    else:
        alvo = [e for e in entradas if hoje <= date.fromisoformat(e["data"]) <= lim_texto]
    log(f"rotina: {len(alvo)} entradas entre {hoje} e {a.data or lim_texto}")
    ex = exemplo()
    erros = 0

    for e in alvo:
        if e["formato"] == "story":
            continue
        dt = date.fromisoformat(e["data"])
        p = pasta_de(e, criar=False)
        try:
            if a.refazer and p and status_de(p, e["formato"]) != "rascunho":
                log(f"{e['data']} pulado: status '{status_de(p, e['formato'])}' não é rascunho")
            elif a.refazer or not tem_texto(p, e["formato"]):
                if a.sem_groq:
                    log(f"{e['data']} geraria texto: {e['formato']} — {e['tema']}")
                    continue
                log(f"{e['data']} gerando texto com IA: {e['formato']} — {e['tema']}")
                d = gerar_texto.gerar(e, ex, a.instrucoes, log=log)
                p = pasta_de(e, criar=True)
                escrever(p, e, d)
            if e["formato"] != "reels" and p and (a.data or dt <= lim_arte) and precisa_arte(p):
                if a.sem_groq:
                    log(f"{e['data']} geraria arte em {p.name}")
                    continue
                if e["formato"] == "animacao" and os.environ.get("VIDEO_ONDE", "nuvem").strip().lower() != "pc":
                    # o GitHub Actions faz o vídeo (painel/scripts/nuvem.mjs --varrer); VIDEO_ONDE=pc no .env volta a gerar aqui
                    log(f"{e['data']} vídeo fica com a nuvem (GitHub Actions)")
                elif e["formato"] == "animacao":
                    gerar_video.gerar(p, log=log)
                    log(f"{e['data']} vídeo gerado em {p.relative_to(RAIZ)}")
                else:
                    gerar_posts.gerar(p)
                    log(f"{e['data']} arte gerada em {p.relative_to(RAIZ)}")
        except Exception as ex_:  # segue para as próximas datas
            erros += 1
            log(f"{e['data']} ERRO: {ex_}")
            LOG.open("a", encoding="utf-8").write(traceback.format_exc())

    pauta(entradas, hoje)
    log(f"pauta.md atualizada · {erros} erro(s)")
    sys.exit(1 if erros else 0)


if __name__ == "__main__":
    main()
