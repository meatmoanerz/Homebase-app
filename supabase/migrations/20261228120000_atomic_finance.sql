-- Caller privileges and RLS apply throughout. A failed child write aborts the whole operation.
create or replace function public.save_budget(p_id uuid,p_expected timestamptz,p_header jsonb,p_items jsonb)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  h budgets; i budget_items; row_data jsonb; item_id uuid; budget_key uuid;
begin
  if auth.uid() is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Invalid budget request';
  end if;
  h := jsonb_populate_record(null::budgets,p_header);
  if p_id is null then
    insert into budgets(user_id,period,total_income,total_expenses,total_cashflow_expenses,
      total_ccm_expenses,total_savings,net_balance,savings_ratio)
    values(auth.uid(),h.period,h.total_income,h.total_expenses,h.total_cashflow_expenses,
      h.total_ccm_expenses,h.total_savings,h.net_balance,h.savings_ratio) returning id into budget_key;
  else
    update budgets set total_income=h.total_income,total_expenses=h.total_expenses,
      total_cashflow_expenses=h.total_cashflow_expenses,total_ccm_expenses=h.total_ccm_expenses,
      total_savings=h.total_savings,net_balance=h.net_balance,savings_ratio=h.savings_ratio,
      updated_at=clock_timestamp()
    where id=p_id and period=h.period and updated_at is not distinct from p_expected
    returning id into budget_key;
    if not found then raise sqlstate 'PT409' using message='Budget changed'; end if;
    delete from budget_items where budget_id=budget_key;
    if exists(select from budget_items where budget_id=budget_key) then raise exception 'Incomplete replacement'; end if;
  end if;
  for row_data in select value from jsonb_array_elements(p_items) loop
    i := jsonb_populate_record(null::budget_items,row_data);
    insert into budget_items(budget_id,category_id,name,type,amount,is_ccm,ccm_amount,is_manual_amount)
      values(budget_key,i.category_id,i.name,i.type,i.amount,i.is_ccm,i.ccm_amount,i.is_manual_amount)
      returning id into item_id;
    if row_data->>'user_amount' is not null then
      insert into budget_item_assignments(budget_item_id,user_id,amount)
        values(item_id,auth.uid(),(row_data->>'user_amount')::numeric);
    end if;
  end loop;
  return budget_key;
end $$;

-- Both button and scheduler lock templates in id order before checking the calendar month.
create or replace function public.register_recurring(p_day date,p_due_only boolean)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  first_day date := date_trunc('month',p_day)::date;
  next_month date := (first_day+interval '1 month')::date;
  r recurring_expenses;
  skipped integer := 0;
  details jsonb := '[]'::jsonb;
begin
  if p_day is null or p_due_only is null then raise exception 'Missing date or mode'; end if;
  for r in select * from recurring_expenses where is_active
      and (current_user='service_role' or user_id=auth.uid())
      and (not p_due_only or least(first_day+day_of_month-1,next_month-1)=p_day)
      order by id for update loop
    if not exists(select from expenses where recurring_expense_id=r.id and date>=first_day and date<next_month) then
      insert into expenses(user_id,category_id,amount,description,date,cost_assignment,assigned_to,is_ccm,is_recurring,recurring_expense_id)
      values(r.user_id,r.category_id,r.amount,r.description,least(first_day+r.day_of_month-1,next_month-1),
        r.cost_assignment,r.assigned_to,r.is_ccm,true,r.id);
      details := details || jsonb_build_array(jsonb_build_object(
        'description', r.description, 'amount', r.amount, 'user_id', r.user_id));
    else
      skipped := skipped+1;
    end if;
  end loop;
  return jsonb_build_object('processed',jsonb_array_length(details),'skipped',skipped,'details',details);
end $$;
revoke execute on function public.save_budget(uuid,timestamptz,jsonb,jsonb), public.register_recurring(date,boolean) from public,anon;
grant execute on function public.save_budget(uuid,timestamptz,jsonb,jsonb) to authenticated;
grant execute on function public.register_recurring(date,boolean) to authenticated,service_role;
