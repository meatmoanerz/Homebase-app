-- Person utan konto + övertagande + fakturapåminnelse.
--
-- En användare kan lägga till någon i hushållet som inte har konto. Personen
-- blir en vanlig profil utan inloggning (profiles.managed_by = den som lade
-- till) och en vanlig aktiv partnerkoppling. Därför fungerar delning, budget,
-- inkomster och fakturafördelning som med en riktig partner.
--
-- Skaffar personen konto senare bjuder användaren in hen med en kod och väljer
-- från när allt ska följa med. När koden används byts personen utan konto ut
-- mot det riktiga kontot i en enda transaktion.

-- ---------------------------------------------------------------- kolumner --

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS managed_by uuid REFERENCES public.profiles(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS profiles_managed_by_idx
  ON public.profiles (managed_by) WHERE managed_by IS NOT NULL;
COMMENT ON COLUMN public.profiles.managed_by IS
  'Satt = person utan konto, tillagd av den här användaren. Kan aldrig logga in.';

-- transfer_*: vad inbjudaren erbjuder. history_from: vad som gäller sedan
-- kopplingen blev aktiv; inbjudarens utgifter från och med datumet syns.
ALTER TABLE public.partner_connections
  ADD COLUMN IF NOT EXISTS transfer_mode text,
  ADD COLUMN IF NOT EXISTS transfer_from date,
  ADD COLUMN IF NOT EXISTS history_from date;
ALTER TABLE public.partner_connections DROP CONSTRAINT IF EXISTS partner_connections_transfer_check;
ALTER TABLE public.partner_connections ADD CONSTRAINT partner_connections_transfer_check CHECK (
  (transfer_mode IS NULL OR transfer_mode IN ('all', 'joined', 'date'))
  AND (transfer_mode IS DISTINCT FROM 'date' OR transfer_from IS NOT NULL)
);

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS handed_over_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS expenses_handed_over_by_idx
  ON public.expenses (handed_over_by) WHERE handed_over_by IS NOT NULL;
COMMENT ON COLUMN public.expenses.handed_over_by IS
  'Den som registrerade utgiften innan den fördes över till ägarens konto.';

ALTER TABLE public.notification_settings
  ADD COLUMN IF NOT EXISTS invoice_reminder_enabled boolean NOT NULL DEFAULT true;

-- ------------------------------------------------------------------- skydd --

-- Klienten får varken ge sig själv funktioner eller peka ut en förvaltare.
CREATE OR REPLACE FUNCTION public.profiles_guard_feature_access()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.feature_access := '{}';
      NEW.managed_by := NULL;
    ELSE
      NEW.feature_access := OLD.feature_access;
      NEW.managed_by := OLD.managed_by;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.partner_connections_guard_update()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND (
    NEW.user1_id IS DISTINCT FROM OLD.user1_id
    OR NEW.user2_id IS DISTINCT FROM OLD.user2_id
    OR NEW.initiated_by IS DISTINCT FROM OLD.initiated_by
    OR NEW.invite_code IS DISTINCT FROM OLD.invite_code
    OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.transfer_mode IS DISTINCT FROM OLD.transfer_mode
    OR NEW.transfer_from IS DISTINCT FROM OLD.transfer_from
    OR NEW.history_from IS DISTINCT FROM OLD.history_from
  ) THEN
    RAISE EXCEPTION 'Bara status kan ändras på en partnerkoppling';
  END IF;
  RETURN NEW;
END;
$function$;

-- history_from sätts bara när koden används.
DROP POLICY IF EXISTS partner_connections_insert ON public.partner_connections;
CREATE POLICY partner_connections_insert ON public.partner_connections FOR INSERT
  WITH CHECK (
    initiated_by = (SELECT auth.uid())
    AND user1_id = (SELECT auth.uid())
    AND user2_id = (SELECT auth.uid())
    AND status = 'pending'
    AND invite_code IS NOT NULL
    AND expires_at IS NOT NULL
    AND expires_at <= now() + interval '1 day'
    AND history_from IS NULL
  );

-- Som tidigare ser en partner det som registrerats sedan kopplingen. Nytt:
-- har inbjudaren valt att dela bakåt syns även hens äldre utgifter, och det
-- som förts över syns för den som en gång registrerade det. Den nya
-- användarens egna gamla utgifter omfattas inte.
DROP POLICY IF EXISTS expenses_select ON public.expenses;
CREATE POLICY expenses_select ON public.expenses FOR SELECT
  USING (
    user_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.partner_connections pc
      WHERE pc.status = 'active'
        AND ((pc.user1_id = (SELECT auth.uid()) AND pc.user2_id = expenses.user_id)
          OR (pc.user2_id = (SELECT auth.uid()) AND pc.user1_id = expenses.user_id))
        AND (
          expenses.created_at >= pc.created_at
          OR (pc.history_from IS NOT NULL AND expenses.date >= pc.history_from
              AND (expenses.user_id = pc.initiated_by
                OR expenses.handed_over_by = (SELECT auth.uid())))
        )
    )
  );

-- ------------------------------------------------------ person utan konto --

-- Anropas av /api/partner/person (service role) efter att auth-användaren
-- skapats. Återanvänder en tidigare borttagen person om p_person finns.
CREATE OR REPLACE FUNCTION public.create_managed_person(
  p_owner uuid, p_person uuid, p_first_name text,
  p_transfer_mode text DEFAULT 'all', p_transfer_from date DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_name text := btrim(coalesce(p_first_name, ''));
BEGIN
  IF v_name = '' OR length(v_name) > 60 THEN
    RAISE EXCEPTION 'invalid_name';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('household:' || p_owner::text, 0));

  IF EXISTS (
    SELECT 1 FROM public.partner_connections
    WHERE status = 'active' AND p_owner IN (user1_id, user2_id)
  ) THEN
    RAISE EXCEPTION 'already_connected';
  END IF;

  UPDATE public.profiles p
     SET managed_by = p_owner,
         first_name = v_name,
         last_name = '',
         onboarding_completed = true,
         salary_day = o.salary_day
    FROM public.profiles o
   WHERE p.id = p_person AND o.id = p_owner AND p.id <> o.id
     AND (p.managed_by = p_owner OR p.managed_by IS NULL)
     -- Spärr: ett riktigt konto kan aldrig göras om till en person utan konto.
     AND p.email LIKE '%@person.homebase.invalid';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'person_not_found';
  END IF;

  INSERT INTO public.partner_connections
    (user1_id, user2_id, initiated_by, status, transfer_mode, transfer_from)
  VALUES (p_owner, p_person, p_owner, 'active', coalesce(p_transfer_mode, 'all'), p_transfer_from)
  ON CONFLICT (user1_id, user2_id) DO UPDATE
    SET status = 'active',
        transfer_mode = excluded.transfer_mode,
        transfer_from = excluded.transfer_from;

  RETURN p_person;
END;
$function$;
REVOKE ALL ON FUNCTION public.create_managed_person(uuid, uuid, text, text, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_managed_person(uuid, uuid, text, text, date) TO service_role;

CREATE OR REPLACE FUNCTION public.rename_managed_person(p_first_name text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_name text := btrim(coalesce(p_first_name, ''));
BEGIN
  IF v_name = '' OR length(v_name) > 60 THEN
    RETURN false;
  END IF;
  UPDATE public.profiles p SET first_name = v_name
   WHERE p.managed_by = (SELECT auth.uid())
     AND EXISTS (SELECT 1 FROM public.partner_connections pc
                 WHERE pc.status = 'active'
                   AND pc.user1_id = (SELECT auth.uid()) AND pc.user2_id = p.id);
  RETURN FOUND;
END;
$function$;
REVOKE ALL ON FUNCTION public.rename_managed_person(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rename_managed_person(text) TO authenticated;

-- ------------------------------------------------------------- övertagande --

-- Från vilket datum inbjudan gäller. NULL = som en vanlig koppling.
CREATE OR REPLACE FUNCTION private.invite_history_from(p_mode text, p_from date)
RETURNS date LANGUAGE sql STABLE SET search_path TO ''
AS $function$
  SELECT CASE p_mode
    WHEN 'all' THEN date '1900-01-01'
    WHEN 'date' THEN least(p_from, (now() AT TIME ZONE 'Europe/Stockholm')::date)
    WHEN 'joined' THEN (now() AT TIME ZONE 'Europe/Stockholm')::date
  END
$function$;

-- Utgifter som är den andra personens och därför följer med. Utlägg, resebudgetar
-- och insättningar till sparmål ligger kvar: de hör ihop med den som skapade dem.
CREATE OR REPLACE FUNCTION private.transferable_expenses(p_owner uuid, p_from date)
RETURNS SETOF uuid LANGUAGE sql STABLE SET search_path TO ''
AS $function$
  SELECT e.id
  FROM public.expenses e
  JOIN public.categories c ON c.id = e.category_id
  WHERE e.user_id = p_owner
    AND e.cost_assignment = 'partner'
    AND e.date >= p_from
    AND NOT coalesce(e.is_group_purchase, false)
    AND e.temporary_budget_id IS NULL
    AND c.linked_savings_goal_id IS NULL
$function$;
REVOKE ALL ON FUNCTION private.invite_history_from(text, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.transferable_expenses(uuid, date) FROM PUBLIC, anon, authenticated;

-- Vad en kod innebär, så att den som fått den kan välja innan något händer.
CREATE OR REPLACE FUNCTION public.preview_partner_invite(p_invite_code text)
RETURNS json
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_invite public.partner_connections%ROWTYPE;
  v_from date;
BEGIN
  IF v_user IS NULL THEN
    RETURN json_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  SELECT * INTO v_invite FROM public.partner_connections
   WHERE invite_code = upper(btrim(p_invite_code)) AND status = 'pending' AND expires_at > now();
  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'error', 'invalid_or_expired_code');
  END IF;
  IF v_invite.initiated_by = v_user THEN
    RETURN json_build_object('success', false, 'error', 'cannot_join_own_invite');
  END IF;

  v_from := private.invite_history_from(v_invite.transfer_mode, v_invite.transfer_from);
  RETURN json_build_object(
    'success', true,
    'inviter_name', (SELECT first_name FROM public.profiles WHERE id = v_invite.initiated_by),
    'person_name', (SELECT p.first_name FROM public.partner_connections pc
                    JOIN public.profiles p ON p.id = pc.user2_id AND p.managed_by = pc.user1_id
                    WHERE pc.status = 'active' AND pc.user1_id = v_invite.initiated_by),
    'transfer_mode', v_invite.transfer_mode,
    'transfer_from', CASE WHEN v_invite.transfer_mode = 'date' THEN v_from END,
    'expense_count', CASE WHEN v_from IS NULL THEN 0
      ELSE (SELECT count(*) FROM private.transferable_expenses(v_invite.initiated_by, v_from)) END
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.preview_partner_invite(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_partner_invite(text) TO authenticated;

-- Ny parameter p_take_over. Gamla klienter skickar två argument och får då
-- samma koppling som förut, utan att något förs över.
DROP FUNCTION IF EXISTS public.join_partner_connection(text, uuid);
CREATE OR REPLACE FUNCTION public.join_partner_connection(
  p_invite_code text, p_user_id uuid, p_take_over boolean DEFAULT false
) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_invite public.partner_connections%ROWTYPE;
  v_inviter uuid;
  v_person uuid;
  v_from date;
  v_moved integer := 0;
BEGIN
  IF v_user IS NULL THEN
    RETURN json_build_object('success', false, 'error', 'not_authenticated');
  END IF;

  SELECT * INTO v_invite FROM public.partner_connections
   WHERE invite_code = upper(btrim(p_invite_code)) AND status = 'pending' AND expires_at > now()
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'error', 'invalid_or_expired_code');
  END IF;
  v_inviter := v_invite.initiated_by;
  IF v_inviter = v_user THEN
    RETURN json_build_object('success', false, 'error', 'cannot_join_own_invite');
  END IF;

  -- Fast ordning så att två samtidiga kopplingar inte låser varandra.
  PERFORM pg_advisory_xact_lock(hashtextextended('household:' || least(v_user, v_inviter)::text, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('household:' || greatest(v_user, v_inviter)::text, 0));

  -- Inbjudaren får ha en person utan konto; det är hen som byts ut.
  SELECT p.id INTO v_person
    FROM public.partner_connections pc
    JOIN public.profiles p ON p.id = pc.user2_id AND p.managed_by = v_inviter
   WHERE pc.status = 'active' AND pc.user1_id = v_inviter;

  IF EXISTS (
    SELECT 1 FROM public.partner_connections pc
    JOIN public.profiles p ON p.id = pc.user2_id AND p.managed_by = v_user
    WHERE pc.status = 'active' AND pc.user1_id = v_user
  ) THEN
    RETURN json_build_object('success', false, 'error', 'has_managed_person');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.partner_connections pc
    WHERE pc.status = 'active'
      AND (v_user IN (pc.user1_id, pc.user2_id) OR v_inviter IN (pc.user1_id, pc.user2_id))
      AND (v_person IS NULL OR pc.user2_id <> v_person)
  ) THEN
    RETURN json_build_object('success', false, 'error', 'already_connected');
  END IF;

  IF p_take_over THEN
    v_from := private.invite_history_from(v_invite.transfer_mode, v_invite.transfer_from);
  END IF;

  IF v_from IS NOT NULL THEN
    -- Den nya användaren har egna standardkategorier; matcha på namn och skapa
    -- dem som saknas. Egna kategorier syns redan för båda och behålls.
    INSERT INTO public.categories
      (user_id, name, cost_type, subcategory, default_value, is_default, is_shared_expense, excludes_from_expense_total)
    SELECT DISTINCT v_user, c.name, c.cost_type, c.subcategory, 0, true, c.is_shared_expense, c.excludes_from_expense_total
      FROM public.categories c
     WHERE c.user_id = v_inviter AND c.is_default
       AND (EXISTS (SELECT 1 FROM public.expenses e
                    WHERE e.category_id = c.id AND e.id IN (SELECT private.transferable_expenses(v_inviter, v_from)))
         OR EXISTS (SELECT 1 FROM public.recurring_expenses r
                    WHERE r.category_id = c.id AND r.user_id = v_inviter AND r.cost_assignment = 'partner'))
    ON CONFLICT (user_id, name) DO NOTHING;

    -- "partner" på inbjudarens konto = 100 % den nya användaren, alltså
    -- "personal" på hens eget. Hushållets och fakturans summor är oförändrade.
    UPDATE public.expenses e
       SET user_id = v_user,
           cost_assignment = 'personal',
           assigned_to = NULL,
           handed_over_by = v_inviter,
           category_id = coalesce((
             SELECT mine.id FROM public.categories theirs
             JOIN public.categories mine ON mine.user_id = v_user AND mine.name = theirs.name
             WHERE theirs.id = e.category_id AND theirs.is_default), e.category_id)
     WHERE e.id IN (SELECT private.transferable_expenses(v_inviter, v_from));
    GET DIAGNOSTICS v_moved = ROW_COUNT;

    UPDATE public.recurring_expenses r
       SET user_id = v_user,
           cost_assignment = 'personal',
           assigned_to = NULL,
           category_id = coalesce((
             SELECT mine.id FROM public.categories theirs
             JOIN public.categories mine ON mine.user_id = v_user AND mine.name = theirs.name
             WHERE theirs.id = r.category_id AND theirs.is_default), r.category_id)
     WHERE r.user_id = v_inviter AND r.cost_assignment = 'partner'
       AND NOT EXISTS (SELECT 1 FROM public.categories c
                       WHERE c.id = r.category_id AND c.linked_savings_goal_id IS NOT NULL);
  END IF;

  IF v_person IS NOT NULL THEN
    -- Inkomsterna beskriver personen och behövs i hushållets gamla budgetar, så
    -- de följer alltid med. Har den nya användaren lagt in egna gäller de.
    UPDATE public.monthly_incomes mi SET user_id = v_user
     WHERE mi.user_id = v_person
       AND NOT EXISTS (SELECT 1 FROM public.monthly_incomes own
                       WHERE own.user_id = v_user AND own.period = mi.period AND own.name = mi.name);
    UPDATE public.incomes i SET user_id = v_user
     WHERE i.user_id = v_person
       AND NOT EXISTS (SELECT 1 FROM public.incomes own
                       WHERE own.user_id = v_user AND own.name = i.name);

    UPDATE public.budgets SET partner_id = v_user WHERE partner_id = v_person;
    UPDATE public.savings_goals SET partner_id = v_user WHERE partner_id = v_person;
    UPDATE public.temporary_budgets SET partner_id = v_user WHERE partner_id = v_person;
    UPDATE public.categories SET shared_with = v_user WHERE shared_with = v_person;
    UPDATE public.expenses SET assigned_to = v_user WHERE assigned_to = v_person;
    UPDATE public.recurring_expenses SET assigned_to = v_user WHERE assigned_to = v_person;
    UPDATE public.budget_item_assignments SET user_id = v_user WHERE user_id = v_person;
    UPDATE public.household_settlement_checks
       SET step = replace(step, v_person::text, v_user::text)
     WHERE user_id = v_inviter AND step LIKE '%' || v_person::text || '%';

    -- Tar med sig profilen, kopplingen och eventuella dubbletter ovan.
    DELETE FROM auth.users WHERE id = v_person;
  END IF;

  -- En gammal, avslutad koppling mellan samma två blockerade tidigare en ny.
  DELETE FROM public.partner_connections
   WHERE id <> v_invite.id AND status <> 'active'
     AND ((user1_id = v_inviter AND user2_id = v_user) OR (user1_id = v_user AND user2_id = v_inviter));

  UPDATE public.partner_connections
     SET user2_id = v_user, status = 'active', invite_code = NULL, history_from = v_from
   WHERE id = v_invite.id;

  RETURN json_build_object(
    'success', true, 'connection_id', v_invite.id,
    'partner_id', v_inviter, 'moved_expenses', v_moved
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.join_partner_connection(text, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_partner_connection(text, uuid, boolean) TO authenticated;
