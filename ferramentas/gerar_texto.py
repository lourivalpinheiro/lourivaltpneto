"""Gera o texto de um post/carrossel/reels com IA (Gemini/Groq, com troca automática).

A ordem dos modelos vem de LLM_MODELOS no .env (veja ferramentas/llm.py).
"""
import json

import llm

TIPOS = {"capa", "texto", "citacao", "final"}

SISTEMA = """Você escreve conteúdo cristão para o Instagram de um jovem presbiteriano, membro da Igreja Presbiteriana do Brasil (IPB). O objetivo do perfil é proclamar o evangelho com fidelidade às Escrituras e à fé reformada.

REGRAS DE CONTEÚDO
- Teologia reformada confessional: Confissão de Fé de Westminster (CFW), Catecismo Maior e Breve Catecismo de Westminster (BCW). As confissões são padrões subordinados à Bíblia.
- Cristocêntrico: todo conteúdo precisa mostrar explicitamente como o tema aponta para a pessoa e a obra de Jesus Cristo (encarnação, cruz, ressurreição, graça).
- Bíblia: Almeida Revista e Atualizada (ARA). Cite literalmente apenas os textos listados em BASE. Se não tiver certeza absoluta da redação exata da ARA, NÃO use aspas: parafraseie e indique a referência.
- Nunca invente fatos históricos, datas, nomes, números ou citações de autores. Use apenas os fatos dados em NOTAS.
- Não cite nomes de igrejas locais nem de pessoas vivas.
- Português do Brasil. Tom pastoral, claro e acolhedor, acessível a quem está longe da igreja; sem gírias e sem jargão sem explicação. Firmeza na verdade, mansidão no tom.
- Sem emojis nos slides. Na legenda, no máximo 3 emojis.

SAÍDA: responda SOMENTE com um objeto JSON válido."""

FORMATO_SLIDES = """FORMATO DO JSON (post e carrossel)
{
  "slides": [ ...slides... ],
  "legenda": "texto da legenda",
  "verificar": ["cada citação literal (Bíblia ou catecismo) que um humano deve conferir, com a referência"]
}
Tipos de slide e limites (respeite os limites, o texto precisa caber na arte):
- {"tipo":"capa","etiqueta":"até 4 palavras","titulo":"até 7 palavras","subtitulo":"até 22 palavras"}
- {"tipo":"texto","etiqueta":"opcional, até 3 palavras","titulo":"até 7 palavras","corpo":"até 45 palavras; parágrafos separados por \\n\\n","versiculo":"opcional, até 30 palavras","referencia":"obrigatória se houver versiculo"}
- {"tipo":"citacao","etiqueta":"opcional, até 5 palavras","texto":"até 35 palavras","referencia":"ex.: João 1.14"}
- {"tipo":"final","titulo":"até 7 palavras","corpo":"até 25 palavras","chamada":"até 12 palavras (salvar, enviar, comentar ou ir ao culto)"}
Em cada título, marque UMA palavra-chave com asteriscos, ex.: "Para que você *existe*?".
Campo opcional "tema": "claro" em no máximo 2 slides do carrossel (os demais ficam escuros).
- POST: exatamente 1 slide, do tipo "citacao" (o texto bíblico central) com etiqueta curta. A reflexão vai na legenda.
- CARROSSEL: 6 a 8 slides; o primeiro é "capa", o último é "final"; um slide deixa Cristo explícito.

LEGENDA: 1) gancho de uma linha; 2) desenvolvimento em 3 a 6 linhas curtas; 3) onde isso aponta para Cristo; 4) chamada; 5) a linha "Textos bíblicos: Almeida Revista e Atualizada (ARA)."; 6) 3 a 5 hashtags."""

FORMATO_REELS = """FORMATO DO JSON (reels — o autor grava falando para a câmera)
{
  "roteiro_md": "roteiro em Markdown: título, duração alvo (45 a 60 s) e uma tabela | Tempo | Fala (guia) | Texto na tela |. Os 3 primeiros segundos são um gancho forte. Termine com uma chamada. Depois da tabela, 3 dicas curtas de gravação.",
  "legenda": "legenda do reels, mesma estrutura das legendas de post",
  "verificar": ["citações literais para conferir"]
}"""


def gerar(entrada: dict, exemplo: dict | None = None, instrucoes: str = "", log=print) -> dict:
    """entrada: linha do calendário (data, dia, formato, serie, tema, base, ocasiao_ipb, notas)."""
    formato = entrada["formato"]
    pedido = [
        f"FORMATO: {formato}",
        f"DATA: {entrada['data']} ({entrada.get('dia', '')})",
        f"SÉRIE: {entrada.get('serie', '')}",
        f"TEMA: {entrada['tema']}",
        f"BASE: {entrada.get('base') or '(escolha um único texto bíblico central e diga qual)'}",
    ]
    if entrada.get("ocasiao_ipb"):
        pedido.append(f"DATA DO CALENDÁRIO OFICIAL DA IPB: {entrada['ocasiao_ipb']}")
    if entrada.get("notas"):
        pedido.append(f"NOTAS (fatos e orientações confiáveis): {entrada['notas']}")
    if (entrada.get("base") or "").startswith("BCW"):
        pedido.append("A série percorre o Breve Catecismo de Westminster: explique as perguntas indicadas, "
                      "sem reproduzir respostas longas literalmente se não tiver certeza da tradução.")
    if instrucoes:
        pedido.append(f"INSTRUÇÕES DO AUTOR (siga, sem violar as regras de conteúdo): {instrucoes}")
    msgs = [{"role": "system", "content": SISTEMA + "\n\n" + (FORMATO_REELS if formato == "reels" else FORMATO_SLIDES)}]
    if exemplo and formato != "reels":
        msgs.append({"role": "user", "content": "Exemplo de um carrossel aprovado (estilo e tamanho de texto):\n"
                     + json.dumps(exemplo, ensure_ascii=False)})
        msgs.append({"role": "assistant", "content": "Entendido. Envie o pedido."})
    msgs.append({"role": "user", "content": "\n".join(pedido)})

    erro = None
    for _ in range(3):
        if erro:
            msgs.append({"role": "user", "content": f"O JSON anterior tem um problema: {erro}. Corrija e responda só com o JSON."})
        texto, usado = llm.completar(msgs, json_mode=True, log=log)
        try:
            dados = json.loads(texto.strip().removeprefix("```json").removesuffix("```"))
            erro = validar(dados, formato)
        except json.JSONDecodeError as e:
            erro = f"JSON inválido ({e})"
        if not erro:
            dados["modelo"] = usado
            return dados
        msgs.append({"role": "assistant", "content": texto})
    raise RuntimeError(f"A IA não gerou um JSON válido: {erro}")

def validar(d: dict, formato: str) -> str | None:
    if not isinstance(d.get("legenda"), str) or not d["legenda"].strip():
        return "falta 'legenda'"
    if formato == "reels":
        return None if isinstance(d.get("roteiro_md"), str) and d["roteiro_md"].strip() else "falta 'roteiro_md'"
    slides = d.get("slides")
    if not isinstance(slides, list) or not slides:
        return "falta a lista 'slides'"
    if formato == "post" and len(slides) != 1:
        return "post deve ter exatamente 1 slide"
    if formato == "carrossel" and not (5 <= len(slides) <= 9):
        return "carrossel deve ter de 6 a 8 slides"
    for i, s in enumerate(slides, 1):
        t = s.get("tipo")
        if t not in TIPOS:
            return f"slide {i}: tipo '{t}' inválido"
        obrig = {"capa": ["titulo"], "texto": ["titulo", "corpo"], "citacao": ["texto", "referencia"],
                 "final": ["titulo"]}[t]
        for campo in obrig:
            if not str(s.get(campo, "")).strip():
                return f"slide {i} ({t}): falta '{campo}'"
        for campo, lim in LIMITES.items():
            n = len(str(s.get(campo, "")).split())
            if n > lim:
                return f"slide {i}: o campo '{campo}' tem {n} palavras; encurte para no máximo {lim}"
    return None


# limites com uma pequena folga sobre o que o prompt pede
LIMITES = {"titulo": 10, "subtitulo": 28, "corpo": 55, "versiculo": 38, "texto": 42, "chamada": 15, "etiqueta": 6}
