"""Gera o texto de um post/carrossel/reels com IA (Gemini/Groq, com troca automática).

A ordem dos modelos vem de LLM_MODELOS no .env (veja ferramentas/llm.py).
"""
import json
import re
from pathlib import Path

import llm

# personalidade do autor (tirada da fala e das legendas dele); o assistente do painel tem uma cópia curta em painel/src/lib/server/agente.ts
ESTILO = (Path(__file__).parent / "estilo_autor.md").read_text(encoding="utf-8").strip()

TIPOS = {"capa", "texto", "citacao", "final"}

SISTEMA = """Você escreve conteúdo cristão para o Instagram de um jovem presbiteriano, membro da Igreja Presbiteriana do Brasil (IPB). O objetivo do perfil é proclamar o evangelho com fidelidade às Escrituras e à fé reformada.

REGRAS DE CONTEÚDO
- Teologia reformada confessional: Confissão de Fé de Westminster (CFW), Catecismo Maior e Breve Catecismo de Westminster (BCW). As confissões são padrões subordinados à Bíblia.
- Cristocêntrico: todo conteúdo precisa mostrar explicitamente como o tema aponta para a pessoa e a obra de Jesus Cristo (encarnação, cruz, ressurreição, graça).
- Bíblia: Almeida Revista e Atualizada (ARA). Cite literalmente apenas os textos listados em BASE, e no máximo UMA citação literal por post. Se não tiver certeza absoluta da redação exata da ARA, NÃO use aspas: parafraseie e indique a referência.
- Nunca invente fatos históricos, datas, nomes, números ou citações de autores. Use apenas os fatos dados em NOTAS.
- Não cite nomes de igrejas locais nem de pessoas vivas.
- Português do Brasil. Tom de testemunho de um membro da igreja (o autor NÃO é pastor): claro, simples e acolhedor, acessível a quem está longe da igreja; sem gírias e sem jargão. Firmeza na verdade, mansidão no tom.
- Profundidade baixa: uma ideia central, sem aprofundamento teológico. Só o que o autor conseguiria explicar com as próprias palavras.
- Sem abreviações no que é publicado (livros por extenso, nada de "P. 98", "cap.", "BCW", "CFW", "ARA").
- Sem emojis nos slides. Na legenda, no máximo 1 emoji, escolhido com critério (favoritos: 💚 🌱 ✝️ 🙏).

{ESTILO}

SAÍDA: responda SOMENTE com um objeto JSON válido."""

SISTEMA = SISTEMA.replace("{ESTILO}", ESTILO)

PARA_VOCE = """
CAMPO OBRIGATÓRIO "para_voce" (vai só para o autor, NUNCA é publicado):
"para_voce": {
  "resumo": "2 a 4 frases simples: o que o post quer dizer e por que isso é verdade, para o autor entender antes de aprovar",
  "perguntas": [{"pergunta": "pergunta que um seguidor poderia fazer nos comentários", "resposta": "resposta curta e simples, que o autor consiga dar com as próprias palavras"}],
  "pastor": "1 frase: até onde o autor pode ir e a partir de que ponto é melhor dizer 'vou conversar com o meu pastor sobre isso'"
}
Inclua de 2 a 3 perguntas. Seja honesto: se o tema tiver pontos debatidos, diga isso no resumo."""

FORMATO_SLIDES = """FORMATO DO JSON (post e carrossel)
{
  "slides": [ ...slides... ],
  "legenda": "texto da legenda",
  "verificar": ["cada citação literal (Bíblia ou catecismo) que um humano deve conferir, com a referência"],
  "para_voce": {...}
}
Tipos de slide e limites (respeite os limites, o texto precisa caber na arte):
- {"tipo":"capa","etiqueta":"até 4 palavras","titulo":"até 7 palavras","subtitulo":"até 22 palavras"}
- {"tipo":"texto","etiqueta":"opcional, até 3 palavras","titulo":"até 7 palavras","corpo":"até 45 palavras; parágrafos separados por \\n\\n","versiculo":"opcional, até 30 palavras","referencia":"obrigatória se houver versiculo"}
- {"tipo":"citacao","etiqueta":"opcional, até 5 palavras","texto":"até 35 palavras","referencia":"ex.: João 1.14"}
- {"tipo":"final","titulo":"até 7 palavras","corpo":"até 25 palavras","chamada":"até 12 palavras (salvar, enviar, comentar ou ir ao culto)"}
Em cada título, marque UMA palavra-chave com asteriscos, ex.: "Para que você *existe*?".
Campo opcional "tema": "claro" em no máximo 2 slides do carrossel (os demais ficam escuros).
- POST: exatamente 1 slide, do tipo "citacao" (o texto bíblico central) com etiqueta curta. A reflexão vai na legenda.
- CARROSSEL: 6 a 8 slides; o primeiro é "capa", o último é "final"; um slide deixa Cristo explícito. Linguagem simples em todos os slides; no máximo um slide com citação literal.

LEGENDA (na VOZ DO AUTOR): 1) abertura direta e sóbria, de uma linha; 2) desenvolvimento em 2 a 4 parágrafos curtos, simples, em tom de testemunho; 3) onde isso aponta para Cristo; 4) fechamento sereno (pedido de oração, convite geral ou frase de esperança; nada de programação de igreja local, a não ser que as INSTRUÇÕES DO AUTOR peçam um convite: aí use só os detalhes dados em NOTAS ou nas instruções, sem inventar dia, horário ou lugar); 5) 3 a 5 hashtags. Não escreva a linha da versão bíblica. No máximo uma citação literal (entre aspas) na legenda."""
FORMATO_SLIDES += PARA_VOCE

FORMATO_REELS_BASE = """FORMATO DO JSON (reels — o autor grava falando para a câmera)
{
  "roteiro_md": "roteiro em Markdown: título, duração alvo (45 a 60 s) e uma tabela | Tempo | Fala (guia) | Texto na tela |. Os 3 primeiros segundos são um gancho forte. Termine com uma chamada. Depois da tabela, 3 dicas curtas de gravação.",
  "legenda": "legenda do reels, mesma estrutura das legendas de post",
  "verificar": ["citações literais para conferir"],
  "para_voce": {...}
}"""
FORMATO_REELS = FORMATO_REELS_BASE + PARA_VOCE

# Ilustrações disponíveis no motor de animação (ferramentas/animacao/cena.html).
# Nenhuma representa Deus, Jesus ou o Espírito Santo (Catecismo Maior, P. 109).
VISUAIS = {
    "pergunta": "ponto de interrogação (abrir com uma pergunta)",
    "pessoa": "uma pessoa diante do sol nascente (o ser humano, você, propósito)",
    "multidao": "um grupo de pessoas diferentes (humanidade, comunidade, todos)",
    "criacao": "colinas, árvore, sol e pássaros (criação, natureza, Gênesis)",
    "cruz": "cruz vazia num monte com sol (morte de Cristo, expiação)",
    "tumulo_vazio": "túmulo vazio com a pedra rolando e luz (ressurreição)",
    "biblia": "Bíblia aberta com páginas virando (Escritura, Palavra)",
    "coroa": "coroa com joias (reino, realeza de Cristo, glória)",
    "coracao": "coração pulsando (amor, coração humano, afeições)",
    "luz": "círculos de luz e raios (glória, santidade, presença de Deus sem figura)",
    "caminho": "estrada até o horizonte com alguém caminhando (vida cristã, jornada)",
    "correntes": "corrente se partindo (pecado, escravidão, libertação)",
    "balanca": "balança (justiça, juízo, lei)",
    "tabuas": "duas tábuas de pedra (Dez Mandamentos, lei de Deus)",
    "pao_calice": "pão e cálice (Ceia do Senhor, sacramento)",
    "agua": "ondas e uma gota (batismo, purificação)",
    "mundo": "globo girando com pessoas em órbita (missões, nações)",
    "igreja": "templo simples com pessoas chegando (igreja, culto, comunhão)",
    "trono": "trono vazio sob luz (soberania de Deus, sem figura)",
    "estrela": "estrela sobre uma cidade à noite (Natal, encarnação, Belém)",
    "lampada": "lamparina acesa iluminando o caminho (Sl 119.105, direção)",
    "ovelha": "ovelha e cajado (pastor, cuidado, Sl 23)",
    "versiculo": "aspas grandes e a referência bíblica (para ler um versículo)",
    "texto": "só tipografia grande, sem ilustração (frase de impacto)",
}

FORMATO_ANIMACAO = """FORMATO DO JSON (reels animado e narrado, estilo vídeo explicativo, 60 a 80 segundos)
{
  "titulo": "até 7 palavras",
  "etiqueta": "até 5 palavras, ex.: Breve Catecismo · Pergunta 1",
  "cenas": [
    {"narracao": "o que a voz fala nesta cena: 1 ou 2 frases curtas, até 32 palavras",
     "texto": "2 a 6 palavras que aparecem grandes na tela (resumo da cena, não repita a narração inteira)",
     "destaque": "1 ou 2 palavras de 'texto' para destacar",
     "visual": "uma das ilustrações da lista",
     "referencia": "só quando visual = versiculo, ex.: 1 Coríntios 10.31"}
  ],
  "legenda": "legenda do reels, mesma estrutura das legendas de post",
  "verificar": ["citações literais para conferir"],
  "para_voce": {...}
}
REGRAS DA ANIMAÇÃO
- 8 a 11 cenas; a narração somada fica entre 140 e 190 palavras.
- Cena 1: gancho forte em forma de pergunta ou contraste (o espectador decide em 2 segundos se continua). Seu "texto" é o título.
- Escrita para ser OUVIDA: frases curtas, ordem direta, tom de conversa com um amigo, sem parênteses, siglas ou abreviações.
  Escreva números e referências por extenso na narração (ex.: "em Primeira Coríntios, capítulo dez"). Na tela ("texto"/"referencia") use a forma curta.
- Varie os visuais (não repita o mesmo em cenas seguidas) e escolha o que combina com a ideia de cada cena.
- Uma cena deixa explícita a pessoa e a obra de Cristo. A penúltima ou última cena aplica à vida de quem assiste.
- Nunca descreva Deus, Jesus ou o Espírito Santo como figura visível.
- Mesmo nível dos posts: uma ideia central, linguagem simples, no máximo uma citação literal em toda a narração.
VISUAIS DISPONÍVEIS:
""" + "\n".join(f"- {k}: {v}" for k, v in VISUAIS.items()) + PARA_VOCE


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
        pedido.append("A série percorre o Breve Catecismo de Westminster: explique a ideia da pergunta indicada em palavras simples, "
                      "como quem conta o que aprendeu. Não reproduza a resposta inteira; no máximo um trecho curto, sem número de pergunta.")
    if instrucoes:
        pedido.append(f"INSTRUÇÕES DO AUTOR (siga, sem violar as regras de conteúdo): {instrucoes}")
    msgs = [{"role": "system", "content": SISTEMA + "\n\n" + {"reels": FORMATO_REELS, "animacao": FORMATO_ANIMACAO}.get(formato, FORMATO_SLIDES)}]
    if exemplo and formato not in ("reels", "animacao"):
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

ABREVIACOES = re.compile(
    r"\b(?:P|Perg|cap|Cap)\.\s?[\dIVX]|\b(?:BCW|CFW|CMW|ARA|ARC|NVI)\b|"
    r"\b(?:[1-3]\s?)?(?:Gn|Ex|Lv|Nm|Dt|Js|Jz|Rt|Sm|Rs|Cr|Ed|Ne|Et|Sl|Pv|Ec|Ct|Is|Jr|Lm|Ez|Dn|Os|Jl|Am|Ob|Jn|Mq|Na|Hc|Sf|Ag|Zc|Ml|"
    r"Mt|Mc|Lc|Jo|At|Rm|Co|Gl|Ef|Fp|Cl|Ts|Tm|Tt|Fm|Hb|Tg|Pe|Jd|Ap)\.?\s\d{1,3}[.:]\d")


def checar_texto_publicado(texto: str, onde: str) -> str | None:
    m = ABREVIACOES.search(texto)
    if m:
        return f"{onde}: abreviação '{m.group(0).strip()}'; escreva por extenso (ex.: 'João 5.39', 'pergunta 98', 'capítulo 1')"
    aspas = len(re.findall(r'"[^"]{12,}"', texto)) + len(re.findall(r"“[^”]{12,}”", texto))
    if aspas > 1:
        return f"{onde}: {aspas} citações literais; deixe no máximo uma"
    return None


def validar_para_voce(d: dict) -> str | None:
    pv = d.get("para_voce")
    if not isinstance(pv, dict) or not str(pv.get("resumo", "")).strip():
        return "falta 'para_voce' com 'resumo'"
    pergs = pv.get("perguntas")
    if not isinstance(pergs, list) or len(pergs) < 2 or not all(str(q.get("pergunta", "")).strip() and str(q.get("resposta", "")).strip() for q in pergs):
        return "'para_voce.perguntas' precisa de 2 a 3 itens com 'pergunta' e 'resposta'"
    if not str(pv.get("pastor", "")).strip():
        return "falta 'para_voce.pastor'"
    return None


def validar(d: dict, formato: str) -> str | None:
    if not isinstance(d.get("legenda"), str) or not d["legenda"].strip():
        return "falta 'legenda'"
    erro = validar_para_voce(d) or checar_texto_publicado(d["legenda"], "legenda")
    if erro:
        return erro
    if formato == "reels":
        return None if isinstance(d.get("roteiro_md"), str) and d["roteiro_md"].strip() else "falta 'roteiro_md'"
    if formato == "animacao":
        return validar_animacao(d)
    slides = d.get("slides")
    if not isinstance(slides, list) or not slides:
        return "falta a lista 'slides'"
    if formato == "post" and len(slides) != 1:
        return "post deve ter exatamente 1 slide"
    if formato == "carrossel":
        if not 6 <= len(slides) <= 8:
            return f"carrossel deve ter de 6 a 8 slides (veio com {len(slides)})"
        if slides[0].get("tipo") != "capa":
            return "carrossel: o primeiro slide deve ser do tipo 'capa'"
        if slides[-1].get("tipo") != "final":
            return "carrossel: o último slide deve ser do tipo 'final'"
    for i, s in enumerate(slides, 1):
        t = s.get("tipo")
        if t not in TIPOS:
            return f"slide {i}: tipo '{t}' inválido"
        obrig = {"capa": ["titulo"], "texto": ["titulo", "corpo"], "citacao": ["texto", "referencia"],
                 "final": ["titulo"]}[t]
        for campo in obrig:
            if not str(s.get(campo, "")).strip():
                return f"slide {i} ({t}): falta '{campo}'"
        for campo in ("titulo", "subtitulo", "corpo", "versiculo", "texto", "chamada", "etiqueta"):
            if s.get(campo) and (e := checar_texto_publicado(str(s[campo]), f"slide {i}, '{campo}'")) and "abreviação" in e:
                return e
        for campo, lim in LIMITES.items():
            n = len(str(s.get(campo, "")).split())
            if n > lim:
                return f"slide {i}: o campo '{campo}' tem {n} palavras; encurte para no máximo {lim}"
    return None


# limites com uma pequena folga sobre o que o prompt pede
LIMITES = {"titulo": 10, "subtitulo": 28, "corpo": 55, "versiculo": 38, "texto": 42, "chamada": 15, "etiqueta": 6}


def validar_animacao(d: dict) -> str | None:
    cenas = d.get("cenas")
    if not str(d.get("titulo", "")).strip():
        return "falta 'titulo'"
    if not isinstance(cenas, list) or not 7 <= len(cenas) <= 12:
        return "a animação precisa de 8 a 11 cenas"
    total = 0
    for i, c in enumerate(cenas, 1):
        for campo in ("narracao", "texto", "visual"):
            if not str(c.get(campo, "")).strip():
                return f"cena {i}: falta '{campo}'"
        if c["visual"] not in VISUAIS:
            return f"cena {i}: visual '{c['visual']}' não existe; use um destes: {', '.join(VISUAIS)}"
        if c["visual"] == "versiculo" and not str(c.get("referencia", "")).strip():
            return f"cena {i}: visual 'versiculo' precisa de 'referencia'"
        n = len(c["narracao"].split())
        if n > 40:
            return f"cena {i}: narração com {n} palavras; encurte para no máximo 32"
        if len(c["texto"].split()) > 8:
            return f"cena {i}: 'texto' tem mais de 6 palavras"
        total += n
    if not 120 <= total <= 215:
        return f"a narração somada tem {total} palavras; ajuste para 140 a 190"
    return None
