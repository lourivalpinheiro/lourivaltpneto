"""Gera as artes (PNG 1080x1350) a partir de posts/<pasta>/conteudo.json.

Uso:
    python ferramentas/gerar_posts.py posts/2026-12-15_verbo-se-fez-carne
    python ferramentas/gerar_posts.py --todos
    python ferramentas/gerar_posts.py --amostra pasta_saida [--layout faixa] posts/...   (não mexe na pasta do post)

Tipos de slide: capa, texto, citacao, final. No título, *palavra* vira destaque em verde-limão.

Layouts (composições dentro da mesma identidade visual): curva, faixa, circulo, marfim, simbolo, grade,
gigante, moldura. Cada post usa um só layout em todos os slides. A escolha é automática e fixa pela data:
os dias de postagem (terça, quinta, domingo) seguem uma sequência de 8 que nunca repete o layout de um vizinho
próximo; datas especiais em outros dias escolhem um layout diferente dos vizinhos. Para fixar um layout,
ponha "layout": "faixa" no conteudo.json (o assistente do painel faz isso quando o autor pede outro).
Campo opcional "simbolo" (layout simbolo): cruz, biblia, lampada, trigo, estrela, coroa, broto.

Regra teológica: nenhum desenho representa Deus, Jesus ou o Espírito Santo (Catecismo Maior, P. 109).
Os símbolos são objetos (cruz vazia, Bíblia, lâmpada, trigo, estrela, coroa, broto); sem pomba nem figuras.
"""
import hashlib
import html
import json
import re
import subprocess
import sys
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import assinatura  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
TEMPLATE_CSS = (Path(__file__).parent / "estilo.css").read_text(encoding="utf-8")
NAVEGADORES = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
]
LARGURA, ALTURA = 1080, 1350
FONTES = ("https://fonts.googleapis.com/css2?family=Archivo:ital,wdth,wght@0,62..125,400..900;1,62..125,400..900"
          "&family=Inter:wght@400;500;600;700&display=block")

# Ordem da sequência: alterna fundos escuros e claros. Vizinhos a até 7 posições nunca repetem.
LAYOUTS = ["curva", "faixa", "circulo", "marfim", "simbolo", "grade", "gigante", "moldura"]
DESCRICAO = {
    "curva": "clássico: fundo verde em degradê com a linha curva em limão",
    "faixa": "bloco verde em cima e marfim embaixo, com borda em onda",
    "circulo": "anéis de luz atrás do texto, tudo centralizado",
    "marfim": "papel marfim, régua verde à esquerda, visual de livro",
    "simbolo": "desenho grande em traço fino (cruz vazia, Bíblia, lâmpada, trigo, estrela, coroa ou broto)",
    "grade": "papel pontilhado, bloco limão com o número e rodapé verde",
    "gigante": "cartaz: título enorme em caixa alta e número vazado",
    "moldura": "cartão marfim sobre o verde, etiqueta presa na borda",
}
SIMBOLOS = ["cruz", "biblia", "lampada", "trigo", "estrela", "coroa", "broto"]
INICIO = date(2026, 1, 5)  # uma segunda-feira: contagem das semanas


def _hash(texto: str) -> int:
    return int(hashlib.sha1(texto.encode("utf-8")).hexdigest(), 16)


# ---------------------------------------------------------------- escolha do layout
def _vaga(d: date):
    """Posição do dia na sequência de dias de postagem (terça, quinta, domingo); None em outros dias."""
    pos = {1: 0, 3: 1, 6: 2}.get(d.weekday())
    return None if pos is None else ((d - INICIO).days // 7) * 3 + pos


def layout_automatico(d: date, chave: str = "") -> str:
    v = _vaga(d)
    if v is not None:
        return LAYOUTS[v % len(LAYOUTS)]
    # data especial fora dos dias de postagem: diferente dos dois vizinhos de cada lado
    vizinhos = set()
    for passo in (-1, 1):
        x, achados = d, 0
        while achados < 2:
            x += timedelta(days=passo)
            if _vaga(x) is not None:
                vizinhos.add(LAYOUTS[_vaga(x) % len(LAYOUTS)])
                achados += 1
    opcoes = [l for l in LAYOUTS if l not in vizinhos]
    return opcoes[_hash(f"{d.isoformat()}|{chave}") % len(opcoes)]


def escolher_layout(dados: dict, nome_pasta: str) -> str:
    fixo = str(dados.get("layout") or "").strip().lower()
    if fixo in LAYOUTS:
        return fixo
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", str(dados.get("data") or nome_pasta))
    d = date(*map(int, m.groups())) if m else date.today()
    return layout_automatico(d, nome_pasta)


# Tema (fundo) de cada tipo de slide quando o slide não diz "tema". Post de um slide só usa o primeiro.
TEMA_PADRAO = {
    "curva": ("escuro", {}),
    "faixa": ("claro", {}),
    "circulo": ("escuro", {}),
    "marfim": ("claro", {"citacao": "escuro", "final": "escuro"}),
    "simbolo": ("escuro", {}),
    "grade": ("claro", {"citacao": "escuro"}),
    "gigante": ("escuro", {}),
    "moldura": ("claro", {}),
}


def tema_de(s: dict, layout: str, total: int) -> str:
    if s.get("tema") in ("claro", "escuro"):
        return s["tema"]
    base, por_tipo = TEMA_PADRAO[layout]
    return base if total == 1 else por_tipo.get(s.get("tipo", "texto"), base)


# ---------------------------------------------------------------- texto
def fmt(texto: str) -> str:
    """Escapa HTML, *x* -> destaque, quebras de linha -> <br>."""
    t = html.escape(texto or "")
    t = re.sub(r"\*(.+?)\*", r"<em>\1</em>", t)
    return t.replace("\n", "<br>")


def paragrafos(texto: str) -> str:
    return "".join(f"<p>{fmt(p)}</p>" for p in texto.split("\n\n"))


def _limpo(t: str) -> str:
    return re.sub(r"\s+", " ", (t or "").replace("*", "")).strip()


def tamanho_titulo(t: str) -> str:
    n = len(_limpo(t))
    return "tam-xg" if n <= 14 else "tam-g" if n <= 26 else "tam-m" if n <= 42 else "tam-p"


def tamanho_citacao(t: str) -> str:
    n = len(_limpo(t))
    return "cit-curta" if n <= 90 else "cit-media" if n <= 150 else "cit-longa"


def partes(s: dict, tipo: str):
    """(cabeça, miolo): a cabeça tem etiqueta e título; o miolo, o resto."""
    cab, mio = [], []
    if s.get("etiqueta"):
        cab.append(f'<div class="etiqueta">{fmt(s["etiqueta"])}</div>')
    if tipo == "capa":
        cab.append(f'<h1>{fmt(s.get("titulo", ""))}</h1>')
        if s.get("subtitulo"):
            mio.append(f'<p class="sub">{fmt(s["subtitulo"])}</p>')
    elif tipo == "citacao":
        cab.append('<div class="aspas" aria-hidden="true">&ldquo;</div>')
        mio.append(f'<blockquote>{fmt(s.get("texto", ""))}</blockquote>')
        if s.get("referencia"):
            mio.append(f'<div class="ref">{fmt(s["referencia"])}</div>')
    else:  # texto e final
        if s.get("titulo"):
            cab.append(f'<h2>{fmt(s["titulo"])}</h2>')
        if s.get("corpo"):
            mio.append(f'<div class="corpo">{paragrafos(s["corpo"])}</div>')
        if tipo == "texto" and s.get("versiculo"):
            mio.append(f'<div class="versiculo">{fmt(s["versiculo"])}<span>{fmt(s.get("referencia", ""))}</span></div>')
        if tipo == "final" and s.get("chamada"):
            mio.append(f'<div class="chamada">{fmt(s["chamada"])}</div>')
    return "".join(cab), "".join(mio)


def caixa(classe: str, conteudo: str) -> str:
    return f'<div class="caber {classe}"><div class="ajuste">{conteudo}</div></div>'


# ---------------------------------------------------------------- grafismos
CURVAS = [
    "M-40 1180 C 300 1000, 620 1320, 1120 1040",
    "M-40 1120 C 260 1300, 700 960, 1120 1160",
    "M-40 300 C 300 120, 700 420, 1120 200",
    "M-40 260 C 380 60, 640 380, 1120 160",
    "M-40 1240 C 420 1060, 760 1260, 1120 980",
]


def svg_simbolo(nome: str) -> str:
    """Desenhos em traço (viewBox 600x600). A classe "vivo" marca o detalhe em destaque."""
    if nome == "cruz":
        return ('<path d="M300 70 V545 M178 196 H422"/>'
                '<path class="vivo" d="M70 560 Q300 488 530 560"/>')
    if nome == "biblia":
        return ('<path d="M300 205 C250 165 160 152 84 172 V470 C160 452 250 462 300 500 Z"/>'
                '<path d="M300 205 C350 165 440 152 516 172 V470 C440 452 350 462 300 500 Z"/>'
                '<path d="M136 236 C188 226 236 232 268 248 M136 292 C188 282 236 288 268 304 M136 348 C188 338 236 344 268 360'
                ' M332 248 C364 232 412 226 464 236 M332 304 C364 288 412 282 464 292 M332 360 C364 344 412 338 464 348"/>'
                '<path class="vivo" d="M392 470 V566 L414 544 L436 566 V462"/>')
    if nome == "lampada":
        return ('<path d="M110 392 C110 330 210 308 312 318 C392 326 456 346 506 326 C490 378 444 416 376 428 L222 438 C156 440 110 426 110 392 Z"/>'
                '<path d="M222 438 L200 494 H364 L344 432 M112 384 C64 376 52 326 92 310"/>'
                '<path class="vivo" d="M512 318 C484 270 510 220 534 186 C556 236 572 278 538 320 Z"/>')
    if nome == "trigo":
        graos = "".join(
            f'<ellipse cx="{300 + (-34 if i % 2 else 34)}" cy="{170 + i * 46}" rx="20" ry="44" '
            f'transform="rotate({-28 if i % 2 else 28} {300 + (-34 if i % 2 else 34)} {170 + i * 46})"/>'
            for i in range(7))
        return f'<path d="M300 570 C298 420 300 260 300 110"/>{graos}<path class="vivo" d="M300 110 L300 60"/>'
    if nome == "estrela":
        return ('<path class="vivo" d="M300 70 L328 272 L530 300 L328 328 L300 530 L272 328 L70 300 L272 272 Z"/>'
                '<path d="M300 20 V60 M300 540 V580 M20 300 H60 M540 300 H580 M120 120 L150 150 M480 120 L450 150 M120 480 L150 450 M480 480 L450 450"/>')
    if nome == "coroa":
        return ('<path d="M118 430 L146 196 L232 318 L300 150 L368 318 L454 196 L482 430 Z"/>'
                '<path d="M118 488 H482"/>'
                '<circle class="vivo" cx="300" cy="128" r="16"/><circle cx="146" cy="176" r="14"/><circle cx="454" cy="176" r="14"/>')
    # broto
    return ('<path d="M110 512 Q300 476 490 512"/><path d="M300 500 V300"/>'
            '<path class="vivo" d="M300 336 C226 336 168 286 158 212 C240 212 292 254 300 336 Z"/>'
            '<path d="M300 302 C374 302 432 252 442 168 C360 168 310 218 300 302 Z"/>')


PALAVRAS_SIMBOLO = [
    ("estrela", r"natal|advento|nasc|bel[eé]m|verbo se fez|encarna|magos"),
    ("biblia", r"b[ií]blia|escritura|palavra de deus|lei do senhor"),
    ("lampada", r"\bluz\b|l[aâ]mpada|ilumin|trevas|candeia|vigia"),
    ("trigo", r"\bp[aã]o\b|colheita|seara|fruto|ceia|semeador|trigo"),
    ("coroa", r"\brei\b|reino|soberan|trono|coroa|majestade"),
    ("broto", r"semente|cresc|vida nova|novo nascimento|esperan[cç]a|brot"),
    ("cruz", r"cruz|evangelho|salva|sangue|pecado|perd[aã]o|gra[cç]a|ressurrei|reden"),
]


def escolher_simbolo(dados: dict, chave: str) -> str:
    fixo = str(dados.get("simbolo") or "").strip().lower()
    if fixo in SIMBOLOS:
        return fixo
    texto = " ".join([str(dados.get(k, "")) for k in ("tema", "serie", "base", "titulo", "etiqueta")]
                     + [" ".join(str(v) for v in s.values()) for s in dados.get("slides", [])]).lower()
    for nome, padrao in PALAVRAS_SIMBOLO:
        if re.search(padrao, texto):
            return nome
    return ["cruz", "biblia", "broto"][_hash(chave) % 3]


def grafismo(layout: str, tipo: str, tema: str, n: int, semente: int, s: dict, simbolo: str) -> str:
    if layout == "curva":
        d = s.get("curva") or CURVAS[(semente + n) % len(CURVAS)]
        return (f'<svg class="curva" viewBox="0 0 1080 1350" preserveAspectRatio="none" style="inset:0;width:100%;height:100%">'
                f'<path d="{html.escape(d)}"/></svg>')
    if layout == "circulo":
        cx, cy = [(540, 560), (860, 300), (220, 1080), (540, 1250)][(semente + n) % 4] if tipo != "capa" else (540, 600)
        cor, lima = ("rgba(244,241,232,.14)", "rgba(185,213,50,.55)") if tema == "escuro" else ("rgba(13,81,49,.14)", "rgba(0,108,62,.45)")
        aneis = "".join(f'<circle cx="{cx}" cy="{cy}" r="{r}" stroke="{lima if i == 1 else cor}" stroke-width="{3 if i == 1 else 2}"/>'
                        for i, r in enumerate((250, 360, 480, 620)))
        return f'<svg class="aneis" viewBox="0 0 1080 1350" style="inset:0;width:1080px;height:1350px">{aneis}</svg>'
    if layout == "marfim":
        cor = "rgba(13,81,49,.10)" if tema == "claro" else "rgba(185,213,50,.12)"
        return ('<div class="regua"></div>'
                f'<svg class="canto" viewBox="0 0 300 300" style="right:0;top:0;width:300px;height:300px">'
                f'<path d="M300 0 V300 A300 300 0 0 1 0 0 Z" fill="{cor}"/></svg>')
    if layout == "simbolo":
        if tipo == "capa":
            pos = "left:470px;top:600px;width:600px;height:600px" if semente % 2 == 0 else "left:400px;top:-80px;width:720px;height:720px"
        elif tipo == "citacao":
            pos = "left:640px;top:-40px;width:520px;height:520px"
        else:
            pos = "left:640px;top:740px;width:480px;height:480px"
        return (f'<svg class="simbolo" viewBox="0 0 600 600" style="{pos}" stroke-width="9" aria-hidden="true">'
                f'{svg_simbolo(simbolo)}</svg>')
    if layout == "grade":
        return f'<div class="bloco">{n:02d}</div><div class="chao"></div>'
    if layout == "gigante":
        return ('<svg class="grao" viewBox="0 0 1080 1350"><filter id="g"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="3" stitchTiles="stitch"/>'
                '<feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .9 0"/></filter><rect width="1080" height="1350" filter="url(#g)"/></svg>'
                f'<div class="numero">{n:02d}</div>')
    return ""


# ---------------------------------------------------------------- slide
def corpo_slide(s: dict, tipo: str, tema: str, layout: str, n: int, total: int, semente: int, simbolo: str):
    """Devolve (classes extras do <main>, HTML do miolo do slide)."""
    cab, mio = partes(s, tipo)
    tudo = cab + mio
    extras = []
    if layout == "faixa":
        floresta = " floresta" if tema == "escuro" else ""
        onda = ["M0 0 H1080 V12 C820 70 300 -10 0 50 Z", "M0 0 H1080 V50 C760 -6 280 70 0 14 Z"][(semente + n) % 2]
        html_ = ('<div class="base-fundo"></div>' if tema == "escuro" else "")
        html_ += (f'<div class="banda escuro{floresta}"><svg viewBox="0 0 1080 60" preserveAspectRatio="none"><path d="{onda}"/></svg>'
                  f'{caixa("cabeca", cab)}</div>'
                  f'{caixa(f"miolo {tema}", mio)}')
        return extras, html_
    if layout == "moldura":
        sup = "escuro" if tema == "escuro" else "claro"
        extras.append("fora")  # o fundo de fora é o contrário do cartão (ver slide_html)
        etiqueta = ""
        if s.get("etiqueta"):  # a etiqueta sai da caixa e fica presa na borda do cartão
            etiqueta = f'<div class="etiqueta">{fmt(s["etiqueta"])}</div>'
            cab = cab.replace(etiqueta, "", 1)
        return extras, (f'<div class="cartao {sup}"><div class="arco"></div>{etiqueta}'
                        f'{caixa("conteudo", cab + mio)}</div>')
    if layout == "gigante":
        topo = ""
        if s.get("etiqueta"):
            topo = f'<div class="topo">{fmt(s["etiqueta"])}</div>'
            cab = cab.replace(f'<div class="etiqueta">{fmt(s["etiqueta"])}</div>', "", 1)
        if tipo in ("texto", "final") and (semente + n) % 2:
            extras.append("alto")
        return extras, topo + caixa("conteudo", cab + mio)
    if layout == "marfim" and tipo in ("capa", "texto", "final") and s.get("etiqueta"):
        tudo = tudo.replace("</div>", '</div><div class="linha"></div>', 1)
    if layout == "simbolo" and tipo == "capa" and semente % 2:
        extras.append("simb-cima")
    return extras, caixa("conteudo", tudo)


def slide_html(s: dict, n: int, total: int, perfil: str, layout: str = "curva", semente: int = 0, simbolo: str = "cruz") -> str:
    tipo = s.get("tipo", "texto")
    tema = tema_de(s, layout, total)
    extras, miolo = corpo_slide(s, tipo, tema, layout, n, total, semente, simbolo)
    fora = {"claro": "escuro", "escuro": "claro"}[tema] if "fora" in extras else tema
    classes = ["slide", f"l-{layout}", f"t-{tipo}", fora, s.get("classe", ""), *extras]
    if total == 1:
        classes.append("unico")
    if tipo == "citacao":
        classes.append(tamanho_citacao(s.get("texto", "")))
    else:
        classes.append(tamanho_titulo(s.get("titulo", "")))
    contador = f"{n}/{total}" if total > 1 else ""
    seta = '<div class="arraste">arraste &rarr;</div>' if tipo == "capa" and total > 1 else ""
    return f"""<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="{FONTES}" rel="stylesheet">
<style>{TEMPLATE_CSS}</style></head>
<body><main class="{' '.join(c for c in classes if c)}">
<div class="fundo">{grafismo(layout, tipo, tema, n, semente, s, simbolo)}</div>
{miolo}
{seta}
<footer><span>{html.escape(perfil)}</span><span>{contador}</span></footer>
</main>
<script>
// Se o texto ficar grande demais para a caixa, reduz até caber (evita texto cortado).
document.fonts.ready.then(() => {{
  for (const caixa of document.querySelectorAll('.caber')) {{
    const a = caixa.firstElementChild;
    let z = 1;
    while (a.getBoundingClientRect().height > caixa.clientHeight && z > 0.5) {{ z -= 0.03; a.style.zoom = z; }}
  }}
}});
</script></body></html>"""


# ---------------------------------------------------------------- render
def navegador() -> str:
    for p in [__import__("os").environ.get("NAVEGADOR", ""), *NAVEGADORES]:  # NAVEGADOR: caminho no GitHub Actions
        if not p:
            continue
        if Path(p).exists():
            return p
    sys.exit("Edge ou Chrome não encontrado.")


def _render(nav: str, arq_html: Path, png: Path) -> None:
    subprocess.run(
        [nav, "--headless=new", "--disable-gpu", "--hide-scrollbars",
         f"--window-size={LARGURA},{ALTURA}", "--virtual-time-budget=8000",
         f"--screenshot={png}", arq_html.as_uri()],
        check=True, capture_output=True,
    )


def gerar(pasta: Path, saida: Path | None = None, layout: str | None = None) -> str:
    """Gera as artes do post. Com `saida`, grava as imagens lá (amostra) e não mexe na pasta do post."""
    dados = json.loads((pasta / "conteudo.json").read_text(encoding="utf-8"))
    slides = dados["slides"]
    perfil = dados.get("perfil", "@lourivaltpneto")
    layout = layout if layout in LAYOUTS else escolher_layout(dados, pasta.name)
    semente = _hash(pasta.name)
    simbolo = escolher_simbolo(dados, pasta.name)
    destino = saida or pasta
    destino.mkdir(parents=True, exist_ok=True)
    build = (saida / ".html") if saida else (pasta / ".html")
    build.mkdir(parents=True, exist_ok=True)
    nav = navegador()
    feitos = set()
    prefixo = f"{pasta.name}_{layout}_" if saida else ""
    for i, s in enumerate(slides, 1):
        arq_html = build / f"{prefixo}{i:02d}.html"
        arq_html.write_text(slide_html(s, i, len(slides), perfil, layout, semente, simbolo), encoding="utf-8")
        png = destino / (prefixo + (f"{i:02d}.png" if len(slides) > 1 else "post.png"))
        _render(nav, arq_html, png)
        feitos.add(png.name)
        print("ok", png.relative_to(RAIZ) if png.is_relative_to(RAIZ) else png, f"[{layout}]")
    if saida:
        return layout
    for velho in pasta.glob("*.png"):  # slides que deixaram de existir
        if velho.name not in feitos:
            velho.unlink()
    assinatura.marcar(pasta)
    return layout


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    saida = forcar = None
    if "--amostra" in args:
        i = args.index("--amostra")
        saida = Path(args[i + 1]).resolve()
        del args[i:i + 2]
    if "--layout" in args:
        i = args.index("--layout")
        forcar = args[i + 1]
        del args[i:i + 2]
        if forcar not in LAYOUTS:
            sys.exit(f"Layout desconhecido: {forcar}. Use: {', '.join(LAYOUTS)}")
    if args == ["--todos"]:
        alvos = sorted(p.parent for p in (RAIZ / "posts").glob("*/conteudo.json"))
    else:
        alvos = [Path(a).resolve() for a in args]
    for a in alvos:
        if "slides" not in json.loads((a / "conteudo.json").read_text(encoding="utf-8")):
            print("pulado (sem slides):", a.name)
            continue
        gerar(a, saida, forcar)
