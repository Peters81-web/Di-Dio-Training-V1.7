-- =====================================================================
-- MIGRAZIONE 009 — Sincronizzazione con la Garmin Connect Personal API
--
-- Da eseguire nel Supabase SQL Editor PRIMA di mergiare la PR che
-- introduce la sincronizzazione.
--
-- SICUREZZA:
--   * ADDITIVA: allarga un vincolo e aggiunge una colonna. Non cancella
--     niente, non cambia nessun dato esistente.
--   * IDEMPOTENTE: DROP/ADD sul vincolo, IF NOT EXISTS sulla colonna e
--     sull'indice. Eseguirla due volte non fa danni.
--   * Se NON viene eseguita l'app continua a funzionare: la
--     sincronizzazione fallisce con un messaggio esplicito e tutto il
--     resto — import manuale compreso — non cambia di una virgola.
--
-- PERCHE' SERVE:
--   Da fine ottobre 2026 Garmin offre la Personal API: chiave personale,
--   gratuita, in sola lettura, "pull only" (e' l'app a chiedere, quindi
--   nessun endpoint pubblico esposto a Internet).
--
--   Oggi sonno, HRV e FC a riposo si digitano a mano nella finestra di
--   import. Funziona per quello che si vede mentre si carica un file:
--   61 giorni registrati su 103, ma il SONNO e' presente in 4 giorni su
--   61, perche' e' l'unico campo che non compare in quella finestra.
--   L'API li porta tutti, per intervalli di date.
-- =====================================================================


-- ─── 1. daily_metrics.source accetta anche 'garmin' ──────────────────
--
-- La colonna nasce nella 007 con questa motivazione, testuale:
--   "Provenienza: chi ha scritto la riga. Serve a non sovrascrivere un
--    dato letto dall'orologio con una correzione a mano senza saperlo,
--    e viceversa."
-- Era gia' previsto che un giorno i dati arrivassero da un dispositivo.
-- Allora si pensava a Health Connect; arriva prima Garmin.

ALTER TABLE public.daily_metrics
  DROP CONSTRAINT IF EXISTS daily_metrics_source_values;
ALTER TABLE public.daily_metrics
  ADD CONSTRAINT daily_metrics_source_values
  CHECK (source IN ('manual', 'health_connect', 'garmin'));

COMMENT ON COLUMN public.daily_metrics.source IS
  'Provenienza: manual (inserita a mano), health_connect (app Android), garmin (Personal API).';


-- ─── 2. workout_plans.garmin_activity_id ─────────────────────────────
--
-- PERCHE' UNA COLONNA NUOVA E NON UN CONFRONTO SULLE DATE
--   Ci sono gia' 107 attivita' completate, molte importate dal file
--   della stessa attivita' che l'API ora restituisce. Senza una chiave
--   stabile, ogni sincronizzazione rischia di ricrearle: il confronto su
--   data e ora regge finche' i due orologi concordano al secondo, e
--   basta una correzione manuale della data — che l'app permette, ed e'
--   una funzione voluta — perche' smetta di reggere.
--
-- BIGINT E NON INTEGER
--   L'id osservato sul servizio vero e' 25313336268, ben oltre i due
--   miliardi di integer. Con integer la sincronizzazione fallirebbe al
--   primo inserimento, con un errore che non parlerebbe di questo.

ALTER TABLE public.workout_plans
  ADD COLUMN IF NOT EXISTS garmin_activity_id bigint;

COMMENT ON COLUMN public.workout_plans.garmin_activity_id IS
  'activityId della Garmin Connect Personal API. NULL per le schede create a mano, generate dall AI o importate da file prima della sincronizzazione.';


-- ─── 3. Niente doppioni, garantito dal database ──────────────────────
--
-- L'unicita' si impone QUI e non nel codice: un controllo applicativo
-- protegge finche' qualcuno si ricorda di scriverlo, un indice unico
-- protegge sempre. Se una sincronizzazione ripartisse per sbaglio dal
-- principio, il secondo inserimento verrebbe rifiutato dal database
-- invece di raddoppiare lo storico.
--
-- PARZIALE (WHERE ... IS NOT NULL) perche' le righe senza id Garmin sono
-- la maggioranza — tutte quelle di oggi — e in Postgres due NULL non si
-- considerano uguali: un indice pieno le lascerebbe passare comunque, ma
-- occuperebbe spazio per nulla e direbbe una cosa che non intende.

CREATE UNIQUE INDEX IF NOT EXISTS workout_plans_garmin_activity_unique
  ON public.workout_plans (user_id, garmin_activity_id)
  WHERE garmin_activity_id IS NOT NULL;

-- Per la riconciliazione dello storico: si cercano le attivita' gia'
-- presenti per data e ora, una sola volta, per collegarle al loro id
-- Garmin invece di ricrearle.
CREATE INDEX IF NOT EXISTS completed_workouts_user_completed_idx
  ON public.completed_workouts (user_id, completed_at);


-- ─── VERIFICA ────────────────────────────────────────────────────────
-- Attesi: ammette_garmin = true, colonna_presente = bigint,
--         indice_unico = 1.

SELECT
  (SELECT pg_get_constraintdef(oid) LIKE '%garmin%'
     FROM pg_constraint
    WHERE conrelid = 'public.daily_metrics'::regclass
      AND conname  = 'daily_metrics_source_values')              AS ammette_garmin,
  (SELECT data_type
     FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'workout_plans'
      AND column_name  = 'garmin_activity_id')                   AS colonna_presente,
  (SELECT count(*)
     FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname  = 'workout_plans_garmin_activity_unique')   AS indice_unico;
