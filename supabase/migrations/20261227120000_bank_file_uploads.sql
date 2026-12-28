-- Import: kom ihåg att en bankfil lästs in, även när alla rader redan fanns.
--
-- Påminnelsen på Ny budget läste bara sparade rader från en fil. En fil där
-- alla köp redan fanns (Apple Pay, överlappande export) lämnade inget spår och
-- banken såg fortsatt gammal ut.
--
-- * bank_file_uploads: en rad per inläst fil och bank, med filens datum.
-- * import_freshness(): räknar även dessa filer. En fil räknas bara om den når
--   minst lika långt som det senaste kända fildatumet, så att en gammal export
--   som läses in igen inte tystar påminnelsen. Nytt: other_count och
--   other_latest = köp efter senaste filen som kommit in på annat sätt.

CREATE TABLE IF NOT EXISTS public.bank_file_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  bank text NOT NULL,
  first_date date NOT NULL,
  last_date date NOT NULL,
  row_count integer NOT NULL CHECK (row_count > 0),
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  CHECK (first_date <= last_date)
);

CREATE INDEX IF NOT EXISTS bank_file_uploads_user_bank_idx
  ON public.bank_file_uploads (user_id, bank, uploaded_at DESC);

ALTER TABLE public.bank_file_uploads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bank_file_uploads FROM anon;
GRANT SELECT, INSERT ON public.bank_file_uploads TO authenticated;

DROP POLICY IF EXISTS "Household reads file uploads" ON public.bank_file_uploads;
CREATE POLICY "Household reads file uploads" ON public.bank_file_uploads
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.partner_connections pc
      WHERE pc.status = 'active'
        AND ((pc.user1_id = (SELECT auth.uid()) AND pc.user2_id = bank_file_uploads.user_id)
          OR (pc.user2_id = (SELECT auth.uid()) AND pc.user1_id = bank_file_uploads.user_id))
    )
  );

DROP POLICY IF EXISTS "Own file uploads are logged" ON public.bank_file_uploads;
CREATE POLICY "Own file uploads are logged" ON public.bank_file_uploads
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP FUNCTION IF EXISTS public.import_freshness();
CREATE FUNCTION public.import_freshness()
RETURNS TABLE (
  user_id uuid, bank text, latest_date date, last_upload timestamptz,
  other_count integer, other_latest date
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  WITH saved AS (
    SELECT e.user_id, e.bank, max(e.date) AS latest_date, max(e.created_at) AS last_upload
    FROM public.expenses e
    WHERE e.import_source = 'csv' AND e.bank IS NOT NULL
    GROUP BY e.user_id, e.bank
  ), files AS (
    SELECT u.user_id, u.bank, max(u.last_date) AS latest_date, max(u.uploaded_at) AS last_upload
    FROM public.bank_file_uploads u
    LEFT JOIN saved s ON s.user_id = u.user_id AND s.bank = u.bank
    WHERE s.latest_date IS NULL OR u.last_date >= s.latest_date
    GROUP BY u.user_id, u.bank
  ), known AS (
    SELECT
      coalesce(s.user_id, f.user_id) AS user_id,
      coalesce(s.bank, f.bank) AS bank,
      greatest(s.latest_date, f.latest_date) AS latest_date,
      greatest(s.last_upload, f.last_upload) AS last_upload
    FROM saved s
    FULL JOIN files f ON f.user_id = s.user_id AND f.bank = s.bank
  )
  SELECT k.user_id, k.bank, k.latest_date, k.last_upload,
    coalesce(o.n, 0)::integer, o.latest
  FROM known k
  LEFT JOIN LATERAL (
    SELECT count(*) AS n, max(e.date) AS latest
    FROM public.expenses e
    WHERE e.user_id = k.user_id AND e.bank = k.bank
      AND e.import_source IS DISTINCT FROM 'csv' AND e.date > k.latest_date
  ) o ON true
$function$;

REVOKE ALL ON FUNCTION public.import_freshness() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_freshness() TO authenticated;
