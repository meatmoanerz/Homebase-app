-- Keep the original id even if the card disappears: ask for a new review rather
-- than silently falling back to the default. Older rows still have a null id.
alter table public.import_staging add column if not exists credit_card_id uuid;

create or replace function public.complete_manual_review(p_batch uuid,p_edits jsonb)
returns integer language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  edit jsonb; r import_staging; n integer := 0;
  own_share numeric; partner_share numeric; amount_to_save numeric; grouped boolean;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  for edit in select value from jsonb_array_elements(p_edits) order by (value->>'id')::bigint loop
    -- Claim precisely this reviewed row. Rollback restores it on any error.
    delete from import_staging where id=(edit->>'id')::bigint and batch_id=p_batch
      and user_id=auth.uid() and status='pending'
      and bank_sync_transaction_id is null and amex_sync_transaction_id is null
      returning * into r;
    if not found then raise sqlstate 'PT409' using message='Review changed'; end if;
    if not coalesce((edit->>'selected')::boolean,false) or r.amount=0 then continue; end if;
    if edit->>'category_id' is null then raise exception 'Category required'; end if;
    if r.credit_card_id is not null and not exists(select from credit_cards where id=r.credit_card_id)
      then raise exception 'Card unavailable'; end if;
    grouped := coalesce((edit->>'is_group_purchase')::boolean,false);
    own_share := coalesce((edit->>'group_purchase_user_share')::numeric,0);
    partner_share := coalesce((edit->>'group_purchase_partner_share')::numeric,0);
    amount_to_save := case when grouped then round(own_share+partner_share,2) else r.amount end;
    insert into expenses(user_id,date,description,amount,category_id,cost_assignment,bank,
      credit_card_id,is_ccm,is_refund,import_source,is_group_purchase,group_purchase_total,
      group_purchase_user_share,group_purchase_partner_share,group_purchase_swish_amount,group_purchase_swish_recipient)
    values(auth.uid(),r.date,r.description,amount_to_save,(edit->>'category_id')::uuid,
      (case when not grouped then edit->>'cost_assignment' when own_share>0 and partner_share>0 then 'shared'
        when partner_share>0 then 'partner' else 'personal' end)::public.cost_assignment,
      r.bank,r.credit_card_id,r.is_ccm,amount_to_save<0,'csv',grouped,
      case when grouped then r.amount end,case when grouped then own_share end,
      case when grouped then partner_share end,case when grouped then round(r.amount-amount_to_save,2) end,
      case when grouped then coalesce(edit->>'group_purchase_swish_recipient','user') end);
    n := n+1;
  end loop;
  return n;
end $$;

create or replace function public.create_shopping_list(p_name text,p_items jsonb)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare list_id uuid;
begin
  insert into shopping_lists(user_id,name) values(auth.uid(),trim(p_name)) returning id into list_id;
  insert into shopping_list_items(user_id,shopping_list_id,section,sort,name,qty_text,price_source)
    select auth.uid(),list_id,item->>'section',pos-1,item->>'name',item->>'qty_text','estimate'
    from jsonb_array_elements(p_items) with ordinality as rows(item,pos);
  return list_id;
end $$;

-- Link previously ungrouped lines, or merge an existing product with all aliases.
create or replace function public.merge_receipt_products(p_target jsonb,p_source jsonb,p_group text)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  dest uuid := (p_target->>'productId')::uuid;
  src uuid := (p_source->>'productId')::uuid;
  lines jsonb; affected integer;
begin
  if src=dest then raise exception 'Same product'; end if;
  if dest is null then
    insert into products(user_id,name,unit,product_group)
      values(auth.uid(),p_target->>'name',p_target->>'unit',p_group) returning id into dest;
  elsif not exists(select from products where id=dest and user_id=auth.uid() for update) then
    raise exception 'Product unavailable';
  end if;
  for lines in select value from jsonb_array_elements(jsonb_build_array(p_target,p_source))
    where value->>'productId' is null loop
    update receipt_items set product_id=dest where product_id is null and id in
      (select value::uuid from jsonb_array_elements_text(lines->'lineIds'));
    get diagnostics affected = row_count;
    if affected <> jsonb_array_length(lines->'lineIds') then raise exception 'Receipt changed'; end if;
    insert into product_aliases(user_id,product_id,raw_name_pattern,article_number)
      select auth.uid(),dest,value,null from jsonb_array_elements_text(lines->'rawNames')
      union all
      select auth.uid(),dest,p_target->>'name',value from jsonb_array_elements_text(lines->'articleNumbers');
  end loop;
  if src is not null then
    perform 1 from products where id=src and user_id=auth.uid() for update;
    if not found then raise exception 'Source unavailable'; end if;
    update receipt_items set product_id=dest where product_id=src;
    update product_aliases set product_id=dest where product_id=src;
    if exists(select from receipt_items where product_id=src) or exists(select from product_aliases where product_id=src)
      then raise exception 'Incomplete merge'; end if;
    delete from products where id=src;
    if not found then raise exception 'Source not removed'; end if;
  end if;
  return dest;
end $$;
revoke execute on function public.complete_manual_review(uuid,jsonb), public.create_shopping_list(text,jsonb),
  public.merge_receipt_products(jsonb,jsonb,text) from public,anon;
grant execute on function public.complete_manual_review(uuid,jsonb), public.create_shopping_list(text,jsonb),
  public.merge_receipt_products(jsonb,jsonb,text) to authenticated;
