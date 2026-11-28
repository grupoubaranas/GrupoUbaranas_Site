begin;

create table public.obras_orcamento (
 id uuid primary key default gen_random_uuid(),
 nome text not null check (length(btrim(nome)) between 1 and 150),
 cliente text not null check (length(btrim(cliente)) between 1 and 200),
 endereco text not null check (length(btrim(endereco)) between 1 and 300),
 criado_por uuid not null default auth.uid() references auth.users(id),
 criado_em timestamptz not null default now()
);
alter table public.obras_orcamento enable row level security;
revoke all on public.obras_orcamento from public, anon, authenticated;
grant select on public.obras_orcamento to authenticated;
grant insert (nome, cliente, endereco) on public.obras_orcamento to authenticated;

create policy obras_orcamento_ler on public.obras_orcamento for select to authenticated
 using (
  (select private.equipe_papel()) = 'administrador'
  or ((select private.equipe_papel()) = 'tecnico' and criado_por = (select auth.uid()))
 );
create policy obras_orcamento_cadastrar on public.obras_orcamento for insert to authenticated
 with check (
  (select private.equipe_papel()) in ('administrador', 'tecnico')
  and criado_por = (select auth.uid())
 );

alter table public.orcamentos
 alter column ordem_id drop not null,
 add column obra_id uuid references public.obras_orcamento(id),
 add column obra_nome text,
 add column obra_endereco text,
 add constraint orcamentos_origem_exclusiva check ((ordem_id is null) <> (obra_id is null));

CREATE OR REPLACE FUNCTION private.validar_orcamento()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid := auth.uid(); actor_papel text; actor_nome text; os public.ordens_servico%rowtype;
 obra public.obras_orcamento%rowtype;
 item jsonb; normalized jsonb:='[]'; qty numeric; price numeric; amount numeric:=0; descricao text;
 referencia jsonb; anterior jsonb; catalogo record; unidade text; grupo text;
 financeiro jsonb; bdi numeric; despesas numeric; desconto numeric;
 modalidade text; preco_referencia numeric;
begin
 if actor is null then raise exception 'Autenticação obrigatória' using errcode='42501'; end if;
 select papel,nome into actor_papel,actor_nome from public.equipe_usuarios where id=actor and ativo;
 if actor_papel is null then raise exception 'Usuário não habilitado' using errcode='42501'; end if;
 if TG_OP='UPDATE' then
  new.ordem_id:=old.ordem_id; new.obra_id:=old.obra_id; new.criado_por:=old.criado_por; new.criado_por_nome:=old.criado_por_nome;
  new.numero:=old.numero; new.criado_em:=old.criado_em;
  if actor_papel<>'administrador' and old.criado_por<>actor then raise exception 'Orçamento de outro usuário' using errcode='42501'; end if;
 end if;
 if new.ordem_id is not null then
  select * into os from public.ordens_servico where id=new.ordem_id for share;
  if not found or os.status not in ('rascunho','pendente','andamento') then raise exception 'Selecione uma OS em aberto'; end if;
  if actor_papel<>'administrador' and os.criado_por is distinct from actor then raise exception 'OS de outro usuário' using errcode='42501'; end if;
  new.cliente:=os.cliente; new.servico:=os.servico;
  new.obra_id:=null; new.obra_nome:=null; new.obra_endereco:=null;
 else
  if TG_OP='INSERT' then
   select * into obra from public.obras_orcamento where id=new.obra_id for share;
   if not found or (actor_papel<>'administrador' and obra.criado_por<>actor) then
    raise exception 'Selecione uma obra disponível' using errcode='42501';
   end if;
   new.cliente:=obra.cliente; new.obra_nome:=obra.nome; new.obra_endereco:=obra.endereco;
  else
   new.cliente:=old.cliente; new.obra_nome:=old.obra_nome; new.obra_endereco:=old.obra_endereco;
  end if;
  new.servico:=btrim(new.servico);
  if new.servico is null or length(new.servico) not between 1 and 500 then
   raise exception 'Informe o serviço do orçamento';
  end if;
 end if;
 if new.validade is null or new.validade<current_date then raise exception 'Informe uma validade a partir de hoje'; end if;
 modalidade:=coalesce(new.condicoes->>'modalidade','completo');
 if modalidade not in ('completo','mao_obra') then raise exception 'Modalidade inválida'; end if;
 if jsonb_typeof(new.itens)<>'array' or jsonb_array_length(new.itens) not between 1 and 100 then raise exception 'Informe de 1 a 100 itens'; end if;
 for item in select * from jsonb_array_elements(new.itens) loop
  descricao:=btrim(item->>'descricao');
  qty:=(item->>'quantidade')::numeric;
  price:=(item->>'valor_unitario')::numeric;
  if descricao is null or length(descricao) not between 1 and 500 or qty is null or qty not between 0.001 and 1000000 or price is null or price not between 0 and 10000000 then raise exception 'Item de orçamento inválido'; end if;
  qty:=round(qty,3); price:=round(price,2);
  amount:=amount+round(qty*price,2);
  referencia:=item->'sinapi';
  unidade:=nullif(btrim(item->>'unidade'),'');
  grupo:=nullif(btrim(item->>'grupo'),'');
  if length(unidade)>30 then raise exception 'Unidade de orçamento inválida'; end if;
  if length(grupo)>120 then raise exception 'Grupo de orçamento inválido'; end if;
  if referencia is not null and referencia<>'null'::jsonb then
   anterior:=null;
   if TG_OP='UPDATE' then
    select original->'sinapi' into anterior
    from jsonb_array_elements(old.itens) original
    where original->'sinapi' @> jsonb_build_object(
      'competencia',referencia->>'competencia','uf',referencia->>'uf',
      'regime',referencia->>'regime','codigo',(referencia->>'codigo')::integer)
     and coalesce(original->'sinapi'->>'modalidade','completo')=modalidade
    limit 1;
   end if;
   if anterior is not null then
    referencia:=anterior;
   else
    select * into catalogo from public.sinapi_referencias as c
    where c.competencia=(referencia->>'competencia')::date
      and c.uf=referencia->>'uf' and c.regime=referencia->>'regime'
      and c.tipo='composicao' and c.codigo=(referencia->>'codigo')::integer;
    if not found then raise exception 'Composição SINAPI indisponível'; end if;
    preco_referencia:=case when modalidade='mao_obra' then catalogo.preco_mao_obra else catalogo.preco end;
    if preco_referencia is null then raise exception 'Preço SINAPI indisponível para a modalidade'; end if;
    referencia:=jsonb_build_object(
      'competencia',catalogo.competencia,'uf',catalogo.uf,'regime',catalogo.regime,
      'codigo',catalogo.codigo,'preco_original',preco_referencia,'modalidade',modalidade,'arquivo_sha256',catalogo.arquivo_sha256);
    unidade:=catalogo.unidade;
   end if;
  end if;
  normalized:=normalized||jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
    'descricao',descricao,'quantidade',qty,'valor_unitario',price,'unidade',unidade,'grupo',grupo,'sinapi',referencia)));
 end loop;
 financeiro:=coalesce(new.condicoes->'financeiro','{}'::jsonb);
 if jsonb_typeof(financeiro)<>'object' then raise exception 'Ajustes financeiros inválidos'; end if;
 bdi:=round(coalesce((financeiro->>'bdi')::numeric,0),2);
 despesas:=round(coalesce((financeiro->>'despesas')::numeric,0),2);
 desconto:=round(coalesce((financeiro->>'desconto')::numeric,0),2);
 if bdi not between 0 and 999.99 or despesas not between 0 and 9999999.99 or desconto not between 0 and 100
 then raise exception 'Ajustes financeiros fora dos limites'; end if;
 amount:=amount+round(amount*bdi/100,2)+despesas;
 amount:=amount-round(amount*desconto/100,2);
 if amount>9999999999.99 then raise exception 'Total acima do limite'; end if;
 new.itens:=normalized; new.total:=amount;
 if TG_OP='INSERT' then new.criado_por:=actor; new.criado_por_nome:=actor_nome; end if;
 new.atualizado_por:=actor; new.atualizado_por_nome:=actor_nome; new.atualizado_em:=now();
 return new;
end $function$;

commit;
