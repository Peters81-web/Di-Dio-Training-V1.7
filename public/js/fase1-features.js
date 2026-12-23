/**
 * fase1-features.js
 * Striscia di giorni e timer dell'allenamento
 */

(function() {
'use strict';

// ─── STREAK ───────────────────────────────────────────────────────────────────

async function initStreak() {
    const supabase = window.supabaseClient;
    if (!supabase) return;

    try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;

        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        const { data: completed } = await supabase
            .from('completed_workouts')
            .select('completed_at, calories_burned')
            .eq('user_id', session.user.id)
            .gte('completed_at', thirtyDaysAgo.toISOString())
            .order('completed_at', { ascending: false });

        const streak = calcStreak(completed || []);
        renderStreak(streak);
    } catch (err) {
        console.warn('Streak init error:', err);
    }
}

function calcStreak(completedWorkouts) {
    if (!completedWorkouts.length) return 0;

    const days = new Set(
        completedWorkouts.map(w => w.completed_at.slice(0, 10))
    );

    let streak = 0;
    const today = new Date();

    for (let i = 0; i < 30; i++) {
        const d = new Date(today);
        d.setDate(d.getDate() - i);
        const key = d.toISOString().slice(0, 10);

        if (days.has(key)) {
            streak++;
        } else if (i > 0) {
            // Gap found — stop (allow today to be empty: check tomorrow only if today has one)
            break;
        }
    }

    return streak;
}

// Una riga sotto la settimana. Con un giorno solo non è una striscia, e
// dire "0 giorni di fila" a chi riposa è un rimprovero: compare da due.
function renderStreak(streak) {
    const riga  = document.getElementById('todayStreak');
    const count = document.getElementById('streakCount');
    if (!riga || !count) return;
    count.textContent = streak;
    riga.hidden = streak < 2;
}

// ─── WORKOUT TIMER ────────────────────────────────────────────────────────────

const PHASES = {
    warmup:   { label: 'Riscaldamento', target: 10 },
    main:     { label: 'Principale',    target: 40 },
    cooldown: { label: 'Defaticamento', target: 10 },
};

let timerState = {
    phase:     'warmup',
    running:   false,
    elapsed:   0,          // seconds in current phase
    totalSecs: 0,          // total elapsed seconds across all phases
    interval:  null,
};

function initTimer() {
    const fab      = document.getElementById('timerFab');
    const panel    = document.getElementById('timerPanel');
    const closeBtn = document.getElementById('timerClose');
    const startBtn = document.getElementById('timerStartStop');
    const resetBtn = document.getElementById('timerReset');

    if (!fab) return;

    fab.addEventListener('click', () => {
        const visible = panel.style.display !== 'none';
        panel.style.display = visible ? 'none' : 'block';
        if (!visible) panel.style.animation = 'timerSlideUp .25s ease-out';
    });

    closeBtn?.addEventListener('click', () => {
        panel.style.display = 'none';
    });

    document.querySelectorAll('.timer-phase[data-phase]').forEach(btn => {
        btn.addEventListener('click', () => {
            pauseTimer();
            switchPhase(btn.dataset.phase);
        });
    });

    startBtn?.addEventListener('click', () => {
        if (timerState.running) pauseTimer(); else startTimer();
    });

    resetBtn?.addEventListener('click', resetTimer);
}

function startTimer() {
    timerState.running = true;
    document.getElementById('timerStartStop').innerHTML =
        '<i class="fas fa-pause"></i> Pausa';

    timerState.interval = setInterval(() => {
        timerState.elapsed++;
        timerState.totalSecs++;
        updateTimerUI();
    }, 1000);
}

function pauseTimer() {
    timerState.running = false;
    clearInterval(timerState.interval);
    timerState.interval = null;

    const btn = document.getElementById('timerStartStop');
    if (btn) btn.innerHTML = '<i class="fas fa-play"></i> Start';
}

function resetTimer() {
    pauseTimer();
    timerState.elapsed = 0;
    timerState.totalSecs = 0;
    updateTimerUI();
}

function switchPhase(phase) {
    timerState.phase   = phase;
    timerState.elapsed = 0;

    document.querySelectorAll('.timer-phase[data-phase]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.phase === phase);
    });

    const label = document.getElementById('timerPhaseLabel');
    if (label) label.textContent = PHASES[phase]?.label || phase;

    updateTimerUI();
}

function updateTimerUI() {
    const display  = document.getElementById('timerDisplay');
    const fill     = document.getElementById('timerProgressFill');
    const elapsed  = document.getElementById('timerElapsed');

    if (display) {
        const m = Math.floor(timerState.elapsed / 60);
        const s = timerState.elapsed % 60;
        display.textContent = `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
    }

    if (fill) {
        const target = (PHASES[timerState.phase]?.target || 10) * 60;
        const pct    = Math.min(100, (timerState.elapsed / target) * 100);
        fill.style.width = pct + '%';
    }

    if (elapsed) {
        const totalMin = Math.floor(timerState.totalSecs / 60);
        elapsed.textContent = totalMin < 1
            ? `${timerState.totalSecs}s`
            : `${totalMin}m`;
    }
}

// ─── BOOT ─────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
    initTimer();

    // Streak & calendar need supabase — defer until after supabase-config loads
    if (window.supabaseClient) {
        initStreak();
    } else {
        // supabase-config.js may load async; retry briefly
        const t = setInterval(() => {
            if (window.supabaseClient) {
                clearInterval(t);
                initStreak();
            }
        }, 200);
        setTimeout(() => clearInterval(t), 5000);
    }
});

})();
