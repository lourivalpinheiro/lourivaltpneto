# @lourivaltpneto — conteúdo

Perfil de proclamação do evangelho a partir da fé reformada (IPB).

## Como funciona

1. **Calendário** — `calendario/2026-12.csv` e `calendario/2027.csv` (abrem no Excel). Posts às terças, quintas e domingos, mais as datas do Calendário Oficial de Datas Comemorativas da IPB 2027 no próprio dia. Versão para leitura: `calendario/2027.md`.
2. **Rotina automática** — toda **terça, quinta e domingo às 7h** o Windows roda `ferramentas/rotina.py` (tarefa "Posts lourivaltpneto - rotina"). Ela:
   - escreve com IA (Gemini, e Groq de reserva) o texto dos próximos 14 dias que ainda não têm texto;
   - gera as **artes** dos próximos 7 dias (os **vídeos animados** ficam com o GitHub Actions; `VIDEO_ONDE=pc` no `.env` volta a gerá-los no PC);
   - atualiza o **`pauta.md`**.
   Se o computador estiver desligado às 7h, ela roda quando ligar.
3. **Revisão (você)** — no **painel** (https://lourivaltpneto-painel.vercel.app): confira versículos e citações, ajuste a legenda e clique em **Aprovar**.
4. **Publicação** — por enquanto manual (baixe a arte ou o vídeo no painel); depois via Composio.

Tudo que a IA escreve começa como **rascunho**. Modelos de IA às vezes erram a redação de versículos e catecismos: nada vai ao ar sem a sua conferência.

## Quintas: reels animados narrados

Às quintas o formato é `animacao`: um vídeo 1080×1920 de 60 a 90 s, com ilustrações geométricas coloridas, texto cinético e legenda, narrado com a **sua voz clonada**. A série atual percorre o Breve Catecismo.

- A IA escreve as cenas (narração, texto na tela, ilustração) em `conteudo.json`.
- `ferramentas/gerar_video.py` narra cada cena com a voz clonada pelo **Chatterbox** (modelo aberto) no Space oficial da Resemble no Hugging Face (`HF_TOKEN` no `.env`, cota gratuita de placa de vídeo; a amostra da voz é enviada ao Space; quando a cota acaba, o próprio PC termina as cenas que faltam com o mesmo modelo, mais devagar; por último, a voz do Gemini), monta a linha do tempo e renderiza `ferramentas/animacao/cena.html` quadro a quadro no Edge.
- A amostra da sua voz fica em `privado/voz/referencia.wav`, **fora do git**. Se a voz clonada falhar, entra a voz do Gemini como reserva.
- Nenhuma ilustração representa Deus, Jesus ou o Espírito Santo (Catecismo Maior, P. 109): só símbolos (cruz vazia, túmulo vazio, Bíblia, coroa, luz) e pessoas comuns.
- No painel você ouve o vídeo, edita a narração ou o texto de cada cena e pede um vídeo novo. Só as cenas alteradas são narradas de novo.
- **Só a narração**: o botão "Só a narração" (ou o assistente) gera apenas o áudio, mais rápido, para você ouvir antes do vídeo.
- **Editar o áudio pelo assistente**: regravar uma frase que saiu estranha (outra tomada só daquela cena), corrigir uma pronúncia sem mudar a legenda (`pronuncia` da cena), deixar a voz mais calma ou mais enfática, mais lenta ou mais rápida. Esses ajustes ficam em `conteudo.json` (`voz` e, por cena, `pronuncia` e `tomada`).

```powershell
python ferramentas/gerar_video.py posts/2026-12-10_para-que-voce-existe
python ferramentas/gerar_video.py posts/2026-12-10_para-que-voce-existe --so-audio
```

### Vídeos no GitHub Actions

Vídeos e narrações rodam no GitHub Actions (`.github/workflows/gerar-video.yml`), sem depender do PC ligado:

1. O painel ou o assistente põe o pedido na fila (`gerar_video` ou `gerar_audio`, marcado `onde: nuvem`) e avisa o GitHub na hora (precisa de `GITHUB_DISPARO_TOKEN` na Vercel; sem ele, o workflow confere a fila a cada 15 minutos).
2. `painel/scripts/nuvem.mjs` lê as cenas no banco, baixa do R2 a amostra da voz (`privado/voz/referencia.wav`, nunca no git) e os áudios de cena já narrados (`cache/voz/`), roda `gerar_video.py` (voz clonada no Hugging Face; se a cota acabar, no processador do runner; por último o Gemini) e sobe vídeo, capa ou narração para o R2.
3. O sincronizador do PC baixa esses arquivos para a pasta do post quando ligar (o PC continua sendo a fonte da verdade e é de lá que o Instagram recebe o vídeo). Se a nuvem não pegar um pedido em 30 minutos, o PC faz.
4. Todo dia às 6h15 (Recife) o workflow pede vídeo para as animações dos próximos 14 dias sem vídeo ou com vídeo velho.

Configurar (uma vez):
- Segredos do repositório (Settings → Secrets and variables → Actions): `DATABASE_URL`, `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `HF_TOKEN`, `GEMINI_API_KEY`.
- Amostra da voz no R2, na chave `privado/voz/referencia.wav` (o painel não abre essa chave).
- Para disparo imediato: um token de acesso fino do GitHub, só deste repositório, com permissão **Actions: read and write**, em `GITHUB_DISPARO_TOKEN` no `.env` (o `vercel-env.mjs` leva para a Vercel).

O repositório é público e os logs do Actions também: os scripts não imprimem textos dos posts nem segredos, e nada é salvo como artefato.

## Modelos de IA (troca automática quando a cota acaba)

A ordem fica em `LLM_MODELOS` no `.env`, no formato `provedor:modelo`, separados por vírgula. Se um modelo responder "sem cota" (429), estiver fora do ar ou demorar demais, o próximo da lista assume. A rotina usa essa lista, que prioriza qualidade. O assistente do painel tem a própria cadeia, que prioriza rapidez (`LLM_MODELOS_CHAT`; padrão no código: `gemini-3-flash-preview`, depois `gemini-3.5-flash`, `gemini-3.1-flash-lite` e os `gpt-oss` da Groq). Cada modelo tem 25 segundos para responder antes de o próximo assumir.

| Variável | Para quê |
|---|---|
| `GEMINI_API_KEY` | Google AI Studio |
| `GROQ_API_KEY` | Groq |
| `LLM_MODELOS` | Ordem dos modelos (rotina) |
| `LLM_MODELOS_CHAT` | Opcional: ordem dos modelos do assistente do painel |
| `SESSION_SECRET` | Assina o cookie de login do painel. Trocar derruba todas as sessões |

## Painel (aprovação + assistente)

Next.js, Tailwind e shadcn/ui, pensado primeiro para o celular. Código em `painel/`, publicado na Vercel.

- **Login** com e-mail, senha e código de 2 fatores (app autenticador). Só existe uma conta.
- **Pauta**: posts para revisar, aprovados e próximos. Em cada post: artes ou vídeo, legenda, cenas (animação), checklist de conferência e **Aprovar**.
- **Assistente**: agente LangGraph com ferramentas para consultar a pauta, pedir textos, artes e vídeos, editar slides, cenas, legendas e o calendário, além de pausar a publicação e remarcar datas (ver abaixo). Ele **não aprova** nem publica posts.
- **Aparência**: claro, escuro ou igual ao aparelho (botão de sol/lua no topo ou menu da conta).
- **Perfil**: trocar foto e senha (pede a senha atual e o código do 2FA; as outras sessões caem).

### Como as peças se ligam

| Onde | O quê |
|---|---|
| **Supabase** (Postgres, esquema `painel`) | conta, calendário, posts, aprovações, fila de pedidos, memória do assistente |
| **Cloudflare R2** (bucket `lourivalpinheiro`) | artes, vídeos e foto; o painel abre por links assinados e temporários |
| **Vercel** | o painel |
| **GitHub Actions** | rotina, pedidos da fila (texto, arte, calendário), vídeos e narrações; guarda os arquivos no repositório |
| **Seu PC** | opcional: com `EXECUTOR=nuvem` no `.env`, o sincronizador só faz `git pull` para você ter os arquivos |

Pedidos feitos no painel (gerar texto ou arte, mudar o calendário, rodar a rotina) entram numa fila e rodam no GitHub Actions (`.github/workflows/executor.yml`); vídeos e narrações, no `gerar-video.yml`. A página do post mostra o andamento.

### Sem depender do PC

- **`executor.yml`** confere a fila a cada 15 minutos (ou na hora, com `GITHUB_DISPARO_TOKEN` na Vercel) e roda a rotina às terças, quintas e domingos às 7h (Recife). Ele usa o mesmo `sincronizar.mjs` do PC numa cópia do repositório e commita o que mudou em `posts/`, `reels/`, `calendario/` e `pauta.md`.
- Vídeos, capas e narrações não vão para o git: ficam só no R2, e o GitHub nunca apaga do R2 por não encontrá-los na cópia.
- Um post só sai do painel pelo GitHub se a pasta for movida para `posts/_arquivo`.
- **No PC:** `EXECUTOR=nuvem` no `.env` faz a rotina não rodar e o sincronizador só fazer `git pull` a cada 5 minutos. Para voltar ao jeito antigo, tire a variável do `.env` e coloque `EXECUTOR=pc` na Vercel.
- **Instagram:** não sai do GitHub enquanto `COMPOSIO_API_KEY` não estiver nos segredos do repositório. Hoje a publicação está pausada.
- Segredos do repositório para o executor: os do vídeo mais `GROQ_API_KEY` e `LLM_MODELOS`.

### Configurar (uma vez)

1. No `.env` da raiz: `DATABASE_URL` (Supabase, porta 6543) e as chaves do R2 (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`; crie em Cloudflare → R2 → Manage API tokens, permissão *Object Read & Write* só no bucket `lourivalpinheiro`).
2. Banco: `npm --prefix painel run banco -- esquema`.
3. Variáveis na Vercel (copia do `.env` sem mostrar na tela e publica): `npm --prefix painel run vercel-env`.
4. (Opcional) Sincronizador no PC: `powershell -ExecutionPolicy Bypass -File painel\scripts\instalar-sincronizador.ps1`. Com `EXECUTOR=nuvem` ele só acompanha o GitHub.

Sincronizar na hora, à mão: `npm --prefix painel run sincronizar`. Log em `logs/sincronizar.log`.

### Conta e recuperação

A conta fica no banco, só com o hash da senha (scrypt) e o segredo do 2FA. No primeiro login o painel mostra o QR code do app autenticador.

```powershell
npm --prefix painel run conta -- criar
```

```powershell
npm --prefix painel run conta -- resetar-2fa
```

O primeiro cria ou recria a conta; o segundo, se você perder o celular, desativa o 2FA para cadastrar de novo.

### Segurança

- Senha guardada só como hash; 5 tentativas erradas bloqueiam o login por 15 minutos.
- Código 2FA de uso único. Cookie de sessão `httpOnly`, `SameSite=Strict`, 12 h.
- Toda página, ação e rota confere a sessão no servidor; artes e vídeos só abrem logado, por links que expiram.
- Tabelas fora do esquema público do Supabase e com RLS ligado: a API pública do Supabase não enxerga nada.
- Segredos só no `.env` (fora do git) e nas variáveis da Vercel.

## Tom, profundidade e conferência

O autor é membro da igreja, não pastor. Por isso os textos seguem `ferramentas/estilo_autor.md` (lido pelo gerador e resumido no prompt do assistente):
- tom de testemunho, uma ideia central, linguagem simples, sem aprofundamento teológico;
- no máximo **uma** citação literal por post e **nenhuma abreviação** no que é publicado (o gerador recusa "P. 98", "Jo 5.39", "BCW"…);
- no máximo 1 emoji; nada de programação de igreja local.

Cada post traz o bloco **"Para você (não é publicado)"**: um resumo simples, 2 ou 3 perguntas que alguém poderia fazer (com respostas curtas) e até onde ir antes de dizer "vou conversar com o meu pastor". No painel, o cartão **Conferir antes de aprovar** tem links para cada fonte citada: a Bíblia na ARA (Bíblia Online) e os Símbolos de Westminster em português. Regra de ouro: só aprove o que você entende e conseguiria explicar com as suas palavras.

### Segurança do assistente do painel
- Não tem nenhuma ferramenta que leia chaves, senhas ou configurações; não aprova nem publica (aprovar é só no botão; publicar é automático às 19h).
- Pede confirmação antes de alterar legenda, slide, cena ou calendário, e nunca mais de uma data por vez sem confirmação.
- Trata o texto que vem dos posts e das ferramentas como dado, não como ordem (proteção contra instruções escondidas).
- Posts publicados não podem ser alterados pelo painel.
- Qualquer coisa parecida com senha ou chave é removida das mensagens antes de chegar à IA e das respostas, e o autor recebe um aviso.

## Publicação no Instagram (Composio)

Os posts **aprovados no painel** saem sozinhos no Instagram **às 19h do dia marcado** (`PUBLICAR_HORA` no `.env`). Quem publica é o sincronizador do PC (`node painel/scripts/sincronizar.mjs --vigiar`, ou a tarefa instalada por `instalar-sincronizador.ps1`), então o PC precisa estar ligado nesse horário. As artes vão para o R2 em JPEG e o Instagram as baixa por links assinados que valem 3 horas; depois de publicar, essas cópias são apagadas.

Configuração (uma vez):
1. A conta do Instagram precisa ser **profissional** (Criador de conteúdo ou Empresa).
2. `.env`: `COMPOSIO_API_KEY` (dashboard.composio.dev → Settings → API Keys) e as chaves do R2.
3. `node painel/scripts/instagram.mjs conectar` → abra o link e autorize a conta; confira com `node painel/scripts/instagram.mjs status`.

Comandos:
- `node painel/scripts/instagram.mjs publicar AAAA-MM-DD` mostra a arte e a legenda que sairiam (não publica).
- `node painel/scripts/instagram.mjs publicar AAAA-MM-DD --confirmar` publica na hora (o post precisa estar aprovado). Para um post avulso, fora do calendário: `node painel/scripts/instagram.mjs publicar posts/_avulsos/<pasta> --confirmar`.
- No PowerShell, chame os scripts com `node` como acima: o `npm run … -- --opção` perde as opções no caminho.
- `node painel/scripts/instagram.mjs ferramentas` mostra os parâmetros atuais das ferramentas do Composio.

### Pausar e remarcar

- **Pausar**: na Pauta (botão "Pausar publicação") ou pedindo ao assistente. Com a pausa ligada, nada sai no Instagram, nem os posts aprovados, até alguém clicar em **Retomar**. O assistente pode pausar por conta própria, mas só retoma quando você pede com clareza.
- **Remarcar**: o assistente decide sozinho, simula antes e conta o que fez. As ferramentas são `remarcar_posts` (mover datas, inclusive trocas), `adiar_calendario` (empurrar tudo N semanas, mantendo o dia da semana; as datas especiais da IPB ficam paradas) e `desfazer_remarcacao`. Regras fixas no código: nunca para hoje nem para o passado; post publicado não muda de data; post aprovado que for adiantado volta para rascunho.
- O banco muda na hora. O sincronizador do PC aplica a mesma mudança nas pastas (`posts/AAAA-MM-DD_tema`), na planilha do calendário e nas artes do R2 (pedido `remarcar` na fila).

Depois de publicado, o post fica com status **publicado** no painel. Se der erro, ele fica aprovado, o erro aparece no log (`logs/sincronizar.log`) e não há nova tentativa automática, para evitar post duplicado: rode o `publicar … --confirmar` de novo depois de corrigir.

## Mapa da pasta

| Caminho | O que é |
|---|---|
| `pauta.md` | Próximas duas semanas e pendências de revisão |
| `linha-editorial.md` | Missão, princípios, fontes e pilares |
| `identidade-visual.md` | Cores, fontes e formatos (inspirados na IPB, sem a logo) |
| `calendario/` | CSVs editáveis e a visão em Markdown |
| `posts/AAAA-MM-DD_tema/` | `conteudo.json`, `legenda.txt` e as artes em PNG |
| `reels/AAAA-MM-DD_tema/` | `roteiro.md`, `legenda.txt`, vídeos |
| `ferramentas/` | Scripts |
| `painel/` | Painel web de aprovação e assistente |
| `voz/` | Voz clonada (Chatterbox); o ambiente `voz/.venv` fica fora do git |
| `privado/` | Amostra da sua voz (fora do git) |
| `.env` | Chaves de API e segredo do painel — fora do git, não compartilhe |
| `logs/rotina.log` | Histórico das execuções |

## Comandos úteis

Rodar a rotina agora:

```powershell
python ferramentas/rotina.py
```

Gerar os textos de 2027 inteiro de uma vez (leva um tempo; respeita os limites da Groq):

```powershell
python ferramentas/rotina.py --ate 2027-12-31
```

Refazer o texto de um dia (só se ainda for rascunho):

```powershell
python ferramentas/rotina.py --data 2027-01-05 --refazer
```

Gerar de novo as artes de um post depois de editar o `conteudo.json`:

```powershell
python ferramentas/gerar_posts.py posts/2026-12-10_carrossel-bcw1
```

Editar um reels gravado:

```powershell
python ferramentas/editar_reels.py reels/2026-12-20_testemunho/bruto.mp4 --inicio 00:00:02 --fim 00:00:58 --legenda reels/2026-12-20_testemunho/legendas.srt --capa-em 00:00:01
```

Mudar o calendário: edite o CSV no Excel (separador `;`) e atualize a visão com `python ferramentas/montar_calendario.py --so-markdown`.

## Antes de publicar (checklist)

- [ ] O post aponta para Cristo?
- [ ] Versículos conferidos na Bíblia (ARA)?
- [ ] Citação de confissão/catecismo conferida na edição da Cultura Cristã?
- [ ] Conteúdo doutrinário denso lido pelo pastor?
- [ ] Legenda com chamada clara?
