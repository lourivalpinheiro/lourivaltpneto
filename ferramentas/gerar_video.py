"""Gera o reels animado de um post do formato "animacao".

    python ferramentas/gerar_video.py posts/2026-12-10_para-que-voce-existe
    python ferramentas/gerar_video.py PASTA --so-audio     só a narração (narracao.m4a), para ouvir antes
    python ferramentas/gerar_video.py PASTA --chaves       lista os áudios de cena que a geração vai usar
    python ferramentas/gerar_video.py PASTA --sem-limpeza  monta a narração sem a limpeza das pausas (ou VOZ_LIMPEZA=0)
    python ferramentas/gerar_video.py PASTA --importar-gravacao AUDIO
        usa a narração gravada pelo autor (todas as cenas, na ordem, num arquivo só): corta por cena,
        tira respiração e estalo de boca entre as frases, guarda no cache e põe "voz": {"motor": "gravada"}

Etapas: narração de cada cena (voz clonada com o Chatterbox no Hugging Face; se não der, voz do Gemini),
linha do tempo, trilha de voz, fundo musical e transições, render quadro a quadro (ferramentas/animacao) e capa.
Saída na pasta do post: video.mp4, capa.png e video.json (informações da última geração).
Roda no PC (sincronizador/rotina) e no GitHub Actions (painel/scripts/nuvem.mjs).

Ajustes de voz no conteudo.json (o assistente do painel muda estes campos):
  "voz": {"motor": "clone" | "gemini" | "gravada", "expressividade": 0.25–0.9, "velocidade": 0.8–1.25, "cadencia": 0.2–0.8}
    cadencia: peso do cfg do Chatterbox (padrão 0,5); menor = fala mais pausada e cuidadosa, sem esticar o áudio
  cenas[i].pronuncia  texto falado no lugar da narração (a legenda continua mostrando a narração)
  cenas[i].tomada     número da tomada: mudar refaz só o áudio daquela cena
Som por baixo da voz (ligado por padrão; sons sintetizados pelo ffmpeg, sem arquivo nem licença de terceiros):
  "trilha": false                                   só a voz (também --sem-trilha ou TRILHA=0)
  "trilha": {"volume": 0–2, "transicoes": 0–2}      1 = padrão; volume é o fundo musical, transicoes o sopro e o sino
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
from array import array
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
EXAG_PADRAO, SEMENTE_PADRAO, CFG_PADRAO = 0.45, 7, 0.5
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
    arq.write_text(json.dumps([{"texto": p["texto"], "saida": str(p["bruto"]), "exageracao": p["exageracao"], "semente": p["semente"],
                                "cfg": p["cfg"]}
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
    return {"motor": v.get("motor") if v.get("motor") in ("gemini", "gravada") else "clone",
            "expressividade": round(lim(v.get("expressividade"), 0.25, 0.9, EXAG_PADRAO), 2),
            "velocidade": round(lim(v.get("velocidade"), 0.8, 1.25, 1.0), 2),
            "cadencia": round(lim(v.get("cadencia"), 0.2, 0.8, CFG_PADRAO), 2)}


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
        if voz == "clone" and aj.get("cadencia", CFG_PADRAO) != CFG_PADRAO:
            partes.append(f"c{aj['cadencia']}")
        chave = hashlib.sha1("|".join(partes).encode()).hexdigest()[:16]
        # cache de antes (chave pela data da amostra): aproveita em vez de narrar de novo
        legado = hashlib.sha1(f"{voz}|{antigo}|{texto}".encode()).hexdigest()[:16] if len(partes) == 3 else ""
        itens.append({"texto": texto, "saida": cache / f"{chave}.wav", "bruto": cache / f"{chave}_bruto.wav",
                      "legado": cache / f"{legado}.wav" if legado else None, "exageracao": exag, "semente": semente,
                      "cfg": aj.get("cadencia", CFG_PADRAO)})
    return itens


def chaves(pasta: Path) -> list[str]:
    """Nomes dos áudios de cena (no cache) que a geração usaria, para a nuvem baixar os que já existem."""
    d = json.loads((pasta / "conteudo.json").read_text(encoding="utf-8"))
    aj = ajustes_de_voz(d)
    nomes = []
    for voz in ("clone", "gemini"):
        nomes += [i["saida"].name for i in _itens(d["cenas"], voz, aj, Path("."))]
    return nomes + [f"{chave_gravada(c)}.wav" for c in d["cenas"]]


def chave_gravada(cena: dict) -> str:
    """Áudio de cena gravado pelo autor: a chave é o texto da narração (mudou o texto, precisa gravar de novo)."""
    return hashlib.sha1(f"gravada|{cena['narracao'].strip()}".encode()).hexdigest()[:16]


def narrar(cenas: list[dict], aj: dict, pasta: Path, log) -> tuple[list[Path], str]:
    """Narra todas as cenas com a mesma voz. Se um motor falhar, o vídeo inteiro passa para o próximo
    (nunca mistura a voz clonada com a do Gemini). Devolve os WAVs e "clone" ou "gemini"."""
    cache = pasta / "voz"
    cache.mkdir(parents=True, exist_ok=True)
    if aj["motor"] == "gravada":  # a voz real do autor: nunca completa com a clonada
        wavs = [cache / f"{chave_gravada(c)}.wav" for c in cenas]
        faltam = [str(n + 1) for n, w in enumerate(wavs) if not w.exists()]
        if faltam:
            raise RuntimeError(f"Falta a gravação da(s) cena(s) {', '.join(faltam)} (o texto mudou ou o áudio não foi importado).")
        return wavs, "gravada"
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


# ---------- narração gravada pelo autor (--importar-gravacao) ----------
def _niveis(a: array, q: int) -> list[float]:
    return [math.sqrt(sum(s * s for s in a[i:i + q]) / max(1, len(a[i:i + q]))) for i in range(0, len(a), q)]


def _cortes_de_cena(trechos: list[tuple[int, int]], palavras: list[int]) -> list[int]:
    """Escolhe em quais pausas entre trechos de fala uma cena termina: a fala acumulada até ali tem de bater
    com a proporção de palavras do texto, e pausa longa conta a favor. Devolve o índice do último trecho de cada cena."""
    n, m = len(palavras), len(trechos)
    if m < n:
        raise RuntimeError(f"A gravação tem {m} trecho(s) de fala separados por pausa, menos que as {n} cenas.")
    dur = [b - a for a, b in trechos]
    total, acum, s = sum(dur), [], 0
    for x in dur:
        s += x
        acum.append(s / total)
    alvo = [sum(palavras[:j + 1]) / sum(palavras) for j in range(n)]
    pausa = [(trechos[i + 1][0] - trechos[i][1]) / 100 for i in range(m - 1)] + [9.0]
    custo = lambda j, i: 400 * (acum[i] - alvo[j]) ** 2 - min(pausa[i], 1.5)  # noqa: E731
    inf = float("inf")
    melhor = [[inf] * m for _ in range(n)]
    volta = [[-1] * m for _ in range(n)]
    for i in range(m):
        melhor[0][i] = custo(0, i)
    for j in range(1, n):
        for i in range(j, m):
            k = min(range(j - 1, i), key=lambda k: melhor[j - 1][k])
            melhor[j][i], volta[j][i] = melhor[j - 1][k] + custo(j, i), k
    fim, i = [], m - 1
    for j in range(n - 1, -1, -1):
        fim.append(i)
        i = volta[j][i]
    return fim[::-1]


def _domar_estouros(a: array, niv: list[float], q: int, fala: list[bool]) -> tuple[int, float]:
    """Estouro: sílaba que chega muito acima do resto da fala (boca perto demais do celular, que satura e soa
    rachado). Só age onde a fala passa de 15 dB acima do nível típico (sílaba forte normal fica abaixo disso):
    a sílaba inteira desce para até 4 dB acima do típico, perde o agudo áspero da saturação e, se começa depois
    de silêncio, entra aos poucos (80 ms) em vez de num golpe. O resto da fala não muda.
    Devolve quantos quadros de 10 ms mexeu e a maior redução (dB)."""
    voz = sorted(x for x, f in zip(niv, fala) if f)
    if not voz:
        return 0, 0.0
    tipico = voz[len(voz) // 2]
    alto, teto, silaba = tipico * 10 ** (15 / 20), tipico * 10 ** (4 / 20), tipico * 10 ** (6 / 20)
    estouro = [x > alto for x in niv]
    for i in [i for i, e in enumerate(estouro) if e]:  # a sílaba toda: vizinhos ainda fortes
        for passo in (-1, 1):
            j = i + passo
            while 0 <= j < len(niv) and not estouro[j] and niv[j] > silaba:
                estouro[j] = True
                j += passo
    alvo = [min(1.0, teto / x) if e and x > 0 else 1.0 for x, e in zip(niv, estouro)]
    g = [min(alvo[i:i + 3]) for i in range(len(alvo))]  # começa a baixar 20 ms antes
    for i in range(1, len(g)):
        g[i] = min(g[i], g[i - 1] * 10 ** (1.5 / 20))  # e volta devagar: 1,5 dB a cada 10 ms
    reducao = -20 * math.log10(min(g))
    quieto = tipico * 10 ** (-20 / 20)
    for s in range(1, len(g)):  # estouro que sai do silêncio num golpe (< 40 ms): entra em curva de 80 ms
        if estouro[s] and not estouro[s - 1]:
            j = s - 1
            while j > 0 and niv[j] > quieto:
                j -= 1
            if s - j <= 4:
                for i in range(9):
                    if j + i < len(g):
                        g[j + i] *= math.sin(math.pi / 2 * i / 9) ** 2
    mexidos = [i for i, x in enumerate(g) if x < 0.999]
    if not mexidos:
        return 0, 0.0
    conjunto = set(mexidos)
    alfa, y = 1 - math.exp(-2 * math.pi * 3500 / TAXA), None  # passa-baixa de 3,5 kHz
    for k in mexidos:
        g0, g1 = g[k], g[k + 1] if k + 1 < len(g) else g[k]
        if y is None or k - 1 not in conjunto:
            y = float(a[k * q]) if k * q < len(a) else 0.0
        for i in range(k * q, min(len(a), (k + 1) * q)):
            ganho = g0 + (g1 - g0) * (i - k * q) / q
            y += alfa * (a[i] - y)
            mistura = min(1.0, max(0.0, (0.7 - ganho) / 0.35))  # de -3 dB (nada) a -9 dB (todo filtrado)
            a[i] = int(max(-32768, min(32767, ganho * ((1 - mistura) * a[i] + mistura * y))))
    return len(mexidos), reducao


def importar_gravacao(pasta: Path, audio: Path, log=print) -> list[Path]:
    """Corta a narração gravada pelo autor (todas as cenas, na ordem, num arquivo só) em uma por cena.
    Entre as frases fica silêncio de verdade: respiração e estalo de boca saem, e pausa longa vira 0,5 s.
    Sílaba que estoura (muito acima do resto da fala) é baixada e perde o agudo rachado.
    Guarda no cache de voz (chave pelo texto) e marca o conteudo.json com "voz": {"motor": "gravada"}."""
    pasta = Path(pasta)
    arq = pasta / "conteudo.json"
    d = json.loads(arq.read_text(encoding="utf-8"))
    cenas = d["cenas"]
    cache = pasta / ".html" / "video" / "voz"
    cache.mkdir(parents=True, exist_ok=True)
    bruto = cache.parent / "gravacao.wav"
    # decodifica em ponto flutuante e baixa 3 dB: o áudio do celular passa do limite e o 16 bits cortaria os picos
    ffmpeg("-i", str(audio), "-af", "aformat=sample_fmts=flt,volume=-3dB,highpass=f=70", "-ac", "1", "-ar", str(TAXA),
           "-sample_fmt", "s16", str(bruto))
    with wave.open(str(bruto)) as f:
        a = array("h", f.readframes(f.getnframes()))
    q = TAXA // 100
    niv = _niveis(a, q)
    p90 = sorted(niv)[int(0.9 * (len(niv) - 1))]
    fala = [x > p90 * 10 ** (-21 / 20) for x in niv]  # respiração fica uns 25 dB abaixo da fala
    trechos, k = [], 0
    while k < len(fala):
        if fala[k]:
            j = k
            while j < len(fala) and fala[j]:
                j += 1
            if j - k > 5:  # até 50 ms é estalo de boca ou de mão, não fala
                ini, fim = max(0, k - 6), min(len(fala), j + 15)  # folga: 60 ms antes, 150 ms depois
                if trechos and ini <= trechos[-1][1]:
                    trechos[-1] = (trechos[-1][0], fim)
                else:
                    trechos.append((ini, fim))
            k = j
        else:
            k += 1
    ultimos = _cortes_de_cena(trechos, [len(c["narracao"].split()) for c in cenas])
    quadros, reducao = _domar_estouros(a, niv, q, fala)
    if quadros:
        log(f"  estouros suavizados: {quadros * 10} ms de áudio, até {reducao:.0f} dB mais baixo")
    ent, sai, pausa_max, borda = int(0.015 * TAXA), int(0.04 * TAXA), int(0.5 * TAXA), int(0.06 * TAXA)
    saidas, primeiro = [], 0
    for n, (c, ult) in enumerate(zip(cenas, ultimos), 1):
        meus = trechos[primeiro:ult + 1]
        primeiro = ult + 1
        out = array("h", bytes(2 * borda))
        soma = cont = 0
        for t, (k0, k1) in enumerate(meus):
            if t:
                out.extend(array("h", bytes(2 * min(pausa_max, (k0 - meus[t - 1][1]) * q))))
            pedaco = a[k0 * q:k1 * q]
            L = len(pedaco)
            for i in range(L):
                v = pedaco[i]
                if i < ent:
                    v = int(v * i / ent)
                elif i >= L - sai:
                    v = int(v * (L - 1 - i) / sai)
                out.append(v)
                soma += v * v
                cont += 1
        out.extend(array("h", bytes(2 * borda)))
        rms = math.sqrt(soma / max(cont, 1))
        pico = max((abs(v) for v in out), default=1)
        ganho = min(32768 * 10 ** (-20 / 20) / max(rms, 1), 0.97 * 32767 / max(pico, 1))
        out = array("h", (max(-32768, min(32767, int(v * ganho))) for v in out))
        destino = cache / f"{chave_gravada(c)}.wav"
        with wave.open(str(destino), "wb") as f:
            f.setnchannels(1); f.setsampwidth(2); f.setframerate(TAXA); f.writeframes(out.tobytes())
        saidas.append(destino)
        comeco = " ".join(c["narracao"].split()[:4])
        log(f"  cena {n}: {meus[0][0] / 100:6.2f}–{meus[-1][1] / 100:6.2f} s da gravação, {len(out) / TAXA:4.1f} s, "
            f"{len(meus)} trecho(s); o texto começa com \"{comeco}…\"")
    bruto.unlink(missing_ok=True)
    d["voz"] = {**(d.get("voz") if isinstance(d.get("voz"), dict) else {}), "motor": "gravada"}
    arq.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")
    return saidas


# ---------- limpeza (padrão; --sem-limpeza ou VOZ_LIMPEZA=0 desliga) ----------
# Tira os barulhos das pausas sem mexer no cache de voz (vale para áudios de cena já narrados):
#  - corta os 50 ms que o silenceremove do padronizar() deixa em cada ponta; ali fica uma emenda com um
#    salto de amostra (estalo) logo antes e logo depois da pausa entre as cenas;
#  - portão suave nos silêncios: o chiado do modelo nas vírgulas e o resto de respiração no fim das frases
#    descem 30 dB, com rampas de 5 ms (abre) e 40 ms (fecha), sem corte seco;
#  - fade de 10 ms na entrada e 30 ms na saída de cada cena e de cada frase (o falar.py junta as frases com zeros);
#  - mesmo volume de fala em todas as cenas;
#  - loudnorm em duas passagens (ganho fixo): o automático "sobe" o chiado das pausas.
def limpeza_ligada() -> bool:
    """Ligada por padrão (autor aprovou em 08/12); VOZ_LIMPEZA=0 volta à montagem antiga."""
    return os.environ.get("VOZ_LIMPEZA", "1").strip().lower() not in ("0", "nao", "não", "false")


def limpar_cena(origem: Path, destino: Path, alvo_db: float = -18.0) -> None:
    with wave.open(str(origem)) as f:
        sr, a = f.getframerate(), array("h", f.readframes(f.getnframes()))
    m = int(0.052 * sr)
    if len(a) > 8 * m:
        a = a[m:-m]
    q = int(0.01 * sr)
    niv = [math.sqrt(sum(s * s for s in a[i:i + q]) / max(1, len(a[i:i + q]))) for i in range(0, len(a), q)]
    p90 = sorted(niv)[int(0.9 * (len(niv) - 1))]
    limiar = max(p90 * 10 ** (-38 / 20), 32768 * 10 ** (-52 / 20))
    acima = [n > limiar for n in niv]
    # estalo isolado do modelo (comum no começo das frases): até 30 ms acima do limiar, sem fala a 150 ms
    k = 0
    while k < len(acima):
        if acima[k]:
            j = k
            while j < len(acima) and acima[j]:
                j += 1
            if j - k <= 3 and not any(acima[max(0, k - 15):k]) and not any(acima[j:j + 15]):
                acima[k:j] = [False] * (j - k)
            k = j
        else:
            k += 1
    # aberto se há fala entre 100 ms antes e 10 ms depois deste quadro (segura o fim das palavras, antecipa o começo);
    # fechado abaixa 30 dB em vez de zerar: o chiado some, e a fala fraca entre sílabas não fica picotada
    alvo = [1.0 if any(acima[max(0, k - 10):k + 2]) else 0.03 for k in range(len(acima))]
    fala = [n for n, ab in zip(niv, alvo) if ab == 1.0]
    rms = math.sqrt(sum(n * n for n in fala) / len(fala)) if fala else 0.0
    pico = max((abs(s) for s in a), default=0)
    ganho = 1.0
    if rms > 0:
        ganho = min(32768 * 10 ** (alvo_db / 20) / rms, 0.97 * 32767 / max(pico, 1))
    sobe, desce = 1 / (0.005 * sr), 1 / (0.04 * sr)
    ent, sai = int(0.01 * sr), int(0.03 * sr)
    n = len(a)
    # emendas entre frases (o falar.py junta as frases com zeros): fade antes e depois de cada trecho de zeros
    fade = [1.0] * n
    i = 0
    while i < n:
        if a[i] == 0:
            j = i
            while j < n and a[j] == 0:
                j += 1
            if j - i >= int(0.1 * sr) and 0 < i and j < n:
                for k in range(1, sai + 1):
                    if i - k >= 0:
                        fade[i - k] = min(fade[i - k], (k - 1) / sai)
                for k in range(ent):
                    if j + k < n:
                        fade[j + k] = min(fade[j + k], k / ent)
            i = j
        else:
            i += 1
    g, out = 0.0, array("h", bytes(2 * n))
    for i in range(n):
        t = alvo[i // q]
        g = min(t, g + sobe) if t > g else max(t, g - desce)
        v = a[i] * g * ganho * fade[i]
        if i < ent:
            v *= i / ent
        elif i >= n - sai:
            v *= (n - 1 - i) / sai
        out[i] = max(-32768, min(32767, int(round(v))))
    with wave.open(str(destino), "wb") as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(sr); f.writeframes(out.tobytes())


def _loudnorm_fixo(arq: Path, antes: str, alvo: str) -> str:
    """Primeira passagem do loudnorm: mede e devolve o filtro com ganho fixo (linear) para a segunda."""
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(arq), "-af", f"{antes},loudnorm={alvo}:print_format=json",
                        "-f", "null", "-"], capture_output=True, check=True, encoding="utf-8", errors="replace")
    j = json.loads(r.stderr[r.stderr.rindex("{"):r.stderr.rindex("}") + 1])
    return (f"loudnorm={alvo}:measured_I={j['input_i']}:measured_TP={j['input_tp']}:measured_LRA={j['input_lra']}"
            f":measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=true")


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


def trilha_de_voz(linha: dict, wavs: list[Path], destino: Path, limpeza: bool = False) -> None:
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
    antes, alvo = "highpass=f=60,acompressor=threshold=-20dB:ratio=2.5:attack=5:release=120", "I=-15:TP=-1.5:LRA=9"
    norma = _loudnorm_fixo(bruto, antes, alvo) if limpeza else f"loudnorm={alvo}"
    ffmpeg("-i", str(bruto), "-af", f"{antes},{norma}", "-ar", "48000", "-ac", "2", str(destino))


# ---------- trilha: fundo musical e transições (padrão; "trilha": false no conteudo.json desliga) ----------
# Todos os sons são sintetizados aqui mesmo pelo ffmpeg (aevalsrc e anoisesrc): nenhum arquivo de áudio de
# terceiros, nada para baixar e nada de licença. Os sons são obra deste script (CC0 / domínio público).
#  - fundo: um "pad" macio, só senos (fundamental + 2 harmônicos), em Ré maior, um acorde por cena
#    (I, IV, vi, V…; a tela final volta ao I). Os acordes trocam junto com as cenas, em 1,2 s, sem corte.
#  - ducking: o fundo baixa sozinho enquanto a voz fala (linha do tempo das falas), com rampas de 0,4 s,
#    e sobe um pouco nas pausas entre as cenas; entra e sai em fade.
#  - transição: um "sopro" de ruído rosa filtrado, junto com a cortina circular da cena.html (0,55 s).
#  - final: um sino suave (Ré, Fá#, Lá) na tela "Compartilhe com alguém".
# conteudo.json: "trilha": false (desliga tudo) ou {"volume": 0–2, "transicoes": 0–2 ou false}
#   volume multiplica o fundo (1 = padrão; 0 tira o fundo); transicoes, o sopro e o sino.
#   O campo entra na assinatura do vídeo só quando existe: mudar o volume refaz o vídeo.
TRILHA_VERSAO = 1
ACORDES = {  # Hz, vozes próximas (troca de acorde sem saltos); 120–400 Hz, abaixo da região que dá clareza à fala
    "I": (146.83, 220.00, 293.66, 369.99),    # Ré
    "IV": (146.83, 196.00, 246.94, 293.66),   # Sol/Ré
    "vi": (146.83, 185.00, 246.94, 293.66),   # Si menor/Ré
    "V": (138.59, 164.81, 220.00, 329.63),    # Lá/Dó#
}
PROGRESSAO = ("I", "IV", "vi", "V")
FUNDO_FALA_DB, FUNDO_PAUSA_DB, SOPRO_DB, SINO_DB = -24.0, -17.0, -19.0, -21.0  # ganhos sobre o som cru: fundo ~23 dB abaixo da voz falando


def ajustes_de_trilha(d: dict) -> dict:
    """Lê "trilha" do conteudo.json. Sem o campo: ligada, volumes padrão. TRILHA=0 no ambiente desliga."""
    t = d.get("trilha", True)
    if os.environ.get("TRILHA", "1").strip().lower() in ("0", "nao", "não", "false") or t is False or t is None:
        return {"volume": 0.0, "transicoes": 0.0}
    t = t if isinstance(t, dict) else {}
    if t.get("ligada") is False:
        return {"volume": 0.0, "transicoes": 0.0}
    lim = lambda x, p: round(min(2.0, max(0.0, float(x))), 2) if isinstance(x, (int, float)) and not isinstance(x, bool) else p  # noqa: E731
    tr = t.get("transicoes")
    return {"volume": lim(t.get("volume"), 1.0),
            "transicoes": (1.0 if tr else 0.0) if isinstance(tr, bool) else lim(tr, 1.0)}


def _db(x: float) -> str:
    return f"{x:.2f}dB"


def _acorde(notas: tuple, inicio: float, lado: int) -> str:
    """Expressão do aevalsrc para um canal: cada nota com 2 harmônicos, levemente desafinada para cada lado
    (largura estéreo) e com um "respiro" lento de volume. A fase usa o tempo absoluto (T), então a nota que
    continua no acorde seguinte não muda de fase na troca. Frequência angular e fase já calculadas aqui,
    para a expressão ficar curta (o grafo inteiro vai na linha de comando)."""
    def seno(hz: float, fase: float = 0.0) -> str:
        w = 2 * math.pi * hz
        return f"sin({w:.4f}*t+{(w * inicio + fase) % (2 * math.pi):.4f})"
    termos = []
    for k, f in enumerate(notas):
        f = f * (1 + lado * 0.0025)
        resp = f"(0.8+0.2*{seno(0.05 + 0.017 * k, k * 1.7 + (lado > 0))})"
        termos.append(f"{resp}*({seno(f)}+0.3*{seno(2 * f)}+0.1*{seno(3 * f)})")
    return "0.12*(" + "+".join(termos) + ")"


def trilha_sonora(linha: dict, aj: dict, destino: Path) -> None:
    """Fundo + transições + sino num WAV estéreo 48 kHz do tamanho do vídeo (sem a voz)."""
    cenas = linha["cenas"]
    total = cenas[-1]["fim"]
    xf = 1.2  # troca de acorde
    partes, rotulos, entradas = [], [], []
    pasta = destino.parent / "trilha"
    shutil.rmtree(pasta, ignore_errors=True)
    pasta.mkdir(parents=True)
    if aj["volume"] > 0:
        # um acorde por cena; cenas seguidas com o mesmo acorde viram um bloco só
        blocos = []
        for i, c in enumerate(cenas):
            nome = "I" if c.get("final") else PROGRESSAO[i % len(PROGRESSAO)]
            if blocos and blocos[-1][0] == nome:
                blocos[-1][2] = c["fim"]
            else:
                blocos.append([nome, c["inicio"], c["fim"]])
        for n, (nome, ini, fim) in enumerate(blocos):
            a = max(0.0, ini - xf / 2) if n else 0.0
            b = min(total, fim + xf / 2) if n < len(blocos) - 1 else total
            dur = b - a
            esq, dir_ = _acorde(ACORDES[nome], a, -1), _acorde(ACORDES[nome], a, 1)
            f_in = f",afade=t=in:d={xf}:curve=tri" if n else ""
            f_out = f",afade=t=out:st={dur - xf:.3f}:d={xf}:curve=tri" if n < len(blocos) - 1 else ""
            # cada acorde num arquivo (chamada curta): o grafo final fica pequeno com qualquer número de cenas
            arq = pasta / f"acorde_{n:02d}.wav"
            ffmpeg("-f", "lavfi", "-i", f"aevalsrc='{esq}|{dir_}':s=48000:d={dur:.3f}", "-af", f"anull{f_in}{f_out}", str(arq))
            entradas += ["-i", str(arq)]
            partes.append(f"[{len(entradas) // 2 - 1}:a]adelay={int(a * 1000)}:all=1[p{n}]")
            rotulos.append(f"[p{n}]")
        # ducking pela linha do tempo das falas: 1 = voz falando (fundo baixo), 0 = pausa
        r = 0.4
        falas = [(c["fala_ini"], c["fala_fim"]) for c in cenas if "fala_ini" in c]
        fala = "+".join(f"clip((t-{a - r:.3f})/{r},0,1)*clip(({b + r:.3f}-t)/{r},0,1)" for a, b in falas) or "0"
        g_fala, g_pausa = (10 ** (x / 20) for x in (FUNDO_FALA_DB, FUNDO_PAUSA_DB))
        ganho = f"({g_pausa:.5f}+({g_fala:.5f}-{g_pausa:.5f})*min(1,{fala}))*{aj['volume']:.3f}"
        fade_out = min(2.5, cenas[-1]["fim"] - cenas[-1]["inicio"])
        partes.append(f"{''.join(rotulos)}amix=inputs={len(rotulos)}:normalize=0,"
                      f"highpass=f=110,lowpass=f=1800,asetnsamples=n=240,volume='{ganho}':eval=frame,"
                      f"afade=t=in:d=2.5,afade=t=out:st={total - fade_out:.3f}:d={fade_out:.3f}[fundo]")
        rotulos = ["[fundo]"]
    if aj["transicoes"] > 0:
        g = _db(SOPRO_DB + 20 * math.log10(aj["transicoes"]))
        # sopro: ruído rosa filtrado que sobe até o meio da cortina circular e some antes da fala; 3 variações
        for v in range(3):
            ffmpeg("-f", "lavfi", "-i", f"anoisesrc=c=pink:r=48000:a=0.5:d=1.1:s={v + 1}", "-af",
                   "highpass=f=350,lowpass=f=2600,afade=t=in:d=0.45:curve=qsin,afade=t=out:st=0.45:d=0.65:curve=exp,"
                   f"aecho=0.8:0.6:45|80:0.25|0.15,pan=stereo|c0=c0|c1=0.85*c0,volume={g}", str(pasta / f"sopro_{v}.wav"))
        for i, c in enumerate(cenas[1:], 1):
            entradas += ["-i", str(pasta / f"sopro_{i % 3}.wav")]
            partes.append(f"[{len(entradas) // 2 - 1}:a]adelay={int(max(0.0, c['inicio'] - 0.3) * 1000)}:all=1[s{i}]")
            rotulos.append(f"[s{i}]")
        fim = cenas[-1]
        if fim.get("final"):
            g = _db(SINO_DB + 20 * math.log10(aj["transicoes"]))
            sino = "+".join(f"if(gte(t,{d}),(sin(2*PI*{f}*(t-{d}))+0.25*sin(2*PI*{f * 2.76:.2f}*(t-{d}))*exp(-6*(t-{d})))"
                            f"*exp(-2.2*(t-{d})),0)" for d, f in ((0.0, 587.33), (0.14, 739.99), (0.28, 880.0)))
            partes.append(f"aevalsrc='0.3*({sino})':s=48000:d=3,aecho=0.8:0.7:70|130:0.3|0.2,"
                          f"pan=stereo|c0=c0|c1=c0,volume={g},adelay={int((fim['inicio'] + 0.35) * 1000)}:all=1[sino]")
            rotulos.append("[sino]")
    if not rotulos:
        raise ValueError("trilha desligada")
    mix = f"{''.join(rotulos)}amix=inputs={len(rotulos)}:normalize=0" if len(rotulos) > 1 else f"{rotulos[0]}anull"
    partes.append(f"{mix},apad,atrim=0:{total:.3f}[saida]")
    # grafo na linha de comando: o -filter_complex_script saiu do ffmpeg novo, e o -/filter_complex não existe no
    # 6.1 do Ubuntu; por isso os sons longos vão em arquivos (pasta trilha/) e o grafo só os posiciona e mistura
    ffmpeg(*entradas, "-filter_complex", ";".join(partes), "-map", "[saida]", "-ar", "48000", "-ac", "2", str(destino))
    shutil.rmtree(pasta, ignore_errors=True)


def mixar(voz: Path, trilha: Path, destino: Path) -> None:
    """Voz por cima da trilha; o limitador só segura um pico raro (a voz já vem normalizada)."""
    ffmpeg("-i", str(voz), "-i", str(trilha), "-filter_complex",
           "[0:a][1:a]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.84:attack=5:release=60:level=disabled",
           "-ar", "48000", "-ac", "2", str(destino))


def gerar(pasta: Path, log=print, so_audio: bool = False, limpeza: bool | None = None, sem_trilha: bool = False) -> Path:
    pasta = Path(pasta)
    llm.carregar_env()
    limpeza = limpeza_ligada() if limpeza is None else limpeza
    d = json.loads((pasta / "conteudo.json").read_text(encoding="utf-8"))
    if d.get("formato") != "animacao":
        raise ValueError(f"{pasta.name} não é do formato animacao")
    tmp = pasta / ".html" / "video"
    tmp.mkdir(parents=True, exist_ok=True)
    aj = ajustes_de_voz(d)

    wavs, motor = narrar(d["cenas"], aj, tmp, log)
    if motor == "gemini" and aj["motor"] != "gemini":
        log("  AVISO: a voz clonada não funcionou; este áudio usa a voz de reserva do Gemini")
    if limpeza:  # cópias limpas, fora do cache: o cache de voz continua igual
        limpos = tmp / "limpo"
        limpos.mkdir(exist_ok=True)
        for w in wavs:
            limpar_cena(w, limpos / w.name)
        wavs = [limpos / w.name for w in wavs]
    linha = linha_do_tempo(d, [duracao(w) for w in wavs], d["data"])
    (tmp / "linha.json").write_text(json.dumps(linha, ensure_ascii=False, indent=1), encoding="utf-8")
    tri = {"volume": 0.0, "transicoes": 0.0} if sem_trilha else ajustes_de_trilha(d)
    com_trilha = tri["volume"] > 0 or tri["transicoes"] > 0
    trilha_de_voz(linha, wavs, tmp / ("voz.wav" if com_trilha else "narracao.wav"), limpeza)
    if com_trilha:
        trilha_sonora(linha, tri, tmp / "trilha.wav")
        mixar(tmp / "voz.wav", tmp / "trilha.wav", tmp / "narracao.wav")
    info = {"gerado_em": datetime.now().isoformat(timespec="seconds"), "voz": motor, "ajustes": aj,
            "duracao": linha["cenas"][-1]["fim"], "cenas": len(d["cenas"])}
    if limpeza:
        info["limpeza"] = True
    if com_trilha:
        info["trilha"] = {**tri, "versao": TRILHA_VERSAO}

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
    ap.add_argument("--limpeza", action="store_true", help="tira estalos e chiado das pausas (já é o padrão)")
    ap.add_argument("--sem-limpeza", action="store_true", help="monta sem a limpeza (o mesmo que VOZ_LIMPEZA=0)")
    ap.add_argument("--importar-gravacao", metavar="AUDIO", help="narração gravada pelo autor (todas as cenas, na ordem)")
    ap.add_argument("--sem-trilha", action="store_true", help="só a voz, sem fundo nem transições (o mesmo que TRILHA=0)")
    a = ap.parse_args()
    if a.chaves:
        print(json.dumps(chaves(Path(a.pasta))))
    elif a.importar_gravacao:
        importar_gravacao(Path(a.pasta), Path(a.importar_gravacao))
    else:
        print(gerar(Path(a.pasta), so_audio=a.so_audio, limpeza=True if a.limpeza else (False if a.sem_limpeza else None),
                    sem_trilha=a.sem_trilha))
