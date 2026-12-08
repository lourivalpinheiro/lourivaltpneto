"""Edição básica de reels com ffmpeg.

Faz: corte (início/fim), enquadramento vertical 1080x1920, áudio normalizado
para redes sociais (-14 LUFS), legendas queimadas no estilo do perfil e
uma capa em PNG.

Uso:
    python ferramentas/editar_reels.py VIDEO.mp4 [--inicio 00:00:02] [--fim 00:00:58]
                                       [--legenda legendas.srt] [--capa-em 00:00:01]

Saída: mesma pasta do vídeo, com sufixo _final.mp4 (e _capa.png).
"""
import argparse
import subprocess
from pathlib import Path

ESTILO_LEGENDA = (
    "FontName=Roboto,FontSize=13,Bold=1,PrimaryColour=&H00E8F1F4,"
    "OutlineColour=&H0031510D,BorderStyle=3,Outline=6,Shadow=0,"
    "MarginV=95,Alignment=2"
)  # caixa verde IPB (#0D5131 em BGR = 31510D) atrás do texto marfim


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("--inicio")
    ap.add_argument("--fim")
    ap.add_argument("--legenda", help="arquivo .srt")
    ap.add_argument("--capa-em", help="momento do quadro da capa, ex. 00:00:01")
    a = ap.parse_args()

    entrada = Path(a.video).resolve()
    saida = entrada.with_name(entrada.stem + "_final.mp4")

    filtros = [
        "scale=1080:1920:force_original_aspect_ratio=increase",
        "crop=1080:1920",
        "setsar=1",
    ]
    cwd = entrada.parent
    if a.legenda:
        srt = Path(a.legenda).resolve()
        cwd = srt.parent  # caminho relativo evita problemas de escape no Windows
        filtros.append(f"subtitles={srt.name}:force_style='{ESTILO_LEGENDA}'")

    cmd = ["ffmpeg", "-y"]
    if a.inicio:
        cmd += ["-ss", a.inicio]
    if a.fim:
        cmd += ["-to", a.fim]
    cmd += [
        "-i", str(entrada),
        "-vf", ",".join(filtros),
        "-af", "loudnorm=I=-14:TP=-1.5:LRA=11",
        "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-r", "30",
        "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
        "-movflags", "+faststart", str(saida),
    ]
    subprocess.run(cmd, check=True, cwd=cwd)
    print("ok", saida)

    if a.capa_em:
        capa = entrada.with_name(entrada.stem + "_capa.png")
        subprocess.run(["ffmpeg", "-y", "-ss", a.capa_em, "-i", str(saida),
                        "-frames:v", "1", str(capa)], check=True)
        print("ok", capa)


if __name__ == "__main__":
    main()
