/* Petits sons de clic (synthétisés, aucun fichier audio). Désactivables dans Paramètres → « Sons des boutons ». */
(function () {
    'use strict';
    let ctx = null, last = 0;
    const enabled = () => { try { return !(typeof appState !== 'undefined' && appState && appState.prefs && appState.prefs.sound === false); } catch (e) { return true; } };
    function audio() {
        if (ctx) return ctx;
        const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
        try { ctx = new AC(); } catch (e) { ctx = null; } return ctx;
    }
    // [fréquence Hz, début s, durée s, volume, forme]
    const KINDS = {
        tap: [[620, 0, .05, .05, 'sine']],
        nav: [[760, 0, .06, .05, 'sine']],
        ok: [[660, 0, .07, .06, 'sine'], [990, .07, .1, .06, 'sine']],
        warn: [[420, 0, .09, .06, 'triangle']],
        danger: [[260, 0, .09, .06, 'triangle']],
        tick: [[1000, 0, .03, .035, 'sine']]
    };
    function play(kind) {
        if (!enabled()) return false;
        const c = audio(); if (!c) return false;
        const notes = KINDS[kind] || KINDS.tap, t0 = c.currentTime + .005;
        try { if (c.state === 'suspended') c.resume(); } catch (e) { }
        notes.forEach(([f, at, dur, vol, type]) => {
            const o = c.createOscillator(), g = c.createGain();
            o.type = type; o.frequency.value = f;
            g.gain.setValueAtTime(0.0001, t0 + at); g.gain.exponentialRampToValueAtTime(vol, t0 + at + .008); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
            o.connect(g); g.connect(c.destination); o.start(t0 + at); o.stop(t0 + at + dur + .02);
        });
        return true;
    }
    function kindOf(el) {
        const oc = (el.getAttribute('onclick') || '') + ' ' + (el.className && el.className.baseVal === undefined ? el.className : '');
        if (el.matches('input[type=checkbox],input[type=radio],select')) return 'tick';
        if (/delete|supprim|remove|erase|purge|clearSignature/i.test(oc) || /text-red-/.test(oc)) return 'danger';
        if (/btn-crystal/.test(oc)) return 'ok';
        if (/nav-item|mob-nav|more-item|ag-tab|ag-nav|dxg|switchTab/.test(oc)) return 'nav';
        return 'tap';
    }
    document.addEventListener('click', function (e) {
        const el = e.target.closest && e.target.closest('button, a[onclick], a.nav-item, summary, [role=button], input[type=checkbox], input[type=radio], select, .glass-card[onclick], .ag-ev, .ag-card, .ag-cell');
        if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true' || el.closest('[data-nosound]')) return;
        const now = Date.now(); if (now - last < 70) return; last = now;
        play(el.classList && (el.classList.contains('ag-ev') || el.classList.contains('ag-card') || el.classList.contains('ag-cell')) ? 'nav' : kindOf(el));
    }, true);
    window.Sound = { play, enabled, kinds: Object.keys(KINDS) };
})();
