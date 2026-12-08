-- Esquema do painel no Supabase. Aplicar com: npm run banco -- esquema
-- Fica num esquema próprio ("painel"), fora do "public" que o Supabase expõe pela API REST,
-- e com RLS ligado sem políticas: só a conexão direta do servidor (papel postgres) enxerga os dados.
create schema if not exists painel;

create table if not exists painel.conta (
  id            int primary key default 1 check (id = 1),  -- painel de uma pessoa só
  email         text not null,
  senha         text not null,                               -- scrypt$N$r$p$sal$hash
  versao_sessao bigint not null,                             -- muda ao trocar a senha: derruba sessões antigas
  totp          jsonb,                                       -- {segredo, ativo, ultimoPasso}
  totp_pendente text,
  foto          text,                                        -- chave no R2
  atualizado_em timestamptz not null default now()
);

create table if not exists painel.calendario (
  data        date not null,
  dia         text not null default '',
  formato     text not null,                   -- uma data pode ter post e story
  serie       text not null default '',
  tema        text not null,
  base        text not null default '',
  ocasiao_ipb text not null default '',
  notas       text not null default '',
  primary key (data, formato)
);

create table if not exists painel.posts (
  data            date primary key,
  pasta           text not null,                  -- ex.: posts/2026-12-10_para-que-voce-existe
  formato         text not null,
  status          text not null default 'rascunho' check (status in ('rascunho', 'aprovado', 'publicado')),
  conteudo        jsonb not null default '{}',    -- conteudo.json inteiro (slides ou cenas)
  legenda         text not null default '',
  roteiro         text not null default '',
  midias          jsonb not null default '[]',    -- [{nome, chave, tamanho, mtime, versao}]
  hash_local      text,                           -- último estado do texto sincronizado com o PC
  pendente_local  boolean not null default false, -- editado no painel; o PC ainda não recebeu
  aprovado_em     timestamptz,
  atualizado_em   timestamptz not null default now()
);

-- publicação no Instagram (scripts/instagram.mjs): {estado: publicando|publicado|erro, media_id, permalink, erro}
alter table painel.posts add column if not exists instagram jsonb;

create table if not exists painel.tarefas (
  id           bigserial primary key,
  tipo         text not null check (tipo in ('gerar_texto', 'gerar_arte', 'gerar_video', 'gerar_audio', 'alterar_calendario', 'rotina', 'remarcar')),
  data         date,
  args         jsonb not null default '{}',
  status       text not null default 'pendente' check (status in ('pendente', 'rodando', 'feito', 'erro')),
  resultado    text,
  criado_em    timestamptz not null default now(),
  iniciado_em  timestamptz,
  concluido_em timestamptz
);
create index if not exists tarefas_pendentes on painel.tarefas (status, id);
-- bancos criados antes dos pedidos "remarcar" (mudar datas) e "gerar_audio" (só a narração): atualiza a lista de tipos aceitos
alter table painel.tarefas drop constraint if exists tarefas_tipo_check;
alter table painel.tarefas add constraint tarefas_tipo_check
  check (tipo in ('gerar_texto', 'gerar_arte', 'gerar_video', 'gerar_audio', 'alterar_calendario', 'rotina', 'remarcar'));

-- configurações do painel; ex.: publicacao = {pausada, motivo, desde, por}
create table if not exists painel.config (
  chave         text primary key,
  valor         jsonb not null,
  atualizado_em timestamptz not null default now()
);

-- índice das conversas com o assistente (as mensagens ficam em painel_agente, pelo LangGraph)
create table if not exists painel.conversas (
  id            text primary key,
  titulo        text not null default '',
  mensagens     int  not null default 0,
  criada_em     timestamptz not null default now(),
  atualizada_em timestamptz not null default now()
);
create index if not exists conversas_recentes on painel.conversas (atualizada_em desc);

create table if not exists painel.falhas_login (
  id bigserial primary key,
  em timestamptz not null default now()
);

alter table painel.conta        enable row level security;
alter table painel.calendario   enable row level security;
alter table painel.posts        enable row level security;
alter table painel.tarefas      enable row level security;
alter table painel.falhas_login enable row level security;
alter table painel.config       enable row level security;
alter table painel.conversas    enable row level security;
revoke all on schema painel from anon, authenticated;
