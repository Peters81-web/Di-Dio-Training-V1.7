-- =====================================================================
-- MIGRAZIONE 012 — I messaggi con Alex
--
-- Da eseguire nel Supabase SQL Editor. Prima o dopo il merge e' uguale.
--
-- SICUREZZA:
--   * ADDITIVA: due tabelle nuove, nessuna riga esistente toccata.
--   * IDEMPOTENTE: si puo' rieseguire senza danni.
--   * Se NON viene eseguita, la pagina Coach resta il generatore di piani.
--
-- COME FUNZIONA
--   L'utente scrive una riga (autore 'io'), il server avvisa Alex, Alex
--   risponde con una riga sua (autore 'alex', risposta_a = la domanda).
--   Se propone di cambiare delle schede, le mette in "proposta": NON le
--   scrive in workout_plans. Lo fa l'app, con i permessi dell'utente, e
--   solo dopo che ha toccato "Metti in programma".
--
-- CHI PUO' USARLO
--   Alex e' un'attivita' programmata nell'account Claude di chi gestisce
--   l'app: ogni messaggio consuma il suo abbonamento. Per questo serve
--   una riga in coach_utenti, e dall'app non la si puo' aggiungere.
--   Dopo la migrazione, mettendo la propria e-mail:
--
--     INSERT INTO public.coach_utenti (user_id)
--     SELECT id FROM auth.users WHERE email = 'la-tua-email'
--     ON CONFLICT DO NOTHING;
-- =====================================================================

-- ─── 1. Chi ha Alex ──────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.coach_utenti (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.coach_utenti IS
  'Gli utenti che possono scrivere ad Alex. Si riempie solo da qui, mai dall''app.';

ALTER TABLE public.coach_utenti ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.coach_utenti FROM anon, authenticated;
GRANT SELECT ON public.coach_utenti TO authenticated;

DROP POLICY IF EXISTS "coach_utenti_select_own" ON public.coach_utenti;
CREATE POLICY "coach_utenti_select_own"
  ON public.coach_utenti FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));


-- ─── 2. I messaggi ───────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.coach_messages (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at     timestamptz NOT NULL DEFAULT now(),
  autore         text NOT NULL CHECK (autore IN ('io', 'alex')),
  testo          text NOT NULL CHECK (char_length(testo) BETWEEN 1 AND 20000),

  -- Le domande: 'nuovo' appena scritta, 'inviato' quando Alex e' partito,
  -- 'errore' se non e' partito. inviato_il serve a riprovare se tace.
  stato          text NOT NULL DEFAULT 'nuovo' CHECK (stato IN ('nuovo', 'inviato', 'errore')),
  inviato_il     timestamptz,

  -- Le risposte: a quale domanda, e le modifiche alle schede proposte.
  -- risposta_a vuota = messaggio di sua iniziativa (la domenica).
  risposta_a     uuid REFERENCES public.coach_messages(id) ON DELETE CASCADE,
  proposta       jsonb CHECK (proposta IS NULL OR jsonb_typeof(proposta) = 'array'),
  proposta_stato text CHECK (proposta_stato IN ('da_decidere', 'accettata', 'rifiutata')),
  CHECK ((proposta IS NULL) = (proposta_stato IS NULL))
);

-- Una risposta sola per domanda: se Alex parte due volte (un nuovo
-- tentativo mentre il primo era solo lento) la seconda non entra.
CREATE UNIQUE INDEX IF NOT EXISTS coach_messages_una_risposta
  ON public.coach_messages (risposta_a) WHERE risposta_a IS NOT NULL;
CREATE INDEX IF NOT EXISTS coach_messages_utente
  ON public.coach_messages (user_id, created_at DESC);

ALTER TABLE public.coach_messages ENABLE ROW LEVEL SECURITY;

-- Dall'app si scrivono solo domande, e dopo si cambia solo lo stato: il
-- testo di Alex e la sua proposta non si possono riscrivere.
REVOKE ALL ON public.coach_messages FROM anon, authenticated;
GRANT SELECT, DELETE ON public.coach_messages TO authenticated;
GRANT INSERT (user_id, autore, testo) ON public.coach_messages TO authenticated;
GRANT UPDATE (stato, inviato_il, proposta_stato) ON public.coach_messages TO authenticated;

DROP POLICY IF EXISTS "coach_messages_select_own" ON public.coach_messages;
CREATE POLICY "coach_messages_select_own"
  ON public.coach_messages FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "coach_messages_insert_own" ON public.coach_messages;
CREATE POLICY "coach_messages_insert_own"
  ON public.coach_messages FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND autore = 'io'
              AND EXISTS (SELECT 1 FROM public.coach_utenti c WHERE c.user_id = (SELECT auth.uid())));

DROP POLICY IF EXISTS "coach_messages_update_own" ON public.coach_messages;
CREATE POLICY "coach_messages_update_own"
  ON public.coach_messages FOR UPDATE
  TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "coach_messages_delete_own" ON public.coach_messages;
CREATE POLICY "coach_messages_delete_own"
  ON public.coach_messages FOR DELETE
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- L'API tiene in memoria l'elenco delle tabelle: senza questo avviso
-- potrebbe non vedere subito quelle nuove.
NOTIFY pgrst, 'reload schema';


-- ─── VERIFICA ────────────────────────────────────────────────────────
-- Attesi: rls = true per tutte e due, regole = 4 e 1.

SELECT c.relname AS tabella, c.relrowsecurity AS rls,
       (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS regole
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN ('coach_messages', 'coach_utenti')
ORDER BY 1;
