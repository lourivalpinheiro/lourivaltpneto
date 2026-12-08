"""Gera o reels animado de um post do formato "animacao".

    python ferramentas/gerar_video.py posts/2026-12-10_para-que-voce-existe

Etapas: narração de cada cena (voz clonada com o Chatterbox no Hugging Face; se não der, voz do Gemini),
linha do tempo, trilha de voz, render quadro a quadro (ferramentas/animacao) e capa.
Saída na pasta do post: video.mp4, capa.png e video.json (informações da última geração).
Só biblioteca padrão: roda com o Python do sistema, como o resto da rotina.
"""
import argparse
import base64
import hashlib
import json
import math
import os
import shutil
import subprocess
import sys
import urllib.request
import wave
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import assinatura  # noqa: E402
import llm  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
ANIM = RAIZ / "ferramentas" / "animacao"
VOZ_PY = RAIZ / "voz" / ".venv" / "Scripts" / "python.exe"
FALAR = RAIZ / "voz" / "falar.py"
REFERENCIA = RAIZ / "privado" / "voz" / "referencia.wav"
TEMAS = ["creme", "verde", "ocre", "ceu", "carvao", "rosa", "lilas"]
TAXA = 24000
PERFIL = "@lourivaltpneto"


def ffmpeg(*args: str) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def duracao(arq: Path) -> float:
    with wave.open(str(arq)) as w:
        return w.getnframes() / w.getframerate()


def padronizar(origem: Path, destino: Path) -> None:
    """24 kHz mono 16 bits, sem silêncio no começo e no fim."""
    corte = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05"
    ffmpeg("-i", str(origem), "-af", f"{corte},areverse,{corte},areverse", "-ac", "1", "-ar", str(TAXA),
           "-sample_fmt", "s16", str(destino))


# ---------- vozes ----------
def ordem_dos_motores() -> list[str]:
    """VOZ_MOTOR no .env: space (padrão), local ou gemini.
    space: voz clonada no Hugging Face; quando a cota grátis acaba, o PC termina as cenas que faltam
    (mesmo modelo, mesma voz). local: só o PC (lento). A voz do Gemini é sempre a última reserva."""
    pedido = os.environ.get("VOZ_MOTOR", "space").strip().lower()
    clone_ok = VOZ_PY.exists() and FALAR.exists() and REFERENCIA.exists()
    if pedido == "local" and clone_ok:
        return ["local", "gemini"]
    if pedido == "space" and clone_ok:
        return (["space"] if os.environ.get("HF_TOKEN") else []) + ["local", "gemini"]
    return ["gemini"]


def narrar_clone(pedidos: list[dict], motor: str, log) -> None:
    arq = pedidos[0]["saida"].parent / "pedidos.json"
    arq.write_text(json.dumps([{"texto": p["texto"], "saida": str(p["bruto"])} for p in pedidos], ensure_ascii=False), encoding="utf-8")
    onde = "no Hugging Face" if motor == "space" else "no processador (pode levar meia hora)"
    log(f"  narrando {len(pedidos)} cena(s) com a voz clonada {onde}…")
    subprocess.run([str(VOZ_PY), str(FALAR), "--motor", motor, "--ref", str(REFERENCIA), "--entrada", str(arq)],
                   check=True, timeout=60 * 60, cwd=RAIZ)


def narrar_gemini(texto: str, destino: Path) -> None:
    chave = os.environ.get("GEMINI_API_KEY")
    if not chave:
        raise RuntimeError("Sem GEMINI_API_KEY para a voz de reserva.")
    modelos = os.environ.get("TTS_MODELOS", "gemini-2.5-flash-preview-tts,gemini-2.5-flash-tts,gemini-2.5-pro-preview-tts")
    corpo = {"contents": [{"parts": [{"text": "Leia em português do Brasil, com voz calorosa e ritmo calmo, "
                                              f"como quem explica algo importante a um amigo:\n\n{texto}"}]}],
             "generationConfig": {"responseModalities": ["AUDIO"],
                                  "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": os.environ.get("TTS_VOZ", "Charon")}}}}}
    ultimo = None
    for m in [x.strip() for x in modelos.split(",") if x.strip()]:
        req = urllib.request.Request(f"https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent",
                                     data=json.dumps(corpo).encode(), method="POST",
                                     headers={"Content-Type": "application/json", "x-goog-api-key": chave})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                d = json.loads(r.read())
            pcm = base64.b64decode(d["candidates"][0]["content"]["parts"][0]["inlineData"]["data"])
            with wave.open(str(destino), "wb") as w:
                w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000); w.writeframes(pcm)
            return
        except Exception as e:  # tenta o próximo modelo
            ultimo = e
    raise RuntimeError(f"Voz do Gemini falhou: {ultimo}")


def narrar(textos: list[str], pasta: Path, log) -> tuple[list[Path], str]:
    """Narra todas as cenas com a mesma voz. Se um motor falhar, o vídeo inteiro passa para o próximo
    (nunca mistura a voz clonada com a do Gemini). Devolve os WAVs e "clone" ou "gemini"."""
    cache = pasta / "voz"
    cache.mkdir(parents=True, exist_ok=True)
    ref = str(REFERENCIA.stat().st_mtime) if REFERENCIA.exists() else ""
    erros = []
    for motor in ordem_dos_motores():
        voz = "gemini" if motor == "gemini" else "clone"  # Space e PC dão a mesma voz: dividem o cache
        itens = []
        for t in textos:
            chave = hashlib.sha1(f"{voz}|{ref}|{t}".encode()).hexdigest()[:16]
            itens.append({"texto": t, "saida": cache / f"{chave}.wav", "bruto": cache / f"{chave}_bruto.wav"})
        faltam = [i for i in itens if not i["saida"].exists()]
        try:
            if faltam and voz == "clone":
                narrar_clone(faltam, motor, log)
            for i in faltam:
                if voz == "gemini" and not i["bruto"].exists():
                    narrar_gemini(i["texto"], i["bruto"])
                padronizar(i["bruto"], i["saida"])
                i["bruto"].unlink(missing_ok=True)
            return [i["saida"] for i in itens], voz
        except Exception as e:
            erros.append(f"{motor}: {e}")
            log(f"  voz ({motor}) falhou: {e}; tentando a próxima")
    raise RuntimeError("Nenhuma voz funcionou. " + " | ".join(erros))


# ---------- montagem ----------
def linha_do_tempo(d: dict, duracoes: list[float], data: str) -> dict:
    desloc = int(hashlib.md5(data.encode()).hexdigest(), 16) % len(TEMAS)
    t, cenas = 0.0, []
    for i, (c, dur) in enumerate(zip(d["cenas"], duracoes)):
        ini = t
        fala_ini = ini + (0.35 if i == 0 else 0.55)
        fim = fala_ini + dur + 0.45
        cenas.append({**c, "inicio": round(ini, 3), "fala_ini": round(fala_ini, 3), "fala_fim": round(fala_ini + dur, 3),
                      "fim": round(fim, 3), "tema": TEMAS[(i + desloc) % len(TEMAS)],
                      "etiqueta": d.get("etiqueta", "") if i == 0 else ""})
        t = fim
    # tela final: nunca com o mesmo fundo nem com a mesma cruz da cena anterior
    anterior = cenas[-1]
    tema_final = next(x for x in ("verde", "ocre", "carvao") if x != anterior["tema"])
    cenas.append({"visual": "luz" if anterior["visual"] in ("cruz", "tumulo_vazio") else "final",
                  "texto": "Compartilhe com alguém", "destaque": "alguém", "subtexto": PERFIL, "final": True,
                  "narracao": "", "inicio": round(t, 3), "fim": round(t + 3.2, 3), "tema": tema_final})
    return {"cenas": cenas, "perfil": PERFIL}


def trilha_de_voz(linha: dict, wavs: list[Path], destino: Path) -> None:
    total = int(math.ceil(linha["cenas"][-1]["fim"] * TAXA))
    buf = bytearray(total * 2)
    for c, w in zip(linha["cenas"], wavs):
        with wave.open(str(w)) as f:
            dados = f.readframes(f.getnframes())
        ini = int(c["fala_ini"] * TAXA) * 2
        buf[ini:ini + len(dados)] = dados[: max(0, len(buf) - ini)]
    bruto = destino.with_name("voz_bruta.wav")
    with wave.open(str(bruto), "wb") as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(TAXA); f.writeframes(bytes(buf))
    ffmpeg("-i", str(bruto), "-af", "highpass=f=60,acompressor=threshold=-20dB:ratio=2.5:attack=5:release=120,loudnorm=I=-15:TP=-1.5:LRA=9",
           "-ar", "48000", "-ac", "2", str(destino))


def gerar(pasta: Path, log=print) -> Path:
    pasta = Path(pasta)
    llm.carregar_env()
    d = json.loads((pasta / "conteudo.json").read_text(encoding="utf-8"))
    if d.get("formato") != "animacao":
        raise ValueError(f"{pasta.name} não é do formato animacao")
    tmp = pasta / ".html" / "video"
    tmp.mkdir(parents=True, exist_ok=True)

    wavs, motor = narrar([c["narracao"] for c in d["cenas"]], tmp, log)
    linha = linha_do_tempo(d, [duracao(w) for w in wavs], d["data"])
    (tmp / "linha.json").write_text(json.dumps(linha, ensure_ascii=False, indent=1), encoding="utf-8")
    trilha_de_voz(linha, wavs, tmp / "narracao.wav")

    log(f"  renderizando {linha['cenas'][-1]['fim']:.0f} s de animação…")
    saida = tmp / "video.mp4"
    subprocess.run(["node", str(ANIM / "renderizar.mjs"), "--dados", str(tmp / "linha.json"),
                    "--audio", str(tmp / "narracao.wav"), "--saida", str(saida)], check=True, timeout=60 * 60)
    fotos = tmp / "capa"
    subprocess.run(["node", str(ANIM / "renderizar.mjs"), "--dados", str(tmp / "linha.json"), "--fotos", str(fotos),
                    "--tempos", str(min(1.6, linha["cenas"][0]["fim"] - .1))], check=True, timeout=300)
    shutil.copyfile(fotos / "quadro_00.png", pasta / "capa.png")
    shutil.move(str(saida), pasta / "video.mp4")
    (pasta / "video.json").write_text(json.dumps({
        "gerado_em": datetime.now().isoformat(timespec="seconds"), "voz": motor,
        "duracao": linha["cenas"][-1]["fim"], "cenas": len(d["cenas"])}, ensure_ascii=False, indent=2), encoding="utf-8")
    assinatura.marcar(pasta)
    return pasta / "video.mp4"


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("pasta")
    a = ap.parse_args()
    print(gerar(Path(a.pasta)))
