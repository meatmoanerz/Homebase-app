-- Run only against an isolated test schema with a synthetic authenticated profile and category.
begin;
do $$
declare
  cat uuid := (select id from categories where user_id=auth.uid() limit 1);
  header jsonb := '{"period":"2098-02","total_income":9000,"total_expenses":4000,"total_cashflow_expenses":4000,"total_ccm_expenses":0,"total_savings":0,"net_balance":5000,"savings_ratio":0}';
  item jsonb := jsonb_build_object('name','Mat','type','variableExpense','category_id',cat,'amount',4000,'user_amount',3000,'is_ccm',false,'is_manual_amount',true);
  b uuid; stamp timestamptz; template uuid;
begin
  assert cat is not null;
  b := save_budget(null,null,header,jsonb_build_array(item));
  select updated_at into strict stamp from budgets where id=b;
  begin
    perform save_budget(b,stamp,header||'{"total_expenses":4500}',jsonb_build_array(item,item||'{"name":null}'));
    raise exception 'Should reject a missing name';
  exception when not_null_violation then null;
  end;
  assert (select total_expenses from budgets where id=b)=4000;
  assert (select count(*) from budget_items i join budget_item_assignments a on a.budget_item_id=i.id
          where i.budget_id=b and i.amount=4000 and a.amount=3000)=1;
  begin
    perform save_budget(b,stamp-interval '1 second',header,'[]');
    raise exception 'Should reject stale writer';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform save_budget(b,stamp,header,jsonb_build_array(item||'{"user_amount":9999999999999}'));
    raise exception 'Should reject invalid split';
  exception when numeric_value_out_of_range then null;
  end;
  assert (select count(*) from budget_items i join budget_item_assignments a on a.budget_item_id=i.id
          where i.budget_id=b and i.amount=4000 and a.amount=3000)=1;
  perform save_budget(b,stamp,header||'{"total_expenses":4500,"total_cashflow_expenses":4000,"total_ccm_expenses":500,"net_balance":4500}',
    jsonb_build_array(item||'{"amount":4500,"ccm_amount":500}'));
  assert (select total_expenses from budgets where id=b)=4500;
  assert (select ccm_amount from budget_items where budget_id=b)=500;
  assert (select amount from budget_items where budget_id=b)=4500;
  insert into recurring_expenses(user_id,category_id,description,amount,day_of_month)
    values(auth.uid(),cat,'Test',50,30) returning id into template;
  assert register_recurring('2098-02-28',false)->>'processed'='1';
  assert register_recurring('2098-02-28',true)->>'skipped'='1';
  assert (select count(*) from expenses where recurring_expense_id=template)=1;
  assert (select date from expenses where recurring_expense_id=template)='2098-02-28';
  perform register_recurring('2096-02-29',true);
  assert exists(select from expenses where recurring_expense_id=template and date='2096-02-29');
end $$;
rollback;
