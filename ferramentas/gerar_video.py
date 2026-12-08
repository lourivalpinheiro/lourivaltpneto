"""Gera o reels animado de um post do formato "animacao".

    python ferramentas/gerar_video.py posts/2026-12-10_para-que-voce-existe
    python ferramentas/gerar_video.py PASTA --so-audio     só a narração (narracao.m4a), para ouvir antes
    python ferramentas/gerar_video.py PASTA --chaves       lista os áudios de cena que a geração vai usar

Etapas: narração de cada cena (voz clonada com o Chatterbox no Hugging Face; se não der, voz do Gemini),
linha do tempo, trilha de voz, render quadro a quadro (ferramentas/animacao) e capa.
Saída na pasta do post: video.mp4, capa.png e video.json (informações da última geração).
Roda no PC (sincronizador/rotina) e no GitHub Actions (painel/scripts/nuvem.mjs).

Ajustes de voz no conteudo.json (o assistente do painel muda estes campos):
  "voz": {"motor": "clone" | "gemini", "expressividade": 0.25–0.9, "velocidade": 0.8–1.25}
  cenas[i].pronuncia  texto falado no lugar da narração (a legenda continua mostrando a narração)
  cenas[i].tomada     número da tomada: mudar refaz só o áudio daquela cena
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
# Python com o Chatterbox: o voz/.venv no PC; na nuvem, VOZ_PYTHON aponta para o Python do runner
VOZ_PY = Path(os.environ.get("VOZ_PYTHON") or (RAIZ / "voz" / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")))
FALAR = RAIZ / "voz" / "falar.py"
REFERENCIA = Path(os.environ.get("VOZ_REFERENCIA") or (RAIZ / "privado" / "voz" / "referencia.wav"))
EXAG_PADRAO, SEMENTE_PADRAO = 0.45, 7
TEMAS = ["creme", "verde", "ocre", "ceu", "carvao", "rosa", "lilas"]
TAXA = 24000
PERFIL = "@lourivaltpneto"


def ffmpeg(*args: str) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def duracao(arq: Path) -> float:
    with wave.open(str(arq)) as w:
        return w.getnframes() / w.getframerate()


def padronizar(origem: Path, destino: Path, velocidade: float = 1.0) -> None:
    """24 kHz mono 16 bits, sem silêncio no começo e no fim; velocidade muda o ritmo sem mudar o tom."""
    corte = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05"
    ritmo = f",atempo={velocidade:.3f}" if abs(velocidade - 1) > 0.001 else ""
    ffmpeg("-i", str(origem), "-af", f"{corte},areverse,{corte},areverse{ritmo}", "-ac", "1", "-ar", str(TAXA),
           "-sample_fmt", "s16", str(destino))


# ---------- vozes ----------
def ordem_dos_motores(preferida: str = "") -> list[str]:
    """VOZ_MOTOR no .env: space (padrão), local ou gemini.
    space: voz clonada no Hugging Face; quando a cota grátis acaba, o PC termina as cenas que faltam
    (mesmo modelo, mesma voz). local: só o PC (lento). A voz do Gemini é sempre a última reserva.
    preferida ("gemini") vem do conteudo.json e vale mais que o .env."""
    pedido = "gemini" if preferida == "gemini" else os.environ.get("VOZ_MOTOR", "space").strip().lower()
    clone_ok = VOZ_PY.exists() and FALAR.exists() and REFERENCIA.exists()
    if pedido == "local" and clone_ok:
        return ["local", "gemini"]
    if pedido == "space" and clone_ok:
        return (["space"] if os.environ.get("HF_TOKEN") else []) + ["local", "gemini"]
    return ["gemini"]


def narrar_clone(pedidos: list[dict], motor: str, log) -> None:
    arq = pedidos[0]["saida"].parent / "pedidos.json"
    arq.write_text(json.dumps([{"texto": p["texto"], "saida": str(p["bruto"]), "exageracao": p["exageracao"], "semente": p["semente"]}
                               for p in pedidos], ensure_ascii=False), encoding="utf-8")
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


def ajustes_de_voz(d: dict) -> dict:
    """Lê e limita os ajustes de voz do conteudo.json."""
    v = d.get("voz") if isinstance(d.get("voz"), dict) else {}
    lim = lambda x, a, b, p: min(b, max(a, float(x))) if isinstance(x, (int, float)) else p  # noqa: E731
    return {"motor": "gemini" if v.get("motor") == "gemini" else "clone",
            "expressividade": round(lim(v.get("expressividade"), 0.25, 0.9, EXAG_PADRAO), 2),
            "velocidade": round(lim(v.get("velocidade"), 0.8, 1.25, 1.0), 2)}


def _id_referencia() -> str:
    """Identifica a amostra da voz pelo conteúdo (igual no PC e na nuvem)."""
    return hashlib.sha1(REFERENCIA.read_bytes()).hexdigest()[:12] if REFERENCIA.exists() else ""


def _itens(cenas: list[dict], voz: str, aj: dict, cache: Path) -> list[dict]:
    ref = _id_referencia() if voz == "clone" else ""
    antigo = str(REFERENCIA.stat().st_mtime) if REFERENCIA.exists() else ""
    itens = []
    for c in cenas:
        texto = (c.get("pronuncia") or c["narracao"]).strip()
        tomada = int(c.get("tomada") or 0)
        exag, semente = aj["expressividade"], SEMENTE_PADRAO + tomada
        partes = [voz, ref, texto]
        if (exag, tomada, aj["velocidade"]) != (EXAG_PADRAO, 0, 1.0):
            partes += [f"e{exag}", f"t{tomada}", f"v{aj['velocidade']}"]
        chave = hashlib.sha1("|".join(partes).encode()).hexdigest()[:16]
        # cache de antes (chave pela data da amostra): aproveita em vez de narrar de novo
        legado = hashlib.sha1(f"{voz}|{antigo}|{texto}".encode()).hexdigest()[:16] if len(partes) == 3 else ""
        itens.append({"texto": texto, "saida": cache / f"{chave}.wav", "bruto": cache / f"{chave}_bruto.wav",
                      "legado": cache / f"{legado}.wav" if legado else None, "exageracao": exag, "semente": semente})
    return itens


def chaves(pasta: Path) -> list[str]:
    """Nomes dos áudios de cena (no cache) que a geração usaria, para a nuvem baixar os que já existem."""
    d = json.loads((pasta / "conteudo.json").read_text(encoding="utf-8"))
    aj = ajustes_de_voz(d)
    nomes = []
    for voz in ("clone", "gemini"):
        nomes += [i["saida"].name for i in _itens(d["cenas"], voz, aj, Path("."))]
    return nomes


def narrar(cenas: list[dict], aj: dict, pasta: Path, log) -> tuple[list[Path], str]:
    """Narra todas as cenas com a mesma voz. Se um motor falhar, o vídeo inteiro passa para o próximo
    (nunca mistura a voz clonada com a do Gemini). Devolve os WAVs e "clone" ou "gemini"."""
    cache = pasta / "voz"
    cache.mkdir(parents=True, exist_ok=True)
    erros = []
    for motor in ordem_dos_motores(aj["motor"]):
        voz = "gemini" if motor == "gemini" else "clone"  # Space e PC dão a mesma voz: dividem o cache
        itens = _itens(cenas, voz, aj, cache)
        for i in itens:
            if not i["saida"].exists() and i["legado"] and i["legado"].exists():
                i["legado"].rename(i["saida"])
        faltam = [i for i in itens if not i["saida"].exists()]
        try:
            if faltam and voz == "clone":
                narrar_clone(faltam, motor, log)
            for i in faltam:
                if voz == "gemini" and not i["bruto"].exists():
                    narrar_gemini(i["texto"], i["bruto"])
                padronizar(i["bruto"], i["saida"], aj["velocidade"])
                i["bruto"].unlink(missing_ok=True)
            if faltam:
                log(f"  {len(faltam)} cena(s) narrada(s), {len(itens) - len(faltam)} reaproveitada(s)")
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


def gerar(pasta: Path, log=print, so_audio: bool = False) -> Path:
    pasta = Path(pasta)
    llm.carregar_env()
    d = json.loads((pasta / "conteudo.json").read_text(encoding="utf-8"))
    if d.get("formato") != "animacao":
        raise ValueError(f"{pasta.name} não é do formato animacao")
    tmp = pasta / ".html" / "video"
    tmp.mkdir(parents=True, exist_ok=True)
    aj = ajustes_de_voz(d)

    wavs, motor = narrar(d["cenas"], aj, tmp, log)
    if motor == "gemini" and aj["motor"] != "gemini":
        log("  AVISO: a voz clonada não funcionou; este áudio usa a voz de reserva do Gemini")
    linha = linha_do_tempo(d, [duracao(w) for w in wavs], d["data"])
    (tmp / "linha.json").write_text(json.dumps(linha, ensure_ascii=False, indent=1), encoding="utf-8")
    trilha_de_voz(linha, wavs, tmp / "narracao.wav")
    info = {"gerado_em": datetime.now().isoformat(timespec="seconds"), "voz": motor, "ajustes": aj,
            "duracao": linha["cenas"][-1]["fim"], "cenas": len(d["cenas"])}

    if so_audio:
        ffmpeg("-i", str(tmp / "narracao.wav"), "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", str(pasta / "narracao.m4a"))
        (tmp / "narracao.json").write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
        return pasta / "narracao.m4a"

    log(f"  renderizando {linha['cenas'][-1]['fim']:.0f} s de animação…")
    saida = tmp / "video.mp4"
    subprocess.run(["node", str(ANIM / "renderizar.mjs"), "--dados", str(tmp / "linha.json"),
                    "--audio", str(tmp / "narracao.wav"), "--saida", str(saida)], check=True, timeout=60 * 60)
    fotos = tmp / "capa"
    subprocess.run(["node", str(ANIM / "renderizar.mjs"), "--dados", str(tmp / "linha.json"), "--fotos", str(fotos),
                    "--tempos", str(min(1.6, linha["cenas"][0]["fim"] - .1))], check=True, timeout=300)
    shutil.copyfile(fotos / "quadro_00.png", pasta / "capa.png")
    shutil.move(str(saida), pasta / "video.mp4")
    (pasta / "narracao.m4a").unlink(missing_ok=True)  # a prévia de áudio fica velha: o vídeo já tem a narração
    (pasta / "video.json").write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
    assinatura.marcar(pasta)
    return pasta / "video.mp4"


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("pasta")
    ap.add_argument("--so-audio", action="store_true", help="só a narração (narracao.m4a)")
    ap.add_argument("--chaves", action="store_true", help="lista os áudios de cena usados (JSON)")
    a = ap.parse_args()
    if a.chaves:
        print(json.dumps(chaves(Path(a.pasta))))
    else:
        print(gerar(Path(a.pasta), so_audio=a.so_audio))
