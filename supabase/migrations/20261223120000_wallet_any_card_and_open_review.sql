-- Wallet-köp: nya köp fastnar inte bakom en öppnad granskning, alla kreditkort
-- fungerar, och Kreditkort-kategorin räknas rätt för nya användare.
--
-- 1. En öppnad granskning var låst: köp som kom in efter att den öppnats låg
--    osynliga i inkorgen tills granskningen sparats OCH nästa köp gjorts. Nu
--    läggs de till sist i samma granskning, utan att röra raderna som finns.
-- 2. complete_amex_review_batch sparar bara raderna klienten skickade, som
--    complete_bank_review_batch redan gör. Annars skulle köp som kom in medan
--    granskningen var öppen sparas utan att någon sett dem.
-- 3. Bank 'Kreditkort' = kort utan egen koppling (utgivare "Annat kort").
-- 4. Den som inte har någon partner får köpen som sina egna, inte delade.
-- 5. create_default_categories sätter excludes_from_expense_total på Kreditkort
--    (fakturan betalar köp som redan räknats). Befintliga rätas också.
--
-- Kan köras flera gånger.

ALTER TABLE public.amex_sync_transactions DROP CONSTRAINT IF EXISTS amex_sync_transactions_bank_check;
ALTER TABLE public.amex_sync_transactions ADD CONSTRAINT amex_sync_transactions_bank_check
  CHECK (bank IN ('Amex', 'Norwegian', 'Kreditkort'));

ALTER TABLE public.import_batches DROP CONSTRAINT IF EXISTS import_batches_source_check;
ALTER TABLE public.import_batches ADD CONSTRAINT import_batches_source_check
  CHECK (source IN ('amex_auto', 'norwegian_auto', 'card_auto', 'bank_auto'));
CREATE UNIQUE INDEX IF NOT EXISTS import_batches_one_active_card_batch
  ON public.import_batches (user_id, source) WHERE source = 'card_auto';

CREATE OR REPLACE FUNCTION public.rebuild_wallet_review_batch(p_user_id uuid, p_bank text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  b public.import_batches%ROWTYPE;
  n integer;
  v_source text;
  v_assignment text;
BEGIN
  v_source := CASE p_bank WHEN 'Amex' THEN 'amex_auto' WHEN 'Norwegian' THEN 'norwegian_auto'
    WHEN 'Kreditkort' THEN 'card_auto' END;
  IF v_source IS NULL THEN RAISE EXCEPTION 'Okänt kort: %', p_bank; END IF;

  v_assignment := CASE WHEN EXISTS (SELECT 1 FROM public.partner_connections pc
    WHERE pc.status = 'active' AND p_user_id IN (pc.user1_id, pc.user2_id))
    THEN 'shared' ELSE 'personal' END;

  PERFORM pg_advisory_xact_lock(hashtextextended(lower(p_bank) || ':' || p_user_id::text, 0));
  INSERT INTO public.import_batches(user_id, source)
    VALUES(p_user_id, v_source) ON CONFLICT DO NOTHING;
  SELECT * INTO STRICT b FROM public.import_batches
    WHERE user_id = p_user_id AND source = v_source FOR UPDATE;

  -- Not opened yet: start over. Opened: keep every row (someone may be editing
  -- them) and only add what is new below.
  IF b.opened_at IS NULL THEN
    UPDATE public.amex_sync_transactions SET status = 'unreviewed', staging_batch_id = NULL
      WHERE user_id = p_user_id AND staging_batch_id = b.id AND status = 'staged';
    DELETE FROM public.import_staging WHERE user_id = p_user_id AND batch_id = b.id;
  END IF;

  -- Multiset matching: one existing expense consumes one occurrence, preserving
  -- two real identical purchases. Use card total for expenses entered as outlays.
  WITH ranked AS (
    SELECT r.id, r.transaction_date, r.description, r.amount,
      row_number() OVER (PARTITION BY r.transaction_date,
        upper(regexp_replace(btrim(r.description), '\s+', ' ', 'g')), r.amount
        ORDER BY (r.status = 'imported') DESC, r.first_seen_at, r.id) AS occurrence
    FROM public.amex_sync_transactions r
    WHERE r.user_id = p_user_id AND r.bank = p_bank AND r.status IN ('unreviewed', 'imported')
  )
  UPDATE public.amex_sync_transactions r SET status = 'imported'
    FROM ranked x WHERE r.id = x.id AND r.status = 'unreviewed'
    AND x.occurrence <= (
      SELECT count(*) FROM public.expenses e WHERE e.user_id = p_user_id
      AND e.bank = p_bank AND e.date = x.transaction_date
      AND upper(regexp_replace(btrim(e.description), '\s+', ' ', 'g')) =
          upper(regexp_replace(btrim(x.description), '\s+', ' ', 'g'))
      AND CASE WHEN e.is_group_purchase THEN coalesce(e.group_purchase_total, e.amount)
          ELSE e.amount END = x.amount
    );

  WITH eligible AS (
    SELECT r.*, row_number() OVER (PARTITION BY r.transaction_date,
      upper(regexp_replace(btrim(r.description), '\s+', ' ', 'g')), r.amount
      ORDER BY r.first_seen_at, r.id) AS occurrence
    FROM public.amex_sync_transactions r
    WHERE r.user_id = p_user_id AND r.bank = p_bank AND r.status = 'unreviewed'
  )
  INSERT INTO public.import_staging(batch_id,user_id,bank,date,description,amount,
    category_id,cost_assignment,is_ccm,match_source,selected,status,cardholder,
    amex_sync_transaction_id,pinned,expires_at)
  SELECT b.id,p_user_id,p_bank,r.transaction_date,r.description,r.amount,
    m.category_id,coalesce(m.cost_assignment,v_assignment),true,
    CASE WHEN m.id IS NULL THEN 'blank' ELSE 'mappning' END,true,'pending',r.cardholder,
    r.id,true,now() + interval '48 hours'
  FROM eligible r
  LEFT JOIN LATERAL (
    SELECT cm.* FROM public.category_mappings cm WHERE cm.user_id = p_user_id
      AND (cm.bank IS NULL OR lower(cm.bank) = lower(p_bank))
      AND CASE cm.match_type
        WHEN 'exact' THEN lower(r.description) = lower(cm.pattern)
        WHEN 'starts_with' THEN starts_with(lower(r.description),lower(cm.pattern))
        ELSE strpos(lower(r.description),lower(cm.pattern)) > 0 END
    ORDER BY cm.priority DESC, cm.hit_count DESC, cm.id LIMIT 1
  ) m ON true
  WHERE r.occurrence > (
    SELECT count(*) FROM public.import_staging s WHERE s.user_id = p_user_id
      AND s.bank = p_bank AND s.status = 'pending' AND s.batch_id <> b.id
      AND (s.pinned OR s.expires_at > now()) AND s.date = r.transaction_date
      AND s.amount = r.amount
      AND upper(regexp_replace(btrim(s.description), '\s+', ' ', 'g')) =
          upper(regexp_replace(btrim(r.description), '\s+', ' ', 'g'))
  );
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE public.amex_sync_transactions r SET status = 'staged', staging_batch_id = b.id
    FROM public.import_staging s WHERE s.batch_id = b.id AND s.amex_sync_transaction_id = r.id
    AND r.status = 'unreviewed';
  IF NOT EXISTS (SELECT 1 FROM public.import_staging WHERE batch_id = b.id) THEN
    DELETE FROM public.import_batches WHERE id = b.id;
    RETURN jsonb_build_object('staged',0,'batchId',NULL,'batchLocked',false);
  END IF;
  UPDATE public.import_batches SET updated_at = now() WHERE id = b.id;
  RETURN jsonb_build_object('staged',n,'batchId',b.id,'batchLocked',false);
END $function$;
REVOKE ALL ON FUNCTION public.rebuild_wallet_review_batch(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rebuild_wallet_review_batch(uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.complete_amex_review_batch(p_batch_id uuid, p_edits jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  b public.import_batches%ROWTYPE;
  r public.import_staging%ROWTYPE;
  edit jsonb;
  n integer := 0;
  budget_amount numeric;
  ids bigint[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO b FROM public.import_batches
    WHERE id = p_batch_id AND user_id = auth.uid()
    AND source IN ('amex_auto', 'norwegian_auto', 'card_auto') FOR UPDATE;
  IF NOT FOUND THEN RETURN 0; END IF;
  IF b.opened_at IS NULL THEN RAISE EXCEPTION 'Open the batch before saving'; END IF;

  -- Only the rows the client had on screen; later purchases stay for next time.
  SELECT array_agg((value->>'id')::bigint) INTO ids FROM jsonb_array_elements(p_edits);
  IF ids IS NULL THEN RETURN 0; END IF;

  FOR edit IN SELECT value FROM jsonb_array_elements(p_edits) LOOP
    UPDATE public.import_staging SET
      category_id = (edit->>'category_id')::uuid,
      cost_assignment = edit->>'cost_assignment',
      selected = (edit->>'selected')::boolean,
      is_group_purchase = coalesce((edit->>'is_group_purchase')::boolean,false),
      group_purchase_user_share = (edit->>'group_purchase_user_share')::numeric,
      group_purchase_partner_share = (edit->>'group_purchase_partner_share')::numeric,
      group_purchase_swish_recipient = edit->>'group_purchase_swish_recipient'
    WHERE id = (edit->>'id')::bigint AND batch_id = b.id AND user_id = auth.uid();
  END LOOP;
  FOR r IN SELECT * FROM public.import_staging
    WHERE batch_id = b.id AND user_id = auth.uid() AND status = 'pending' AND id = ANY(ids) FOR UPDATE LOOP
    IF r.selected AND r.amount <> 0 THEN
      IF r.category_id IS NULL THEN RAISE EXCEPTION 'Category required'; END IF;
      budget_amount := CASE WHEN r.is_group_purchase THEN
        round(coalesce(r.group_purchase_user_share,0) + coalesce(r.group_purchase_partner_share,0),2)
        ELSE r.amount END;
      -- A savings goal contribution, if any, is written by the expense trigger.
      INSERT INTO public.expenses(user_id,date,description,amount,category_id,cost_assignment,
        bank,is_ccm,is_refund,is_group_purchase,group_purchase_total,
        group_purchase_user_share,group_purchase_partner_share,
        group_purchase_swish_amount,group_purchase_swish_recipient)
      VALUES(auth.uid(),r.date,r.description,budget_amount,r.category_id,
        (CASE WHEN r.is_group_purchase THEN
          CASE WHEN coalesce(r.group_purchase_user_share,0) > 0 AND coalesce(r.group_purchase_partner_share,0) > 0 THEN 'shared'
            WHEN coalesce(r.group_purchase_partner_share,0) > 0 THEN 'partner' ELSE 'personal' END
          ELSE r.cost_assignment END)::public.cost_assignment,
        coalesce(r.bank, 'Amex'),true,budget_amount < 0,r.is_group_purchase,
        CASE WHEN r.is_group_purchase THEN r.amount END,
        r.group_purchase_user_share,r.group_purchase_partner_share,
        CASE WHEN r.is_group_purchase THEN round(r.amount - budget_amount,2) END,
        r.group_purchase_swish_recipient);
      n := n + 1;
    END IF;
    UPDATE public.amex_sync_transactions SET
      status = CASE WHEN r.selected AND r.amount <> 0 THEN 'imported' ELSE 'ignored' END,
      staging_batch_id = NULL WHERE id = r.amex_sync_transaction_id AND user_id = auth.uid();
  END LOOP;
  DELETE FROM public.import_staging WHERE batch_id = b.id AND user_id = auth.uid() AND id = ANY(ids);
  IF EXISTS (SELECT 1 FROM public.import_staging WHERE batch_id = b.id) THEN
    UPDATE public.import_batches SET opened_at = NULL, updated_at = now() WHERE id = b.id AND user_id = auth.uid();
  ELSE
    DELETE FROM public.import_batches WHERE id = b.id AND user_id = auth.uid();
  END IF;
  RETURN n;
END $function$;
REVOKE ALL ON FUNCTION public.complete_amex_review_batch(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_amex_review_batch(uuid,jsonb) TO authenticated, service_role;

-- A purchase from "another card" goes to a card without a known issuer, before
-- the default card. Otherwise unchanged.
CREATE OR REPLACE FUNCTION public.set_expense_credit_card()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_card uuid;
BEGIN
  IF NOT COALESCE(NEW.is_ccm, false) THEN
    NEW.credit_card_id := NULL;
    RETURN NEW;
  END IF;

  IF NEW.credit_card_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  WITH household AS (
    SELECT NEW.user_id AS uid
    UNION
    SELECT CASE WHEN pc.user1_id = NEW.user_id THEN pc.user2_id ELSE pc.user1_id END
    FROM partner_connections pc
    WHERE pc.status = 'active' AND (pc.user1_id = NEW.user_id OR pc.user2_id = NEW.user_id)
  )
  SELECT c.id INTO v_card
  FROM credit_cards c
  WHERE c.user_id IN (SELECT uid FROM household)
  ORDER BY
    COALESCE(lower(c.issuer) = lower(NEW.bank), false) DESC,
    (COALESCE(NEW.bank = 'Kreditkort', false) AND c.issuer IS NULL) DESC,
    c.is_default DESC,
    c.created_at
  LIMIT 1;

  NEW.credit_card_id := v_card;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_default_categories()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO categories (user_id, name, cost_type, subcategory, is_default, excludes_from_expense_total) VALUES
    -- Fixed expenses
    (NEW.id, 'A-Kassa', 'Fixed', 'Home', true, false),
    (NEW.id, 'Avgift', 'Fixed', 'Housing', true, false),
    (NEW.id, 'El', 'Fixed', 'Home', true, false),
    (NEW.id, 'Hemförsäkring', 'Fixed', 'Home', true, false),
    (NEW.id, 'Bilkostnader', 'Fixed', 'Housing', true, false),
    (NEW.id, 'Prenumerationer', 'Fixed', 'Home', true, false),
    (NEW.id, 'Ränta bolån', 'Fixed', 'Loans', true, false),
    (NEW.id, 'Övrig försäkring', 'Fixed', 'Home', true, false),
    (NEW.id, 'Övrigt Fast', 'Fixed', 'Other', true, false),
    -- Variable expenses
    (NEW.id, 'Mat', 'Variable', 'Home', true, false),
    (NEW.id, 'Hem', 'Variable', 'Home', true, false),
    (NEW.id, 'Kläder', 'Variable', 'Home', true, false),
    (NEW.id, 'Kollektivtrafik', 'Variable', 'Transport', true, false),
    (NEW.id, 'Drivmedel bil', 'Variable', 'Transport', true, false),
    (NEW.id, 'Nöje', 'Variable', 'Entertainment', true, false),
    (NEW.id, 'Restaurang', 'Variable', 'Entertainment', true, false),
    (NEW.id, 'Resor', 'Variable', 'Entertainment', true, false),
    (NEW.id, 'CSN', 'Variable', 'Other', true, false),
    (NEW.id, 'Övriga lån', 'Variable', 'Loans', true, false),
    (NEW.id, 'Kreditkort', 'Variable', 'Other', true, true),
    (NEW.id, 'Övrigt Rörligt', 'Variable', 'Other', true, false),
    -- Savings
    (NEW.id, 'Amortering', 'Savings', 'Savings', true, false),
    (NEW.id, 'Buffert', 'Savings', 'Savings', true, false),
    (NEW.id, 'Boendespar', 'Savings', 'Savings', true, false),
    (NEW.id, 'Resespar', 'Savings', 'Savings', true, false),
    (NEW.id, 'Aktier/Fonder', 'Savings', 'Savings', true, false),
    (NEW.id, 'Övrigt sparande', 'Savings', 'Savings', true, false);
  RETURN NEW;
END;
$function$;

UPDATE public.categories SET excludes_from_expense_total = true
  WHERE name = 'Kreditkort' AND is_default AND NOT excludes_from_expense_total;

-- Stage what is already stuck behind an opened review.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT DISTINCT user_id, bank FROM public.amex_sync_transactions WHERE status = 'unreviewed' LOOP
    PERFORM public.rebuild_wallet_review_batch(r.user_id, r.bank);
  END LOOP;
END $$;
