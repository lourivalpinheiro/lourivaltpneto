"""Assinatura do que aparece na arte/vídeo de um post.

A arte só precisa ser refeita quando slides, cenas, título ou etiqueta mudam (e layout, símbolo ou trilha,
quando o post tem esses campos). Status, legenda e voz (que mudam ao aprovar ou editar no painel) não contam.
"""
import hashlib
import json
from pathlib import Path

CAMPOS = ("formato", "slides", "cenas", "titulo", "etiqueta")
OPCIONAIS = ("layout", "simbolo")  # layout fixo da arte (gerar_posts.py)


def calcular(pasta: Path) -> str:
    d = json.loads((pasta / "conteudo.json").read_text(encoding="utf-8"))
    campos = {k: d.get(k) for k in CAMPOS}
    campos.update({k: d[k] for k in OPCIONAIS if d.get(k)})  # só entram se existirem: assinaturas antigas não mudam
    if d.get("trilha") is not None:  # som do vídeo (gerar_video.py): só conta quando o post tem o campo
        campos["trilha"] = d["trilha"]
    return hashlib.sha1(json.dumps(campos, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def _arquivo(pasta: Path) -> Path:
    return pasta / ".html" / "assinatura.txt"


def marcar(pasta: Path) -> None:
    a = _arquivo(pasta)
    a.parent.mkdir(parents=True, exist_ok=True)
    a.write_text(calcular(pasta), encoding="utf-8")


def em_dia(pasta: Path) -> bool:
    a = _arquivo(pasta)
    return a.exists() and a.read_text(encoding="utf-8").strip() == calcular(pasta)


if __name__ == "__main__":  # usado pela nuvem (painel/scripts/nuvem.mjs) para saber se o vídeo está velho
    import sys
    print(calcular(Path(sys.argv[1])))
