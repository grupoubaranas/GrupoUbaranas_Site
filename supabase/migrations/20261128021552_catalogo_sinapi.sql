begin;

create table public.sinapi_referencias (
    competencia date not null check (extract(day from competencia) = 1),
    uf text not null check (uf ~ '^[A-Z]{2}$'),
    regime text not null check (regime in ('desonerado', 'nao_desonerado')),
    tipo text not null check (tipo in ('insumo', 'composicao')),
    codigo integer not null check (codigo > 0),
    descricao text not null check (btrim(descricao) <> ''),
    unidade text not null check (btrim(unidade) <> ''),
    grupo text not null,
    preco numeric not null check (preco > 0),
    arquivo_sha256 text not null check (arquivo_sha256 ~ '^[0-9a-f]{64}$'),
    preco_mao_obra numeric check (preco_mao_obra is null or (tipo = 'composicao' and preco_mao_obra between 0 and preco)),
    primary key (competencia, uf, regime, tipo, codigo)
);

alter table public.sinapi_referencias enable row level security;
revoke all on public.sinapi_referencias from public, anon, authenticated;
grant select on public.sinapi_referencias to authenticated;
create policy sinapi_equipe_consultar
 on public.sinapi_referencias for select to authenticated
 using ((select private.equipe_papel()) in ('administrador', 'tecnico'));

create table public.servicos_personalizados (
    id uuid primary key default gen_random_uuid(),
    descricao text not null check (length(btrim(descricao)) between 1 and 500),
    unidade text not null check (length(btrim(unidade)) between 1 and 30),
    valor_unitario numeric(12,2) not null check (valor_unitario between 0 and 10000000),
    criado_por uuid not null default auth.uid() references auth.users(id)
);
alter table public.servicos_personalizados enable row level security;
revoke all on public.servicos_personalizados from public, anon, authenticated;
grant select on public.servicos_personalizados to authenticated;
grant insert(descricao, unidade, valor_unitario) on public.servicos_personalizados to authenticated;
create policy personalizados_ler on public.servicos_personalizados for select to authenticated
 using ((select private.equipe_papel()) = 'administrador'
     or ((select private.equipe_papel()) = 'tecnico' and criado_por = (select auth.uid())));
create policy personalizados_cadastrar on public.servicos_personalizados for insert to authenticated
 with check ((select private.equipe_papel()) in ('administrador', 'tecnico') and criado_por = (select auth.uid()));

commit;
