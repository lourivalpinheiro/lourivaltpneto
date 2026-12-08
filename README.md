# @lourivaltpneto — conteúdo

Perfil de proclamação do evangelho a partir da fé reformada (IPB).

## Como funciona

1. **Calendário** — `calendario/2026-12.csv` e `calendario/2027.csv` (abrem no Excel). Posts às terças, quintas e domingos, mais as datas do Calendário Oficial de Datas Comemorativas da IPB 2027 no próprio dia. Versão para leitura: `calendario/2027.md`.
2. **Rotina automática** — toda **terça, quinta e domingo às 7h** o Windows roda `ferramentas/rotina.py` (tarefa "Posts lourivaltpneto - rotina"). Ela:
   - escreve com IA (Gemini, e Groq de reserva) o texto dos posts dos próximos 14 dias que ainda não têm texto;
   - gera as **artes** dos próximos 7 dias;
   - atualiza o **`pauta.md`** com o que vem por aí e o que precisa ser conferido.
   Se o computador estiver desligado às 7h, ela roda quando ligar.
3. **Revisão (você)** — no **painel** (abaixo): confira os versículos e citações, ajuste a legenda e clique em **Aprovar**.
4. **Publicação** — por enquanto manual; depois via Composio.

Tudo que a IA escreve começa como **rascunho**. Modelos de IA às vezes erram a redação de versículos e catecismos: nada vai ao ar sem a sua conferência.

## Modelos de IA (troca automática quando a cota acaba)

A ordem fica em `LLM_MODELOS` no `.env`, no formato `provedor:modelo`, separados por vírgula. Se um modelo responder "sem cota" (429), estiver fora do ar ou demorar demais, o próximo da lista assume. A rotina e o assistente do painel usam a mesma lista.

| Variável | Para quê |
|---|---|
| `GEMINI_API_KEY` | Google AI Studio |
| `GROQ_API_KEY` | Groq |
| `LLM_MODELOS` | Ordem dos modelos |
| `SESSION_SECRET` | Assina o cookie de login do painel. Trocar derruba todas as sessões |

## Painel (aprovação + assistente)

Feito com Next.js, Tailwind e shadcn/ui, pensado primeiro para o celular. Fica em `painel/`.

- **Login** com e-mail, senha e código de 2 fatores (app autenticador: Google Authenticator, Microsoft Authenticator, Aegis…). Só existe uma conta.
- **Pauta**: posts para revisar, aprovados e próximos. Em cada post: artes, legenda editável, checklist de conferência e botão **Aprovar** (só libera depois de marcar tudo).
- **Assistente**: um agente (LangGraph) que conversa com você e usa ferramentas para listar a pauta, gerar texto, refazer artes, editar slides e legendas e mexer no calendário. Ele **não aprova** posts: isso é só com você.
- **Perfil**: trocar foto e senha (pede a senha atual e o código do 2FA; ao trocar, as outras sessões caem).

Rodar no computador:

```powershell
cd painel
npm install
npm run build
npm run start
```

Depois abra http://127.0.0.1:3000. Para desenvolver, use `npm run dev`.

### Conta e recuperação

A conta fica em `painel/dados/conta.json`, **fora do git**, só com o hash da senha (scrypt) e o segredo do 2FA. No primeiro login o painel mostra o QR code para cadastrar o app autenticador.

```powershell
npm --prefix painel run conta -- criar
```

Cria ou recria a conta (pede e-mail e senha sem mostrar na tela).

```powershell
npm --prefix painel run conta -- resetar-2fa
```

Use se perder o celular: desativa o 2FA e, no próximo login, aparece um QR code novo.

### Segurança

- Senha guardada só como hash; 5 tentativas erradas bloqueiam o login por 15 minutos.
- Código 2FA de uso único (não aceita o mesmo código duas vezes).
- Cookie de sessão `httpOnly`, `SameSite=Strict`, expira em 12 h.
- Toda página, ação e rota da API confere a sessão no servidor; as artes só abrem logado.
- O servidor escuta só em `127.0.0.1`. Para abrir no celular fora de casa, use um túnel seguro (ex.: Cloudflare Tunnel ou Tailscale), nunca abra a porta no roteador.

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
