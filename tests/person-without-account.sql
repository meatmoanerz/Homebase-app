-- Körs efter migrationen, i en BEGIN/ROLLBACK. Skapar egna användare och rör
-- inga befintliga rader.
DO $$
DECLARE
  a uuid := gen_random_uuid(); -- registrerar åt hushållet
  b uuid := gen_random_uuid(); -- får eget konto senare
  c uuid := gen_random_uuid(); -- ett annat hushåll
  s uuid; mode text; r json; n numeric; before numeric; after numeric;
  cat_a uuid; cat_own uuid; cat_goal uuid; goal uuid; card uuid;
  as_a text := json_build_object('sub', a, 'role', 'authenticated')::text;
  as_b text := json_build_object('sub', b, 'role', 'authenticated')::text;
  as_c text := json_build_object('sub', c, 'role', 'authenticated')::text;
BEGIN
  INSERT INTO auth.users(id, email, raw_user_meta_data) VALUES
    (a, a||'@example.invalid', '{"first_name":"Anna"}'), (b, b||'@example.invalid', '{"first_name":"Bo"}'),
    (c, c||'@example.invalid', '{"first_name":"Cia"}');
  UPDATE public.profiles SET created_at = now() - interval '1 year' WHERE id IN (a, b, c);

  -- Riktiga konton kan inte göras om till en person utan konto
  BEGIN
    PERFORM public.create_managed_person(c, b, 'Stulen');
    RAISE EXCEPTION 'FEL: ett riktigt konto blev en person utan konto';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'person_not_found' THEN RAISE; END IF;
  END;

  SELECT id INTO STRICT cat_a FROM public.categories WHERE user_id = a AND is_default AND name = 'Mat' ;

  FOREACH mode IN ARRAY ARRAY['date', 'all', 'decline'] LOOP
    BEGIN -- varje fall börjar om från noll
      s := gen_random_uuid();
      INSERT INTO auth.users(id, email) VALUES (s, s||'@person.homebase.invalid');
      PERFORM public.create_managed_person(a, s, '  Bosse ');
      IF (SELECT first_name FROM public.profiles WHERE id = s) <> 'Bosse' THEN RAISE EXCEPTION 'FEL: namnet'; END IF;
      BEGIN
        PERFORM public.create_managed_person(a, s, 'Två');
        RAISE EXCEPTION 'FEL: två personer';
      EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'already_connected' THEN RAISE; END IF; END;

      INSERT INTO public.categories(user_id,name,cost_type,subcategory) VALUES (a,'Hästen','Variable','Other') RETURNING id INTO cat_own;
      INSERT INTO public.categories(user_id,name,cost_type,subcategory) VALUES (a,'Resa','Savings','Savings') RETURNING id INTO cat_goal;
      INSERT INTO public.savings_goals(user_id,category_id,partner_id,name,is_shared) VALUES (a,cat_goal,s,'Resa',true) RETURNING id INTO goal;
      UPDATE public.categories SET linked_savings_goal_id = goal WHERE id = cat_goal;
      INSERT INTO public.credit_cards(user_id,name,is_default) VALUES (a,'Kortet',true) RETURNING id INTO card;
      INSERT INTO public.monthly_incomes(user_id,period,name,amount) VALUES (s,'2026-01','Lön',30000),(s,'2026-06','Lön',31000),(a,'2026-06','Lön',40000);
      INSERT INTO public.monthly_incomes(user_id,period,name,amount) VALUES (b,'2026-06','Lön',32000);
      INSERT INTO public.recurring_expenses(user_id,category_id,description,amount,cost_assignment) VALUES (a,cat_a,'Bos gym',300,'partner'),(a,cat_a,'Hyra',9000,'shared');
      -- Annas rader, registrerade för länge sedan
      INSERT INTO public.expenses(user_id,category_id,amount,description,date,cost_assignment,is_ccm,created_at) VALUES
        (a,cat_a,100,'bo gammal','2026-02-01','partner',false,'2026-02-01'),
        (a,cat_a,200,'bo ny','2026-06-10','partner',true,'2026-06-10'),
        (a,cat_own,250,'bo häst','2026-06-11','partner',false,'2026-06-11'),
        (a,cat_goal,500,'bo sparar','2026-06-12','partner',false,'2026-06-12'),
        (a,cat_a,400,'delad ny','2026-06-13','shared',false,'2026-06-13'),
        (a,cat_a,60,'anna egen','2026-06-14','personal',false,'2026-06-14'),
        (a,cat_a,70,'anna gammal','2026-02-02','personal',false,'2026-02-02');
      INSERT INTO public.expenses(user_id,category_id,amount,description,date,cost_assignment,is_group_purchase,group_purchase_total,group_purchase_user_share,group_purchase_partner_share,created_at)
        VALUES (a,cat_a,90,'utlägg','2026-06-15','partner',true,180,0,90,'2026-06-15');
      INSERT INTO public.household_settlement_checks(user_id,period,step) VALUES (a,'2026-06','deposit:'||s);
      -- Bos eget liv före kopplingen: får aldrig synas för Anna
      INSERT INTO public.expenses(user_id,category_id,amount,description,date,created_at)
        SELECT b,id,999,'bos hemlighet','2026-06-20','2026-06-20' FROM public.categories WHERE user_id=b AND name='Mat';

      SELECT sum(CASE WHEN user_id=a THEN CASE cost_assignment WHEN 'partner' THEN amount WHEN 'shared' THEN amount/2 ELSE 0 END
                      WHEN description<>'bos hemlighet' THEN amount ELSE 0 END) INTO before
        FROM public.expenses WHERE user_id IN (a,b);

      -- Inbjudan skapas av klienten, med RLS
      PERFORM set_config('request.jwt.claims', as_a, true), set_config('request.jwt.claim.sub', a::text, true);
      SET LOCAL ROLE authenticated;
      INSERT INTO public.partner_connections(user1_id,user2_id,initiated_by,invite_code,expires_at,transfer_mode,transfer_from)
        VALUES (a,a,a,'TST001',now()+interval '1 hour', CASE mode WHEN 'date' THEN 'date' ELSE 'all' END, CASE mode WHEN 'date' THEN date '2026-06-01' END);
      BEGIN
        UPDATE public.partner_connections SET transfer_mode='joined' WHERE invite_code='TST001' AND status='pending';
        RAISE EXCEPTION 'FEL: klienten ändrade inbjudan';
      EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FEL%' THEN RAISE; END IF; WHEN insufficient_privilege THEN NULL; END;
      IF NOT public.rename_managed_person('Bo') THEN RAISE EXCEPTION 'FEL: byta namn'; END IF;
      UPDATE public.profiles SET managed_by = c WHERE id = a;
      IF (SELECT managed_by FROM public.profiles WHERE id = a) IS NOT NULL THEN RAISE EXCEPTION 'FEL: managed_by gick att ändra'; END IF;
      IF (public.join_partner_connection('TST001', a)->>'error') <> 'cannot_join_own_invite' THEN RAISE EXCEPTION 'FEL: egen kod'; END IF;
      RESET ROLE;

      -- Ett annat hushåll kan inte röra personen och ser ingenting
      PERFORM set_config('request.jwt.claims', as_c, true), set_config('request.jwt.claim.sub', c::text, true);
      SET LOCAL ROLE authenticated;
      IF public.rename_managed_person('Kapad') THEN RAISE EXCEPTION 'FEL: annan bytte namn'; END IF;
      SELECT count(*) INTO n FROM public.expenses WHERE user_id <> c; IF n <> 0 THEN RAISE EXCEPTION 'FEL: läcka till annat hushåll'; END IF;
      SELECT count(*) INTO n FROM public.profiles WHERE id <> c; IF n <> 0 THEN RAISE EXCEPTION 'FEL: profil läcker'; END IF;
      RESET ROLE;

      -- Bo ser ingenting förrän koden används
      PERFORM set_config('request.jwt.claims', as_b, true), set_config('request.jwt.claim.sub', b::text, true);
      SET LOCAL ROLE authenticated;
      SELECT count(*) INTO n FROM public.expenses WHERE user_id = a; IF n <> 0 THEN RAISE EXCEPTION 'FEL: syns före koppling'; END IF;
      r := public.preview_partner_invite('tst001');
      IF r->>'person_name' <> 'Bo' OR (r->>'expense_count')::int <> (CASE mode WHEN 'date' THEN 2 ELSE 3 END) THEN RAISE EXCEPTION 'FEL: förhandsvisning %', r; END IF;
      r := public.join_partner_connection('tst001', b, mode <> 'decline');
      IF NOT (r->>'success')::boolean THEN RAISE EXCEPTION 'FEL: koppling %', r; END IF;
      IF (r->>'moved_expenses')::int <> (CASE mode WHEN 'date' THEN 2 WHEN 'all' THEN 3 ELSE 0 END) THEN RAISE EXCEPTION 'FEL: % flyttade %', mode, r; END IF;

      -- Vad Bo ser av Annas rader
      SELECT count(*) INTO n FROM public.expenses WHERE user_id = a;
      IF n <> (CASE mode WHEN 'date' THEN 4 WHEN 'all' THEN 5 ELSE 0 END) THEN RAISE EXCEPTION 'FEL: % Bo ser % av Annas', mode, n; END IF;
      SELECT count(*) INTO n FROM public.expenses e LEFT JOIN public.categories k ON k.id=e.category_id WHERE e.user_id=b AND k.id IS NULL;
      IF n <> 0 THEN RAISE EXCEPTION 'FEL: kategori saknas'; END IF;
      IF (public.join_partner_connection('TST001', b)->>'error') <> 'invalid_or_expired_code' THEN RAISE EXCEPTION 'FEL: koden gick två gånger'; END IF;
      RESET ROLE;

      -- Vad Anna ser: allt som var hennes, men inte Bos gamla eget
      PERFORM set_config('request.jwt.claims', as_a, true), set_config('request.jwt.claim.sub', a::text, true);
      SET LOCAL ROLE authenticated;
      SELECT count(*) INTO n FROM public.expenses; IF n <> 8 THEN RAISE EXCEPTION 'FEL: % Anna ser % rader', mode, n; END IF;
      IF EXISTS (SELECT 1 FROM public.expenses WHERE description='bos hemlighet') THEN RAISE EXCEPTION 'FEL: Bos gamla utgift syns'; END IF;
      SELECT sum(amount) INTO n FROM public.monthly_incomes WHERE user_id=b;
      IF n <> 62000 THEN RAISE EXCEPTION 'FEL: inkomster %', n; END IF;
      RESET ROLE;

      SELECT sum(CASE WHEN user_id=a THEN CASE cost_assignment WHEN 'partner' THEN amount WHEN 'shared' THEN amount/2 ELSE 0 END
                      WHEN description<>'bos hemlighet' THEN amount ELSE 0 END) INTO after
        FROM public.expenses WHERE user_id IN (a,b);
      IF before <> after THEN RAISE EXCEPTION 'FEL: % Bos del ändrades % -> %', mode, before, after; END IF;
      IF (SELECT user2_amount FROM public.savings_goal_contributions WHERE savings_goal_id=goal) <> 500 THEN RAISE EXCEPTION 'FEL: sparmål'; END IF;
      IF EXISTS (SELECT 1 FROM auth.users WHERE id=s) OR EXISTS (SELECT 1 FROM public.profiles WHERE id=s) THEN RAISE EXCEPTION 'FEL: personen finns kvar'; END IF;
      IF (SELECT partner_id FROM public.savings_goals WHERE id=goal) <> b THEN RAISE EXCEPTION 'FEL: sparmålets partner'; END IF;
      IF NOT EXISTS (SELECT 1 FROM public.household_settlement_checks WHERE step='deposit:'||b) THEN RAISE EXCEPTION 'FEL: avstämning'; END IF;
      SELECT count(*) INTO n FROM public.partner_connections WHERE status='active' AND a IN (user1_id,user2_id); IF n<>1 THEN RAISE EXCEPTION 'FEL: % kopplingar', n; END IF;
      SELECT count(*) INTO n FROM public.recurring_expenses WHERE user_id=b AND cost_assignment='personal';
      IF n <> (CASE mode WHEN 'decline' THEN 0 ELSE 1 END) THEN RAISE EXCEPTION 'FEL: återkommande'; END IF;

      -- Koppla från och ihop igen, åt samma håll (blockerades tidigare)
      UPDATE public.partner_connections SET status='revoked' WHERE status='active' AND user1_id=a;
      INSERT INTO public.partner_connections(user1_id,user2_id,initiated_by,invite_code,expires_at) VALUES (a,a,a,'TST002',now()+interval '1 hour');
      PERFORM set_config('request.jwt.claims', as_b, true), set_config('request.jwt.claim.sub', b::text, true);
      r := public.join_partner_connection('TST002', b);
      IF NOT (r->>'success')::boolean OR (r->>'moved_expenses')::int <> 0 THEN RAISE EXCEPTION 'FEL: koppla ihop igen %', r; END IF;

      RAISE EXCEPTION 'nästa fall';
    EXCEPTION WHEN raise_exception THEN
      RESET ROLE;
      IF SQLERRM <> 'nästa fall' THEN RAISE; END IF;
    END;
    RAISE NOTICE 'OK %', mode;
  END LOOP;
END $$;
