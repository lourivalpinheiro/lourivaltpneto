"""Narra textos com a voz clonada do autor (Chatterbox Multilingual).

Roda dentro de voz/.venv (Python 3.11). Chamado por ferramentas/gerar_video.py:
    voz/.venv/Scripts/python.exe voz/falar.py --motor space --ref privado/voz/referencia.wav --entrada pedidos.json
pedidos.json = [{"texto": "...", "saida": "caminho.wav", "exageracao": 0.45, "semente": 7, "cfg": 0.5}, ...]  (os três últimos são opcionais)

Motores:
  space  Space oficial da Resemble no Hugging Face, mesmo modelo do motor local (placa de vídeo, segundos por
         cena). Usa HF_TOKEN do .env e a cota gratuita de ZeroGPU da conta, que é pequena; a amostra da voz
         é enviada ao Space a cada geração. (O Space "-pt-br" soou mais lento e sintético: evitar.)
  local  Modelo no processador deste PC (lento: minutos por cena; ~3 GB baixados na primeira vez).
A amostra da voz fica em privado/ (fora do git). O Chatterbox marca o áudio com uma marca d'água inaudível.
Itens cuja saída já existe são pulados, então uma geração interrompida continua de onde parou.
"""
import argparse
import json
import os
import re
import time
import wave

SPACE = os.environ.get("VOZ_SPACE", "ResembleAI/Chatterbox-Multilingual-TTS")  # mesmo modelo do motor local
PAUSA = 0.28  # segundos entre frases


def frases(texto: str) -> list[str]:
    # frase por frase: o modelo fica mais estável em trechos curtos
    return [f.strip() for f in re.split(r"(?<=[.!?;])\s+", texto) if f.strip()]


def juntar(partes: list[str], destino: str) -> None:
    """Junta WAVs PCM 16 bits do mesmo formato, com uma pausa curta entre eles."""
    with wave.open(partes[0]) as w:
        params = w.getparams()
    silencio = b"\x00" * (int(params.framerate * PAUSA) * params.sampwidth * params.nchannels)
    with wave.open(destino, "wb") as saida:
        saida.setparams(params)
        for n, p in enumerate(partes):
            with wave.open(p) as w:
                if (w.getframerate(), w.getsampwidth(), w.getnchannels()) != (params.framerate, params.sampwidth, params.nchannels):
                    raise RuntimeError("o Space devolveu áudios em formatos diferentes")
                saida.writeframes(w.readframes(w.getnframes()))
            if n < len(partes) - 1:
                saida.writeframes(silencio)


def motor_space(itens: list[dict], a) -> None:
    from gradio_client import Client, handle_file

    token = os.environ.get("HF_TOKEN")
    if not token:
        raise RuntimeError("sem HF_TOKEN no .env")
    cliente = Client(SPACE, token=token, verbose=False)
    ref = handle_file(a.ref)
    for n, item in enumerate(itens, 1):
        t1 = time.time()
        temporarios = []
        for f in frases(item["texto"]):
            for tentativa in range(3):
                try:
                    arq = cliente.predict(f, "pt", ref, item.get("exageracao", a.exageracao), 0.8, item.get("semente", a.semente), item.get("cfg", a.cfg),
                                          api_name="/generate_tts_audio")
                    break
                except Exception as e:
                    msg = str(e).lower()
                    if "quota" in msg or "exceeded" in msg or tentativa == 2:
                        raise RuntimeError(f"Space falhou: {e}") from e
                    time.sleep(5 * (tentativa + 1))  # fila cheia ou instabilidade: tenta de novo
            temporarios.append(arq)
        juntar(temporarios, item["saida"])
        print(f"cena {n}: {len(item['texto'].split())} palavras em {time.time() - t1:.0f} s (Space)", flush=True)


def motor_local(itens: list[dict], a) -> None:
    # o modelo é público: não usar tokens antigos salvos na máquina
    os.environ["HF_HUB_DISABLE_IMPLICIT_TOKEN"] = "1"
    import torch
    import torchaudio as ta
    from chatterbox.mtl_tts import ChatterboxMultilingualTTS

    torch.set_num_threads(os.cpu_count() or 4)
    t0 = time.time()
    modelo = ChatterboxMultilingualTTS.from_pretrained(device="cpu")
    print(f"modelo carregado em {time.time() - t0:.0f} s", flush=True)
    pausa = torch.zeros(1, int(modelo.sr * PAUSA))
    for n, item in enumerate(itens, 1):
        t1 = time.time()
        torch.manual_seed(item.get("semente", a.semente))
        partes = []
        for f in frases(item["texto"]):
            partes += [modelo.generate(f, language_id="pt", audio_prompt_path=a.ref,
                                       exaggeration=item.get("exageracao", a.exageracao), cfg_weight=item.get("cfg", a.cfg)), pausa]
        ta.save(item["saida"], torch.cat(partes[:-1], dim=1), modelo.sr)
        print(f"cena {n}: {len(item['texto'].split())} palavras em {time.time() - t1:.0f} s (PC)", flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--motor", choices=["space", "local"], default="space")
    ap.add_argument("--ref", required=True)
    ap.add_argument("--entrada", required=True)
    ap.add_argument("--exageracao", type=float, default=0.45)
    ap.add_argument("--cfg", type=float, default=0.5)
    ap.add_argument("--semente", type=int, default=7, help="fixa a semente para a voz soar igual em todas as cenas")
    a = ap.parse_args()

    itens = [i for i in json.loads(open(a.entrada, encoding="utf-8").read()) if not os.path.exists(i["saida"])]
    if itens:
        (motor_space if a.motor == "space" else motor_local)(itens, a)
