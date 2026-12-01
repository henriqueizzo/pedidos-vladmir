-- Banco do sistema de pedidos (Krona + Condor + Viqua) do representante Vladmir Garcia.
-- Como usar: no painel do Supabase abra "SQL Editor", cole este arquivo inteiro e clique em Run.
-- Pode rodar de novo sem medo: ele não apaga dados.

-- ---------------------------------------------------------------------------
-- 1. Quem pode usar o sistema
-- Ter usuário e senha não basta: só quem estiver nesta tabela enxerga os dados.
-- ---------------------------------------------------------------------------
create table if not exists public.membros (
  user_id   uuid primary key references auth.users (id) on delete cascade,
  nome      text,
  criado_em timestamptz not null default now()
);

-- Responde "o usuário conectado está liberado?". Roda com permissão própria para poder ler a tabela membros.
create or replace function public.eh_membro()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.membros m where m.user_id = (select auth.uid()));
$$;
revoke all on function public.eh_membro() from public, anon;
grant execute on function public.eh_membro() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Tabelas de dados: cada linha guarda um documento inteiro em "dados" (JSON)
-- ---------------------------------------------------------------------------
create table if not exists public.documentos (
  id             text primary key check (id ~ '^[A-Za-z0-9_.~:@+-]{1,200}$'),
  dados          jsonb not null check (jsonb_typeof(dados) = 'object'),
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid default auth.uid()
);
create table if not exists public.config (
  id             text primary key check (id ~ '^[A-Za-z0-9_.~:@+-]{1,200}$'),
  dados          jsonb not null check (jsonb_typeof(dados) = 'object'),
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid default auth.uid()
);

-- Anota quem mexeu por último e quando, sem depender do que o site enviar.
create or replace function public.carimbo()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.atualizado_em := now();
  new.atualizado_por := (select auth.uid());
  return new;
end;
$$;
drop trigger if exists carimbo_documentos on public.documentos;
create trigger carimbo_documentos before insert or update on public.documentos for each row execute function public.carimbo();
drop trigger if exists carimbo_config on public.config;
create trigger carimbo_config before insert or update on public.config for each row execute function public.carimbo();

-- ---------------------------------------------------------------------------
-- 3. Regras de acesso (RLS): visitante sem login não vê nada; só membros leem e gravam
-- ---------------------------------------------------------------------------
alter table public.membros    enable row level security;
alter table public.documentos enable row level security;
alter table public.config     enable row level security;

-- O Supabase dá permissão total por padrão em tabela nova; tiramos tudo e devolvemos só o necessário.
revoke all on public.membros, public.documentos, public.config from anon, authenticated;
grant select on public.membros to authenticated;
grant select, insert, update, delete on public.documentos, public.config to authenticated;

drop policy if exists "membro ve a propria linha" on public.membros;
create policy "membro ve a propria linha" on public.membros
  for select to authenticated using (user_id = (select auth.uid()));
-- Sem regra de inserir/alterar/apagar em membros: só o administrador libera gente, pelo painel do Supabase.

drop policy if exists "membros leem e gravam documentos" on public.documentos;
create policy "membros leem e gravam documentos" on public.documentos
  for all to authenticated using ((select public.eh_membro())) with check ((select public.eh_membro()));

drop policy if exists "membros leem e gravam config" on public.config;
create policy "membros leem e gravam config" on public.config
  for all to authenticated using ((select public.eh_membro())) with check ((select public.eh_membro()));

-- ---------------------------------------------------------------------------
-- 4. PDFs originais: pasta privada "pdfs", só PDF, até 20 MB, só membros
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pdfs', 'pdfs', false, 20971520, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "membros leem pdfs" on storage.objects;
create policy "membros leem pdfs" on storage.objects
  for select to authenticated using (bucket_id = 'pdfs' and (select public.eh_membro()));
drop policy if exists "membros enviam pdfs" on storage.objects;
create policy "membros enviam pdfs" on storage.objects
  for insert to authenticated with check (bucket_id = 'pdfs' and (select public.eh_membro()));
drop policy if exists "membros apagam pdfs" on storage.objects;
create policy "membros apagam pdfs" on storage.objects
  for delete to authenticated using (bucket_id = 'pdfs' and (select public.eh_membro()));

-- ---------------------------------------------------------------------------
-- 5. Alterar só alguns campos de um documento (anotações, comissão)
-- A junção acontece aqui dentro do banco: só os campos enviados mudam, então um aparelho com a tela
-- desatualizada não sobrescreve o que outro aparelho acabou de gravar.
-- Rodam com a permissão de quem chama (as regras de acesso do item 3 continuam valendo).
-- ---------------------------------------------------------------------------
create or replace function public.juntar_documento(p_id text, p_campos jsonb)
returns setof text
language sql
set search_path = ''
as $$
  update public.documentos set dados = dados || p_campos
   where id = p_id and jsonb_typeof(p_campos) = 'object'
  returning id;
$$;
create or replace function public.juntar_config(p_id text, p_campos jsonb)
returns setof text
language sql
set search_path = ''
as $$
  update public.config set dados = dados || p_campos
   where id = p_id and jsonb_typeof(p_campos) = 'object'
  returning id;
$$;
revoke all on function public.juntar_documento(text, jsonb), public.juntar_config(text, jsonb) from public, anon;
grant execute on function public.juntar_documento(text, jsonb), public.juntar_config(text, jsonb) to authenticated;

-- As tabelas NÃO entram no "tempo real" do Supabase de propósito: o site relê os dados quando a pessoa volta para ele.

-- ---------------------------------------------------------------------------
-- 6. Visões para consultar em SQL ou ligar em uma ferramenta de BI
-- (respeitam as mesmas regras de acesso das tabelas)
-- ---------------------------------------------------------------------------
-- Convertem texto em data/número e devolvem vazio (nulo) se o valor estiver fora do padrão,
-- para uma linha estranha não derrubar a consulta inteira.
create or replace function public.data_ou_nulo(t text)
returns date language plpgsql immutable set search_path = '' as $$
begin
  if t is null or t !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  return t::date;
exception when others then return null;
end;
$$;
create or replace function public.numero_ou_nulo(j jsonb)
returns numeric language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(j) = 'number' then (j #>> '{}')::numeric end;
$$;

create or replace view public.vw_pedidos with (security_invoker = true) as
select
  d.id,
  d.dados->>'empresa'                              as empresa,
  d.dados->>'numero'                               as numero,
  public.data_ou_nulo(d.dados->>'emissao')         as emissao,
  d.dados->>'clienteNome'                          as cliente,
  d.dados->>'clienteCnpj'                          as cnpj,
  d.dados->>'cidade'                               as cidade,
  d.dados->>'uf'                                   as uf,
  d.dados->>'condicaoPagamento'                    as condicao_pagamento,
  public.numero_ou_nulo(d.dados->'valorMercadoria')           as valor_mercadoria,
  public.numero_ou_nulo(d.dados->'valorIpi')                  as valor_ipi,
  public.numero_ou_nulo(d.dados->'valorIcmsRet')              as valor_icms_st,
  public.numero_ou_nulo(d.dados->'valorTotal')                as valor_total,
  public.numero_ou_nulo(d.dados->'pesoKg')                    as peso_kg,
  public.numero_ou_nulo(d.dados->'cubagemM3')                 as volume_m3,
  public.numero_ou_nulo(d.dados->'qtdItens')::int                      as qtd_itens,
  d.atualizado_em
from public.documentos d;

create or replace view public.vw_itens with (security_invoker = true) as
select
  d.id                                             as pedido_id,
  d.dados->>'empresa'                              as empresa,
  d.dados->>'numero'                               as numero,
  public.data_ou_nulo(d.dados->>'emissao')         as emissao,
  d.dados->>'clienteNome'                          as cliente,
  i->>'cod'                                        as codigo,
  i->>'desc'                                       as produto,
  i->>'linha'                                      as linha,
  public.numero_ou_nulo(i->'qtde')                            as quantidade,
  i->>'un'                                         as unidade,
  public.numero_ou_nulo(i->'unit')                            as unitario,
  public.numero_ou_nulo(i->'total')                           as total,
  public.numero_ou_nulo(i->'ipi')                             as ipi,
  public.numero_ou_nulo(i->'icmsRet')                         as icms_st,
  public.numero_ou_nulo(i->'totalImp')                        as total_com_impostos
from public.documentos d
cross join lateral jsonb_array_elements(coalesce(d.dados->'itens', '[]'::jsonb)) as i;

revoke all on public.vw_pedidos, public.vw_itens from anon, authenticated;
grant select on public.vw_pedidos, public.vw_itens to authenticated;

-- ---------------------------------------------------------------------------
-- 7. DEPOIS de criar os usuários em Authentication > Users, libere cada um:
--    (troque o e-mail e rode uma linha por pessoa)
-- ---------------------------------------------------------------------------
-- insert into public.membros (user_id, nome)
--   select id, 'Vladmir Garcia' from auth.users where email = 'email-do-vladmir@exemplo.com'
--   on conflict (user_id) do nothing;
