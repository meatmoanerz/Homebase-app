-- Minimal contracts for tables and columns missing from the initial schema.
alter table budget_items add column ccm_amount numeric,add column is_manual_amount boolean;
alter table expenses drop constraint expenses_amount_check,
  add column bank text, add column credit_card_id uuid, add column is_refund boolean,
  add column import_source text, add column is_group_purchase boolean,
  add column group_purchase_total numeric, add column group_purchase_user_share numeric,
  add column group_purchase_partner_share numeric, add column group_purchase_swish_amount numeric,
  add column group_purchase_swish_recipient text, add check(amount>=0 or is_refund is true);
create table import_staging(id bigint primary key,batch_id uuid,user_id uuid,status text default 'pending',
  date date default current_date,description text,amount numeric,bank text,is_ccm boolean,
  bank_sync_transaction_id uuid,amex_sync_transaction_id uuid);
create table credit_cards(id uuid primary key default gen_random_uuid());
create table shopping_lists(id uuid primary key default gen_random_uuid(),user_id uuid,name text);
create table shopping_list_items(user_id uuid,shopping_list_id uuid,section text not null,sort int,name text not null,qty_text text,price_source text);
create table products(id uuid primary key default gen_random_uuid(),user_id uuid,name text,unit text,product_group text);
create table product_aliases(user_id uuid,product_id uuid,raw_name_pattern text,article_number text);
create table receipt_items(id uuid primary key default gen_random_uuid(),product_id uuid);
alter table expenses add column handed_over_by uuid;
create table partner_connections(user1_id uuid,user2_id uuid,initiated_by uuid,status text,created_at timestamptz,history_from date);
alter table expenses enable row level security;
grant usage on schema auth to authenticated;
grant select on partner_connections to authenticated;
grant select,delete on expenses to authenticated;
