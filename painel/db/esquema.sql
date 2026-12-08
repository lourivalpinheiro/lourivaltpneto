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

-- ----------------------------------------------------------------- avisos ("ficou pronto")
-- Os gatilhos abaixo criam um aviso quando um pedido da fila termina (feito/erro) ou quando a publicação no Instagram
-- dá certo ou falha, venha a mudança do PC (sincronizar.mjs), da nuvem (nuvem.mjs) ou do painel.
-- O envio para o celular (Web Push) é feito por scripts/avisos.mjs, que os dois scripts e o painel chamam.
create table if not exists painel.avisos (
  id         bigserial primary key,
  tipo       text not null,                         -- gerar_arte, gerar_video, instagram...
  ok         boolean not null default true,         -- false = falhou
  titulo     text not null,
  corpo      text not null default '',
  url        text not null default '/',
  data       date,
  tarefa_id  bigint,
  criado_em  timestamptz not null default now(),
  lido_em    timestamptz,
  enviado_em timestamptz                             -- já foi para os celulares (ou não havia nenhum inscrito)
);
create index if not exists avisos_recentes on painel.avisos (id desc);
create index if not exists avisos_a_enviar on painel.avisos (id) where enviado_em is null;

-- aparelhos que aceitaram receber avisos (uma linha por navegador/celular)
create table if not exists painel.inscricoes_push (
  endpoint      text primary key,
  chaves        jsonb not null,                      -- {p256dh, auth}
  aparelho      text not null default '',
  criada_em     timestamptz not null default now(),
  ultimo_envio  timestamptz,
  falhas        int not null default 0
);

create or replace function painel.tema_do_dia(d date) returns text language sql stable as $$
  select coalesce((select tema from painel.calendario where data = d order by (formato = 'story') limit 1), '')
$$;

create or replace function painel.avisar_tarefa() returns trigger language plpgsql as $$
declare
  nome text;
  tema text;
begin
  if new.status not in ('feito', 'erro') or old.status is not distinct from new.status then return new; end if;
  nome := case new.tipo
    when 'gerar_texto' then 'O texto' when 'gerar_arte' then 'A arte' when 'gerar_video' then 'O vídeo'
    when 'gerar_audio' then 'A narração' when 'rotina' then 'A rotina' else null end;
  if nome is null then return new; end if;
  tema := case when new.data is null then '' else painel.tema_do_dia(new.data) end;
  insert into painel.avisos (tipo, ok, titulo, corpo, url, data, tarefa_id) values (
    new.tipo, new.status = 'feito',
    case when new.status = 'feito'
      then nome || case when nome like 'A %' then ' ficou pronta' else ' ficou pronto' end
      else nome || ' deu erro' end
      || case when new.data is null then '' else ' (' || to_char(new.data, 'DD/MM') || ')' end,
    case when new.status = 'feito' then tema else coalesce(nullif(tema, '') || ' · ', '') || 'Abra o post para ver o motivo.' end,
    case when new.data is null then '/' else '/post/' || to_char(new.data, 'YYYY-MM-DD') end,
    new.data, new.id);
  perform pg_notify('painel_avisos', new.id::text);
  return new;
end $$;
drop trigger if exists avisar_tarefa on painel.tarefas;
create trigger avisar_tarefa after update of status on painel.tarefas
  for each row execute function painel.avisar_tarefa();

create or replace function painel.avisar_instagram() returns trigger language plpgsql as $$
declare
  estado text := new.instagram->>'estado';
begin
  if estado not in ('publicado', 'erro') or estado is not distinct from (old.instagram->>'estado') then return new; end if;
  insert into painel.avisos (tipo, ok, titulo, corpo, url, data) values (
    'instagram', estado = 'publicado',
    case when estado = 'publicado' then 'Publicado no Instagram' else 'A publicação no Instagram falhou' end
      || ' (' || to_char(new.data, 'DD/MM') || ')',
    painel.tema_do_dia(new.data),
    '/post/' || to_char(new.data, 'YYYY-MM-DD'), new.data);
  return new;
end $$;
drop trigger if exists avisar_instagram on painel.posts;
create trigger avisar_instagram after update of instagram on painel.posts
  for each row execute function painel.avisar_instagram();

alter table painel.avisos          enable row level security;
alter table painel.inscricoes_push enable row level security;
revoke all on schema painel from anon, authenticated;
