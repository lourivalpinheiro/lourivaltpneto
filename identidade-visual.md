# Identidade visual — @lourivaltpneto

Inspirada na identidade da Igreja Presbiteriana do Brasil (site oficial ipb.org.br), **sem usar a logo nem a sarça ardente**. O objetivo é que os posts "conversem" com a IPB sem parecerem comunicação oficial da denominação.

## Paleta

| Nome | Hex | Uso |
|---|---|---|
| Verde IPB profundo | `#0D5131` | Fundo principal dos posts escuros |
| Verde floresta | `#063A23` | Gradiente / sombra do fundo |
| Verde institucional | `#006C3E` | Detalhes, linhas, ícones |
| Verde sálvia | `#3C816A` | Textos secundários, divisores |
| Lima (destaque) | `#B9D532` | Palavra-chave do título, etiquetas, setas — usar pouco |
| Marfim | `#F4F1E8` | Fundo dos slides claros |
| Grafite | `#1B1F1D` | Texto sobre fundo claro |

Regra de ouro: **no máximo uma palavra/elemento em lima por slide**. O verde-limão chama a atenção justamente por aparecer pouco.

## Tipografia

- **Títulos:** Archivo (pesada e levemente condensada; no layout "gigante", caixa alta bem condensada). A mesma fonte dos reels animados.
- **Texto:** Inter.
- **Destaque:** a palavra entre `*asteriscos*` no título fica em verde-limão; sobre o marfim, vira um marca-texto limão (limão em letra sobre fundo claro não se lê).
- **Etiquetas:** Inter em caixa alta, espaçamento largo, dentro de uma pílula.

## Layouts dos posts e carrosséis

Oito composições dentro da mesma identidade (`ferramentas/gerar_posts.py` e `ferramentas/estilo.css`). Um post usa um só layout em todos os slides.

| Layout | Cara |
|---|---|
| curva | clássico: fundo verde em degradê com a linha curva em limão |
| faixa | bloco verde em cima e marfim embaixo, com borda em onda |
| circulo | anéis de luz atrás do texto, tudo centralizado |
| marfim | papel marfim, régua verde à esquerda, visual de livro |
| simbolo | desenho grande em traço fino: cruz vazia, Bíblia, lâmpada, trigo, estrela, coroa ou broto |
| grade | papel pontilhado, bloco limão com o número e rodapé verde |
| gigante | cartaz: título enorme em caixa alta e número vazado |
| moldura | cartão marfim sobre o verde, etiqueta presa na borda |

- **Escolha automática e fixa pela data:** terças, quintas e domingos seguem a sequência da tabela, então vizinhos no calendário nunca repetem; datas especiais em outros dias escolhem um layout diferente dos vizinhos. O mesmo post gera sempre a mesma arte.
- **Para fixar um layout:** `"layout": "faixa"` no `conteudo.json` (e, no layout simbolo, `"simbolo": "cruz"`). No painel, basta pedir ao assistente ("troque o layout do post de domingo" ou "quero outro layout").
- **Amostras sem mexer no post:** `python ferramentas/gerar_posts.py --amostra pasta_saida --layout grade posts/...`
- **Regra teológica:** nenhum desenho representa Deus, Jesus ou o Espírito Santo (Catecismo Maior, P. 109). Só objetos-símbolo, sem pomba e sem figuras.

## Formatos

| Formato | Tamanho | Observação |
|---|---|---|
| Post / carrossel | 1080 × 1350 (4:5) | Ocupa mais espaço no feed |
| Reels / stories | 1080 × 1920 (9:16) | Manter texto longe das bordas (250 px em cima e embaixo) |
| Capa do reels | 1080 × 1920, com o centro 1080 × 1350 legível | O feed corta a capa em 4:5 |

## Elementos recorrentes

- Linha curva fina em lima atravessando o fundo (eco das linhas do site da IPB), no layout curva.
- Rodapé: `@lourivaltpneto` à esquerda, contador `2/7` à direita nos carrosséis.
- Referência bíblica sempre visível e no formato `Jo 1.14` (padrão das Bíblias em português).
- Versão bíblica padrão: **Almeida Revista e Atualizada (ARA)**, indicada na legenda.
