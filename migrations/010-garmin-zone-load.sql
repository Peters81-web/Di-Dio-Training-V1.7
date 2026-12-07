-- =====================================================================
-- MIGRAZIONE 010 — Tempo in zona e carico, come li calcola Garmin
--
-- Da eseguire nel Supabase SQL Editor PRIMA di mergiare la PR che
-- introduce il pulsante "Da Garmin" nelle schede.
--
-- SICUREZZA:
--   * ADDITIVA: due colonne nuove, nessuna toccata.
--   * IDEMPOTENTE: ADD COLUMN IF NOT EXISTS.
--   * Se NON viene eseguita, il completamento da Garmin funziona lo
--     stesso: scrive durata, distanza, calorie, frequenze e temperatura,
--     e il riquadro del tempo in zona semplicemente non compare. Il
--     ripiego graduale toglie solo le colonne che il database dichiara
--     di non conoscere.
--
-- PERCHE' SERVE
--   Completando una scheda dal FILE .tcx l'app riceve il tracciato
--   cardiaco secondo per secondo, e da quello calcola per conto proprio
--   il tempo in ogni zona (Karvonen, o i confini copiati da Garmin) e il
--   carico col metodo TRIMP.
--
--   La Personal API non da' il tracciato: quello sta nel FIT, dentro uno
--   ZIP. Da' pero' qualcosa di meglio, gia' pronto:
--     hrTimeInZone_1..5      secondi per zona, calcolati da Garmin
--     activityTrainingLoad   il carico, quello vero
--
--   Senza queste due colonne, una scheda completata da Garmin perderebbe
--   il riquadro "Tempo in zona" che oggi vedi completandola da file: il
--   pulsante nuovo sarebbe piu' comodo e piu' povero, e nessuno lo
--   userebbe.
--
--   NOTA, perche' e' una correzione: fino a oggi l'app dichiarava a
--   schermo che "Garmin non espone il proprio carico, quindi i due
--   numeri non sono confrontabili". Era vero per il file; non lo e' per
--   l'API, che lo espone eccome. Il testo viene corretto insieme a
--   questa migrazione.
-- =====================================================================


-- ─── 1. I secondi per zona, come li ha contati Garmin ────────────────
--
-- jsonb e non cinque colonne: e' un vettore di sei posizioni
-- [null, Z1, Z2, Z3, Z4, Z5], la stessa forma che hr-model.js usa gia'
-- internamente per le zone calcolate da noi. Cosi' il disegno delle
-- barre e' lo stesso codice, qualunque sia la provenienza del dato.
-- La prima posizione e' null di proposito: le zone si contano da 1, e
-- un vettore che parte da 0 costringerebbe a ricordarsi uno scarto a
-- ogni accesso.

ALTER TABLE public.workout_plans
  ADD COLUMN IF NOT EXISTS garmin_zone_seconds jsonb;

COMMENT ON COLUMN public.workout_plans.garmin_zone_seconds IS
  'Secondi per zona cardio calcolati da Garmin: [null, Z1, Z2, Z3, Z4, Z5]. Presente solo nelle schede completate dalla Personal API; con il file .tcx il tempo in zona si ricava dal tracciato.';


-- ─── 2. Il carico di allenamento di Garmin ───────────────────────────
--
-- DIVERSO dal TRIMP che calcoliamo noi, e va tenuto distinto invece che
-- mescolato: sono due scale diverse, e sommarle o confrontarle darebbe
-- un numero che non significa niente. Quale dei due si mostra dipende da
-- come la scheda e' stata completata, e l'app lo dichiara.

ALTER TABLE public.workout_plans
  ADD COLUMN IF NOT EXISTS garmin_training_load numeric(7,2);

COMMENT ON COLUMN public.workout_plans.garmin_training_load IS
  'activityTrainingLoad della Personal API: il carico calcolato da Garmin. Non confrontabile con la nostra stima TRIMP, che usa un altra scala.';

-- Fuori scala e' un errore di lettura, non un caso limite: i valori
-- osservati stanno fra pochi punti (una seduta breve di pesi: 11) e
-- qualche centinaio per una gara lunga.
ALTER TABLE public.workout_plans
  DROP CONSTRAINT IF EXISTS workout_plans_garmin_load_range;
ALTER TABLE public.workout_plans
  ADD CONSTRAINT workout_plans_garmin_load_range
  CHECK (garmin_training_load IS NULL OR
         (garmin_training_load >= 0 AND garmin_training_load <= 2000));


-- ─── VERIFICA ────────────────────────────────────────────────────────
-- Attesi: zone_seconds = jsonb, training_load = numeric, vincolo = 1.

SELECT
  (SELECT data_type FROM information_schema.columns
    WHERE table_schema='public' AND table_name='workout_plans'
      AND column_name='garmin_zone_seconds')                     AS zone_seconds,
  (SELECT data_type FROM information_schema.columns
    WHERE table_schema='public' AND table_name='workout_plans'
      AND column_name='garmin_training_load')                    AS training_load,
  (SELECT count(*) FROM pg_constraint
    WHERE conrelid='public.workout_plans'::regclass
      AND conname='workout_plans_garmin_load_range')             AS vincolo;
