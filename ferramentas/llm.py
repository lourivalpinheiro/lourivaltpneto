"""Chamada a modelos de linguagem com troca automática.

Percorre a cadeia LLM_MODELOS (do .env) na ordem. Se um modelo esgotar a cota,
não existir ou falhar, passa para o próximo. Só usa a biblioteca padrão do Python,
para funcionar também na tarefa agendada do Windows.

Formato de LLM_MODELOS: provedor:modelo separados por vírgula, por exemplo
    gemini:gemini-flash-latest,gemini:gemini-2.5-flash,groq:openai/gpt-oss-120b

Teste:
    python ferramentas/llm.py
"""
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PADRAO = ",".join([
    "gemini:gemini-3.5-flash",
    "gemini:gemini-3-flash-preview",
    "gemini:gemini-flash-latest",
    "gemini:gemini-flash-lite-latest",
    "gemini:gemini-3.1-flash-lite",
    "groq:openai/gpt-oss-120b",
    "groq:qwen/qwen3.8-27b",
    "groq:openai/gpt-oss-20b",
])
_fora = set()  # modelos que já falharam nesta execução


class SemCota(Exception):
    pass


class ModeloIndisponivel(Exception):
    pass


def carregar_env() -> None:
    arq = RAIZ / ".env"
    if not arq.exists():
        return
    for linha in arq.read_text(encoding="utf-8").splitlines():
        linha = linha.strip()
        if linha and not linha.startswith("#") and "=" in linha:
            k, v = linha.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def cadeia() -> list[tuple[str, str]]:
    itens = []
    for item in (os.environ.get("LLM_MODELOS") or PADRAO).split(","):
        if ":" in item:
            prov, mod = item.strip().split(":", 1)
            chave = {"gemini": "GEMINI_API_KEY", "groq": "GROQ_API_KEY"}.get(prov)
            if chave and os.environ.get(chave):
                itens.append((prov, mod))
    if not itens:
        raise RuntimeError("Nenhum modelo disponível: confira GEMINI_API_KEY / GROQ_API_KEY no .env")
    return itens


def _post(url: str, corpo: dict, headers: dict) -> dict:
    req = urllib.request.Request(url, data=json.dumps(corpo).encode(), method="POST",
                                 headers={"Content-Type": "application/json",
                                          "User-Agent": "gerador-posts/1.0", **headers})
    for tentativa in range(2):
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            detalhe = e.read().decode(errors="replace")[:300]
            espera = float(e.headers.get("retry-after") or 0)
            if e.code == 429:
                # limite por minuto curto: espera uma vez; cota esgotada: próximo modelo
                if tentativa == 0 and 0 < espera <= 20:
                    time.sleep(espera)
                    continue
                raise SemCota(detalhe) from None
            if e.code in (400, 404) and ("not found" in detalhe.lower() or "model" in detalhe.lower()):
                raise ModeloIndisponivel(detalhe) from None
            if e.code in (401, 403):
                raise ModeloIndisponivel(f"chave recusada: {detalhe}") from None
            if e.code >= 500 and tentativa == 0:
                time.sleep(5)
                continue
            raise ModeloIndisponivel(f"HTTP {e.code}: {detalhe}") from None
        except (urllib.error.URLError, TimeoutError) as e:  # lento ou fora do ar: próximo modelo
            raise ModeloIndisponivel(str(e)) from None
    raise ModeloIndisponivel("sem resposta")


def _gemini(modelo: str, msgs: list[dict], json_mode: bool) -> str:
    sistema = "\n\n".join(m["content"] for m in msgs if m["role"] == "system")
    contents = [{"role": "model" if m["role"] == "assistant" else "user", "parts": [{"text": m["content"]}]}
                for m in msgs if m["role"] != "system"]
    cfg = {"temperature": 0.6, "maxOutputTokens": 8192}
    if json_mode:
        cfg["responseMimeType"] = "application/json"
    corpo = {"contents": contents, "generationConfig": cfg}
    if sistema:
        corpo["systemInstruction"] = {"parts": [{"text": sistema}]}
    r = _post(f"https://generativelanguage.googleapis.com/v1beta/models/{modelo}:generateContent",
              corpo, {"x-goog-api-key": os.environ["GEMINI_API_KEY"]})
    partes = r.get("candidates", [{}])[0].get("content", {}).get("parts", [])
    texto = "".join(p.get("text", "") for p in partes if not p.get("thought"))
    if not texto:
        raise ModeloIndisponivel(f"resposta vazia ({r.get('promptFeedback') or r.get('candidates', [{}])[0].get('finishReason')})")
    return texto


def _groq(modelo: str, msgs: list[dict], json_mode: bool) -> str:
    corpo = {"model": modelo, "messages": msgs, "temperature": 0.6, "max_completion_tokens": 8000}
    if json_mode:
        corpo["response_format"] = {"type": "json_object"}
    r = _post("https://api.groq.com/openai/v1/chat/completions", corpo,
              {"Authorization": f"Bearer {os.environ['GROQ_API_KEY']}"})
    return r["choices"][0]["message"]["content"]


def completar(msgs: list[dict], json_mode: bool = True, log=print) -> tuple[str, str]:
    """Devolve (texto, 'provedor:modelo'). msgs no formato [{'role','content'}]."""
    erros = []
    for prov, mod in cadeia():
        nome = f"{prov}:{mod}"
        if nome in _fora:
            continue
        try:
            texto = (_gemini if prov == "gemini" else _groq)(mod, msgs, json_mode)
            return texto, nome
        except SemCota as e:
            log(f"  {nome}: cota esgotada, passando para o próximo modelo")
            erros.append(f"{nome}: sem cota")
            _fora.add(nome)
        except ModeloIndisponivel as e:
            log(f"  {nome}: indisponível ({str(e)[:120]}), passando para o próximo")
            erros.append(f"{nome}: {str(e)[:120]}")
            _fora.add(nome)
    raise RuntimeError("Todos os modelos falharam: " + " | ".join(erros))


if __name__ == "__main__":
    carregar_env()
    print("Cadeia:", ", ".join(f"{p}:{m}" for p, m in cadeia()))
    texto, usado = completar([{"role": "user", "content": 'Responda só com o JSON {"ok": true}'}])
    print("Respondeu:", usado, texto.strip()[:80])
