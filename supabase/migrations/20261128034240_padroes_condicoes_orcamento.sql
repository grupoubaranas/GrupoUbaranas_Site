create table public.orcamento_padroes_condicoes (
    usuario_id uuid primary key references public.equipe_usuarios(id) on delete cascade,
    responsabilidades_cliente text not null check (char_length(responsabilidades_cliente) <= 2000),
    consideracoes_gerais text not null check (char_length(consideracoes_gerais) <= 2000)
);

alter table public.orcamento_padroes_condicoes enable row level security;
revoke all on public.orcamento_padroes_condicoes from public, anon, authenticated;
grant select, insert, update on public.orcamento_padroes_condicoes to authenticated;

create policy padroes_condicoes_acesso_proprio
on public.orcamento_padroes_condicoes for all to authenticated
using (
    usuario_id = (select auth.uid())
    and (select private.equipe_papel()) in ('administrador', 'tecnico')
)
with check (
    usuario_id = (select auth.uid())
    and (select private.equipe_papel()) in ('administrador', 'tecnico')
);
