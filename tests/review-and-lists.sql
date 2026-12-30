begin;
do $$
declare
  b uuid := gen_random_uuid(); c uuid; cat uuid := (select id from categories where user_id=auth.uid() limit 1);
  edit jsonb := jsonb_build_object('id',1,'category_id',cat,'selected',true,'cost_assignment','personal');
  list_id uuid; dest uuid; src uuid; line uuid;
begin
  insert into credit_cards default values returning id into c;
  insert into import_staging(id,batch_id,user_id,description,amount,is_ccm,credit_card_id)
    values (1,b,auth.uid(),'ICA',100,true,c),(2,b,auth.uid(),'Retur',-40,true,c),(3,b,auth.uid(),'Senare',50,true,c);
  begin
    perform complete_manual_review(b,jsonb_build_array(edit,'{"id":2,"selected":true}'::jsonb));
    raise exception 'Missing category accepted';
  exception when raise_exception then if sqlerrm <> 'Category required' then raise; end if;
  end;
  assert (select count(*) from import_staging where batch_id=b)=3;
  assert not exists(select from expenses where credit_card_id=c);
  perform complete_manual_review(b,jsonb_build_array(edit,edit||'{"id":2}'));
  assert (select sum(amount) from expenses where credit_card_id=c)=60;
  assert exists(select from expenses where credit_card_id=c and is_refund and amount=-40);
  assert (select count(*) from import_staging where batch_id=b)=1;
  begin
    perform complete_manual_review(b,jsonb_build_array(edit));
    raise exception 'Stale review accepted';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform create_shopping_list('Test','[{"section":"Mejeri"}]');
    raise exception 'Invalid list accepted';
  exception when not_null_violation then null;
  end;
  assert not exists(select from shopping_lists where name='Test');
  list_id := create_shopping_list('Test','[{"section":"Mejeri","name":"Mjölk","qty_text":"2 l"}]');
  assert exists(select from shopping_list_items where shopping_list_id=list_id and name='Mjölk' and qty_text='2 l');
  insert into products(user_id,name) values(auth.uid(),'A') returning id into src;
  insert into receipt_items(product_id) values(src) returning id into line;
  insert into product_aliases(user_id,product_id,raw_name_pattern) values(auth.uid(),src,'A');
  begin
    alter table product_aliases add constraint simulate_alias_failure check (false) not valid;
    perform merge_receipt_products('{"name":"B","lineIds":[]}',jsonb_build_object('productId',src),null);
    raise exception 'Alias failure should abort the entire merge';
  exception when check_violation then null;
  end;
  assert (select product_id from receipt_items where id=line)=src;
  assert not exists(select from products where name='B');
  dest := merge_receipt_products('{"name":"B","lineIds":[]}',jsonb_build_object('productId',src),null);
  assert (select product_id from receipt_items where id=line)=dest;
  assert exists(select from product_aliases where product_id=dest and raw_name_pattern='A');
  assert not exists(select from products where id=src);
end $$;
rollback;
