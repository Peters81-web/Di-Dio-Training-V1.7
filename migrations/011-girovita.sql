-- =====================================================================
-- MIGRAZIONE 011 — Il girovita fra le misure corporee
--
-- Da eseguire nel Supabase SQL Editor. Prima o dopo il merge e' uguale.
--
-- SICUREZZA:
--   * ADDITIVA: una colonna nuova, nessuna riga toccata.
--   * IDEMPOTENTE: si puo' rieseguire senza danni.
--   * Se NON viene eseguita, il Profilo funziona come prima: al posto del
--     girovita c'e' una riga che lo dice, e il campo non compare.
--
-- PERCHE' QUI E NON IN daily_metrics
--   E' una misura del corpo come il peso: si prende ogni tanto, a mano, e
--   va nella stessa riga del giorno. daily_metrics e' cio' che l'orologio
--   scrive ogni notte.
-- =====================================================================

ALTER TABLE public.body_measurements
  ADD COLUMN IF NOT EXISTS waist numeric(4,1);

COMMENT ON COLUMN public.body_measurements.waist IS
  'Girovita in centimetri, all''altezza dell''ombelico.';

-- Fuori da questi limiti e' un errore di battitura (i pollici al
-- posto dei centimetri), non una misura.
ALTER TABLE public.body_measurements
  DROP CONSTRAINT IF EXISTS body_measurements_waist_range;
ALTER TABLE public.body_measurements
  ADD CONSTRAINT body_measurements_waist_range
  CHECK (waist IS NULL OR (waist >= 40 AND waist <= 200));

-- L'API tiene in memoria l'elenco delle colonne: senza questo avviso
-- potrebbe non vedere subito quella nuova.
NOTIFY pgrst, 'reload schema';


-- ─── VERIFICA ────────────────────────────────────────────────────────
-- Attesi: colonna = numeric, vincolo = 1.

SELECT
  (SELECT data_type FROM information_schema.columns
    WHERE table_schema='public' AND table_name='body_measurements'
      AND column_name='waist')                                   AS colonna,
  (SELECT count(*) FROM pg_constraint
    WHERE conrelid='public.body_measurements'::regclass
      AND conname='body_measurements_waist_range')               AS vincolo;
