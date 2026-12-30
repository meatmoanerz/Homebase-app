begin;
insert into partner_connections(user1_id,user2_id,status,created_at)
  select auth.uid(),id,'active',now()-interval '1 day' from profiles where id<>auth.uid() order by id limit 1;
insert into expenses(user_id,category_id,amount,description)
  select id,(select id from categories limit 1),250,
    case when id=auth.uid() then 'own' when id=(select user2_id from partner_connections) then 'partner' else 'unrelated' end
  from profiles;
set local role authenticated;
do $$
begin
  assert (select count(*) from expenses)=2;
  assert exists(select from expenses where description='partner');
  assert not exists(select from expenses where description='unrelated');
  delete from expenses where description='partner';
  assert not found;
  delete from expenses where description='own';
  assert found;
end $$;
reset role;
do $$
begin
  assert (select count(*) from expenses)=2;
  assert exists(select from expenses where description='partner' and amount=250);
end $$;
rollback;
