"""Gera as artes (PNG 1080x1350) a partir de posts/<pasta>/conteudo.json.

Uso:
    python ferramentas/gerar_posts.py posts/2026-12-09_carrossel-bcw1
    python ferramentas/gerar_posts.py --todos

Tipos de slide: capa, texto, citacao, final.
No título, *palavra* vira destaque em lima e itálico.
"""
import html
import json
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import assinatura  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
TEMPLATE_CSS = (Path(__file__).parent / "estilo.css").read_text(encoding="utf-8")
NAVEGADORES = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
]
LARGURA, ALTURA = 1080, 1350


def fmt(texto: str) -> str:
    """Escapa HTML, *x* -> destaque, quebras de linha -> <br>."""
    t = html.escape(texto)
    t = re.sub(r"\*(.+?)\*", r"<em>\1</em>", t)
    return t.replace("\n", "<br>")


def paragrafos(texto: str) -> str:
    return "".join(f"<p>{fmt(p)}</p>" for p in texto.split("\n\n"))


def slide_html(s: dict, n: int, total: int, perfil: str) -> str:
    tipo = s.get("tipo", "texto")
    tema = s.get("tema", "escuro")
    partes = []
    if s.get("etiqueta"):
        partes.append(f'<div class="etiqueta">{fmt(s["etiqueta"])}</div>')

    if tipo == "capa":
        partes.append(f'<h1 class="titulo-capa">{fmt(s["titulo"])}</h1>')
        if s.get("subtitulo"):
            partes.append(f'<p class="sub">{fmt(s["subtitulo"])}</p>')
    elif tipo == "citacao":
        partes.append('<div class="aspas">&ldquo;</div>')
        partes.append(f'<blockquote>{fmt(s["texto"])}</blockquote>')
        partes.append(f'<div class="ref">{fmt(s["referencia"])}</div>')
    elif tipo == "final":
        partes.append(f'<h2>{fmt(s["titulo"])}</h2>')
        if s.get("corpo"):
            partes.append(f'<div class="corpo">{paragrafos(s["corpo"])}</div>')
        if s.get("chamada"):
            partes.append(f'<div class="chamada">{fmt(s["chamada"])}</div>')
    else:  # texto
        if s.get("titulo"):
            partes.append(f'<h2>{fmt(s["titulo"])}</h2>')
        if s.get("corpo"):
            partes.append(f'<div class="corpo">{paragrafos(s["corpo"])}</div>')
        if s.get("versiculo"):
            partes.append(
                f'<div class="versiculo">{fmt(s["versiculo"])}'
                f'<span>{fmt(s.get("referencia", ""))}</span></div>'
            )

    contador = f"{n}/{total}" if total > 1 else ""
    seta = '<div class="arraste">arraste &rarr;</div>' if tipo == "capa" and total > 1 else ""
    return f"""<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,600;0,700;1,600;1,700&family=Roboto:wght@400;500;700&display=block" rel="stylesheet">
<style>{TEMPLATE_CSS}</style></head>
<body><main class="slide {tipo} {tema} {s.get('classe', '')}">
<svg class="curva" viewBox="0 0 1080 1350" preserveAspectRatio="none"><path d="{s.get('curva', 'M-40 1180 C 300 1000, 620 1320, 1120 1040')}"/></svg>
<div class="conteudo">{''.join(partes)}</div>
{seta}
<footer><span>{html.escape(perfil)}</span><span>{contador}</span></footer>
</main>
<script>
// Se o texto ficar grande demais, reduz até caber (evita texto cortado).
document.fonts.ready.then(() => {{
  const c = document.querySelector('.conteudo'), max = {ALTURA} - 120 - 190;
  let z = 1;
  while (c.getBoundingClientRect().height > max && z > 0.55) {{ z -= 0.03; c.style.zoom = z; }}
}});
</script></body></html>"""


def navegador() -> str:
    for p in NAVEGADORES:
        if Path(p).exists():
            return p
    sys.exit("Edge ou Chrome não encontrado.")


def gerar(pasta: Path) -> None:
    dados = json.loads((pasta / "conteudo.json").read_text(encoding="utf-8"))
    slides = dados["slides"]
    perfil = dados.get("perfil", "@lourivaltpneto")
    build = pasta / ".html"
    build.mkdir(exist_ok=True)
    nav = navegador()
    feitos = set()
    for i, s in enumerate(slides, 1):
        arq_html = build / f"{i:02d}.html"
        arq_html.write_text(slide_html(s, i, len(slides), perfil), encoding="utf-8")
        png = pasta / (f"{i:02d}.png" if len(slides) > 1 else "post.png")
        subprocess.run(
            [nav, "--headless=new", "--disable-gpu", "--hide-scrollbars",
             f"--window-size={LARGURA},{ALTURA}", "--virtual-time-budget=8000",
             f"--screenshot={png}", arq_html.as_uri()],
            check=True, capture_output=True,
        )
        feitos.add(png.name)
        print("ok", png.relative_to(RAIZ))
    for velho in pasta.glob("*.png"):  # slides que deixaram de existir
        if velho.name not in feitos:
            velho.unlink()
    assinatura.marcar(pasta)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    if sys.argv[1] == "--todos":
        alvos = sorted(p.parent for p in (RAIZ / "posts").glob("*/conteudo.json"))
    else:
        alvos = [Path(a).resolve() for a in sys.argv[1:]]
    for a in alvos:
        gerar(a)
