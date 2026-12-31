/* Assistant vocal global de DevisExpress IA.
 * Comprend des phrases courantes en français (dictées ou tapées), agit sur le planning, l'annuaire, les rappels et les devis,
 * et signale TOUT ce qui n'a pas pu être enregistré (adresse, téléphone, durée…).
 * Fonctionne sans réseau et sans service externe : ce n'est pas un modèle de langage, c'est un interpréteur de commandes
 * en français (règles). Les phrases qu'il ne comprend pas sont signalées, jamais devinées.
 */
(function () {
    'use strict';
    const A = window.Assistant = {};

    /* ---------------------------------------------------------------- Outils texte */
    const strip = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
    const low = s => strip(s).toLowerCase();
    const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const cap = s => { s = String(s || '').trim(); return s.charAt(0).toUpperCase() + s.slice(1); };
    const titleCase = s => String(s || '').trim().split(/\s+/).map(w => w.split('-').map(p => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join('-')).join(' ');
    const p2 = n => String(n).padStart(2, '0');
    const isoOf = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
    const dateOf = iso => new Date(iso + 'T12:00:00');
    const addDays = (iso, n) => { const d = dateOf(iso); d.setDate(d.getDate() + n); return isoOf(d); };
    const addMonthsISO = (iso, n) => { const d = dateOf(iso), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); d.setDate(Math.min(day, last)); return isoOf(d); };
    const fmtDate = iso => dateOf(iso).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    const MONTHS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
    const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
    const STREET = 'rue|avenue|av\\.?|boulevard|bd|chemin|impasse|all[ée]e|place|route|cours|quai|square|r[ée]sidence|lotissement|passage';

    /* Nombres écrits en toutes lettres ("dix heures", "douze rue…") convertis en chiffres, seulement dans les contextes sûrs */
    const NW = '(?:z[ée]ro|une?|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingts?|trente|quarante|cinquante|soixante)';
    const NUMVAL = { zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, vingts: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60 };
    function wordsToNum(seq) {
        const t = low(seq).split(/[\s-]+/).filter(w => w && w !== 'et'); if (!t.length) return null;
        let total = 0;
        for (let i = 0; i < t.length; i++) {
            if (t[i] === 'quatre' && /^vingts?$/.test(t[i + 1] || '')) { total += 80; i++; continue; }
            if (!(t[i] in NUMVAL)) return null; total += NUMVAL[t[i]];
        }
        return total;
    }
    const AFTER = '(?=\\s*(?:heures?|h\\b|minutes?|min\\b|jours?|euros?|€|mois|ans?\\b|semaines?|bis\\b|ter\\b|' + STREET + '|' + MONTHS.join('|') + '|f[ée]vrier|ao[uû]t|d[ée]cembre))';
    const NUMSEQ = new RegExp('\\b' + NW + '(?:[-\\s]+(?:et\\s+)?' + NW + ')*' + AFTER, 'gi');
    function numberize(text) {
        return String(text).replace(NUMSEQ, m => { const n = wordsToNum(m); return n === null ? m : String(n); });
    }

    /* ---------------------------------------------------------------- Dates, heures, durées */
    function parseDate(L, todayISO) {
        let m;
        if (/\bapres[- ]?demain\b/.test(L)) return { iso: addDays(todayISO, 2), word: 'après-demain' };
        if (/\bdemain\b/.test(L)) return { iso: addDays(todayISO, 1), word: 'demain' };
        if (/\b(aujourd'?hui|ce jour|ce soir|ce matin|cet apres-midi)\b/.test(L)) return { iso: todayISO, word: "aujourd'hui" };
        if ((m = L.match(/\bdu\s+(\d{1,2})(?:er)?\s+au\s+(\d{1,2})(?:er)?\s+(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)(?:\s+(\d{4}))?/))) {
            const mo = MONTHS.indexOf(m[3]), y = m[4] ? +m[4] : dateOf(todayISO).getFullYear();
            let a = y + '-' + p2(mo + 1) + '-' + p2(+m[1]), b = y + '-' + p2(mo + 1) + '-' + p2(+m[2]);
            if (!m[4] && a < todayISO) { a = addMonthsISO(a, 12); b = addMonthsISO(b, 12); }
            return { iso: a, end: b };
        }
        if ((m = L.match(/\bdans\s+(\d{1,3})\s+(jours?|semaines?|mois)\b/))) {
            const n = +m[1]; return { iso: /^mois/.test(m[2]) ? addMonthsISO(todayISO, n) : addDays(todayISO, /^sem/.test(m[2]) ? 7 * n : n), word: 'dans ' + n + ' ' + m[2] };
        }
        if ((m = L.match(/\b(\d{1,2})(?:er)?\s+(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)(?:\s+(\d{4}))?/))) {
            const mo = MONTHS.indexOf(m[2]), y = m[3] ? +m[3] : dateOf(todayISO).getFullYear();
            let iso = y + '-' + p2(mo + 1) + '-' + p2(+m[1]); if (!m[3] && iso < todayISO) iso = addMonthsISO(iso, 12);
            return { iso, word: m[0] };
        }
        if ((m = L.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
            let y = m[3] ? +m[3] : dateOf(todayISO).getFullYear(); if (y < 100) y += 2000;
            let iso = y + '-' + p2(+m[2]) + '-' + p2(+m[1]); if (!m[3] && iso < todayISO) iso = addMonthsISO(iso, 12);
            if (!isNaN(Date.parse(iso))) return { iso, word: m[0] };
        }
        if ((m = L.match(/\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(\s+prochain)?\b/))) {
            const target = WEEKDAYS.indexOf(m[1]), cur = dateOf(todayISO).getDay();
            let delta = (target - cur + 7) % 7; if (delta === 0 && m[2]) delta = 7;
            return { iso: addDays(todayISO, delta), word: m[0] };
        }
        if ((m = L.match(/\ble\s+(\d{1,2})(?:er)?\b(?!\s*(?:h\b|heures?|rue|avenue|av\b|boulevard|bd\b|chemin|impasse|allee|place|route|cours|quai|square|residence|lotissement|passage|euros?|€|%|\/))/))) {
            const d = dateOf(todayISO); let iso = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(+m[1]);
            if (iso < todayISO) iso = addMonthsISO(iso, 1);
            if (+m[1] >= 1 && +m[1] <= 31) return { iso, word: m[0] };
        }
        return null;
    }

    /* Heure de début et durée. `T` est le texte déjà converti en chiffres, avec accents. */
    function parseTimeAndDuration(T) {
        const out = { time: null, duration: null, durationMin: null, days: null, timeWord: '' };
        let t = T, m;
        if ((m = t.match(/\b(\d+(?:[.,]5)?)\s*jours?\b/i)) && /\b(pendant|dur[ée]e|pour|sur|prevoir|pr[ée]voir|compter|environ|d['’]une dur[ée]e)\b[^.;]{0,30}\d+(?:[.,]5)?\s*jours?/i.test(t)) {
            out.days = parseFloat(m[1].replace(',', '.')); out.duration = (m[1] + ' jour' + (parseFloat(m[1]) > 1 ? 's' : '')).replace('.', ','); out.durationMin = 600;
            t = t.replace(m[0], ' ');
        }
        if (/\bdemi[- ]journ[ée]e\b/i.test(t) && !out.duration) { out.duration = 'Demi-journée'; out.durationMin = 240; t = t.replace(/demi[- ]journ[ée]e/i, ' '); }
        if (/\bjourn[ée]e (?:enti[eè]re|compl[eè]te)\b/i.test(t) && !out.duration) { out.duration = '1 jour'; out.durationMin = 600; out.days = 1; t = t.replace(/journ[ée]e (?:enti[eè]re|compl[eè]te)/i, ' '); }
        // plage « de 8h à 12h »
        if ((m = t.match(/\bde\s+(\d{1,2})\s*(?:h|heures?|:)\s*(\d{2})?\s*(?:à|a|jusqu['’]à)\s*(\d{1,2})\s*(?:h|heures?|:)\s*(\d{2})?/i))) {
            const a = +m[1] * 60 + (m[2] ? +m[2] : 0), b = +m[3] * 60 + (m[4] ? +m[4] : 0);
            if (b > a) { out.time = p2(+m[1]) + ':' + p2(m[2] ? +m[2] : 0); out.durationMin = b - a; out.duration = fmtDur(b - a); out.timeWord = m[0]; t = t.replace(m[0], ' '); return finish(out, t); }
        }
        // candidats « N h », « N heures », « N h 30 »
        const re = /(\b[a-zà-ÿ'’]+\s+)?(\d{1,2})\s*(?:h(?![a-zà-ÿ])|heures?\b|:)(?:\s*(\d{2})(?!\d|\s*(?:rue|avenue|av\b|bd\b|boulevard|chemin|impasse|all[ée]e|place|route|cours|quai|square|r[ée]sidence|lotissement|passage|euros?|€|ans?\b|mois|jours?|%)))?(?:\s+(et demie?|et quart|moins le quart|moins (\d{1,2})))?/gi;
        const cands = []; let r;
        while ((r = re.exec(t))) cands.push({ idx: r.index, text: r[0], prev: low(r[1] || '').trim(), h: +r[2], mi: r[3] ? +r[3] : 0, extra: low(r[4] || ''), minus: r[5] ? +r[5] : 0 });
        const isDurWord = c => /^(pendant|duree|prevoir|compter|environ|de)$/.test(c.prev) && /^(pendant|duree|prevoir|compter|environ)$/.test(c.prev);
        let durC = cands.find(isDurWord);
        if (!durC && cands.length > 1) durC = cands.find(c => /^(pour|sur)$/.test(c.prev));
        const timeC = cands.find(c => c !== durC && c.h <= 24 && c.mi < 60);
        if (durC) { const mins = durC.h * 60 + durC.mi + (/demie?/.test(durC.extra) ? 30 : 0); out.durationMin = mins; out.duration = fmtDur(mins); }
        if (timeC) {
            let h = timeC.h, mi = timeC.mi;
            if (/demie?/.test(timeC.extra)) mi = 30; else if (/et quart/.test(timeC.extra)) mi = 15; else if (/moins le quart/.test(timeC.extra)) { h -= 1; mi = 45; } else if (timeC.minus) { h -= 1; mi = 60 - timeC.minus; }
            if (h < 12 && /\b(apr[eè]s-?midi|soir)\b/i.test(t) && !/\bmatin\b/i.test(t)) h += 12;
            out.time = p2(h % 24) + ':' + p2(mi); out.timeWord = timeC.text;
        }
        if (!out.time) {
            if (/\bmidi et demi\b/i.test(t)) out.time = '12:30'; else if (/\bmidi\b/i.test(t)) out.time = '12:00';
            else if (/\bminuit\b/i.test(t)) out.time = '00:00';
        }
        if (!out.duration) {
            const d = t.match(/\b(?:pendant|dur[ée]e(?: de| d['’])?|prevoir|pr[ée]voir|compter|pour)\s+(\d+(?:[.,]\d+)?)\s*(minutes?|min)\b/i);
            if (d) { out.durationMin = Math.round(parseFloat(d[1].replace(',', '.'))); out.duration = fmtDur(out.durationMin); }
        }
        return finish(out, t);
    }
    function finish(out, t) { out.rest = t; return out; }
    function fmtDur(min) { const h = Math.floor(min / 60), m = min % 60; return h && m ? h + 'h' + p2(m) : h ? h + 'h' : m + ' min'; }

    /* ---------------------------------------------------------------- Coordonnées */
    function normalizeMail(t) {
        return String(t).replace(/([\w.+-]+)\s+arobase\s+([\w-]+)\s+point\s+([a-z]{2,})/gi, '$1@$2.$3').replace(/([\w.+-]+)\s+arobase\s+([\w.-]+)/gi, '$1@$2');
    }
    function findPhone(t) {
        const m = t.match(/(?:\+33\s?|\b0)[1-9](?:[\s.-]?\d{2}){4}\b/); if (!m) return '';
        let d = m[0].replace(/[^\d+]/g, ''); if (d.startsWith('+33')) d = '0' + d.slice(3);
        return d.replace(/(\d{2})(?=\d)/g, '$1 ').trim();
    }
    function findMail(t) { const m = normalizeMail(t).match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/); return m ? m[0].toLowerCase() : ''; }
    function cleanAddr(a) {
        a = String(a || '').replace(/\s+(?:pour|pendant|avec|demain|apr[eè]s-demain|aujourd['’]hui|et (?:le |son |sa )?(?:t[ée]l[ée]phone|num[ée]ro|mail|e-?mail)|t[ée]l[ée]phone|son num[ée]ro|son mail)\b.*$/i, '').replace(/[.,;:\s]+$/, '').replace(/^[:,\s]+/, '').trim();
        return a;
    }
    function findAddress(T) {
        let m = T.match(/(?:(?:^|\s)[àa] l['’]adresse|\bl['’]adresse(?:\s+(?:est|c['’]est))?|\badresse(?:\s+(?:est|:))?|\bc['’]est au|\bau\s+num[ée]ro)\s*:?\s*(.+)$/i);
        if (m) { const a = cleanAddr(m[1]); if (a.length >= 4) return a; }
        m = T.match(new RegExp('(\\b\\d{1,4}\\s*(?:bis|ter)?\\s*,?\\s*(?:' + STREET + ')\\b[^,;.]*(?:,?\\s*\\d{5}\\s+[^,;.]+)?)', 'i'));
        if (m) return cleanAddr(m[1]);
        return '';
    }
    function splitAddress(a) {
        const m = String(a).match(/^(.*?)[,\s]+(\d{5})\s+(.+)$/);
        return m ? { adresse: m[1].replace(/[,\s]+$/, ''), cp: m[2], ville: m[3].trim() } : { adresse: String(a).trim(), cp: '', ville: '' };
    }

    /* ---------------------------------------------------------------- Clients */
    const NAME_STOP = new Set(['a', 'au', 'aux', 'l', 'le', 'la', 'les', 'du', 'de', 'des', 'dans', 'pour', 'avec', 'et', 'ce', 'cet', 'cette', 'vers', 'sur', 'qui', 'demain', 'apres', 'aujourd', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche', 'rue', 'avenue', 'adresse', 'numero', 'tel', 'telephone', 'mail', 'email', 'pose', 'remplacement', 'installation', 'depannage', 'entretien', 'travaux', 'reparation', 'un', 'une', 'ce', 'son', 'sa', 'ses', 'est', 'termine', 'fini', 'finis', 'tous', 'chaque', 'chaudiere']);
    function matchClients(L, clients) {
        let best = 0, list = [];
        clients.forEach(c => {
            const toks = low(c.nom).split(/[\s-]+/).filter(w => w.length >= 3 && !NAME_STOP.has(w));
            const n = toks.filter(w => new RegExp('(?:^|[^a-z])' + esc(w) + '(?:$|[^a-z])').test(L)).length;
            if (n > best) { best = n; list = [c]; } else if (n === best && n > 0) list.push(c);
        });
        return best ? list : [];
    }
    function extractNewName(T) {
        const m = T.match(/\b(?:chez|pour|client(?:e)?|avec|nomm[ée]e?)\s+(?:(?:monsieur|madame|mademoiselle|m\.|mme|mr|mlle)\s+)?([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’-]*(?:\s+[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’-]*){0,2})/i);
        if (!m) return '';
        const words = []; for (const w of m[1].split(/\s+/)) { if (NAME_STOP.has(low(w).replace(/['’].*$/, ''))) break; words.push(w); if (words.length === 2) break; }
        return words.length ? titleCase(words.join(' ')) : '';
    }

    /* ---------------------------------------------------------------- Interprétation */
    const RX = {
        createVerb: /\b(met(?:s|tez)?|mettre|ajoute[rz]?|planifie[rz]?|programme[rz]?|cree[rz]?|prevois|prevoir|reserve[rz]?|fixe[rz]?|note[rz]?|enregistre[rz]?|inscris|inscrire|cale[rz]?|organise[rz]?)\b/,
        kind: /\b(chantier|intervention|depannage|visite|rendez-vous|rdv|travaux|diagnostic|reunion|etat des lieux)\b/,
        planned: /\b(visite|rdv|rendez-vous|diagnostic|reunion|etat des lieux)\b/,
        recur: /\b(tous les (?:ans|\d+ (?:mois|ans))|chaque annee|chaque (?:\d+ )?(?:mois|ans?)|annuel(?:le)?|annuellement|par an|semestriel(?:le)?|trimestriel(?:le)?|tous les (?:deux|trois|six) (?:mois|ans))\b/
    };
    A.parse = function (text, env) {
        env = env || {};
        const today = env.today || isoOf(new Date());
        const clients = env.clients || [];
        const raw = String(text || '').replace(/\s+/g, ' ').trim();
        const T = numberize(normalizeMail(raw));
        const L = low(T).replace(/[’]/g, "'");
        const r = { raw, T, L, fields: {} };
        const f = r.fields;

        // champs génériques
        const dt = parseTimeAndDuration(T);
        const LL = low(dt.rest).replace(/[’]/g, "'");
        const date = parseDate(L, today);
        if (date) { f.dateISO = date.iso; if (date.end) f.endDateISO = date.end; r.dateWord = date.word; }
        if (dt.time) f.time = dt.time;
        if (dt.duration) { f.duration = dt.duration; f.durationMin = dt.durationMin; }
        if (dt.days) { f.days = dt.days; if (f.dateISO) f.endDateISO = addDays(f.dateISO, Math.ceil(dt.days) - 1); }
        const tel = findPhone(T); if (tel) f.tel = tel;
        const mail = findMail(T); if (mail) f.email = mail;
        const addr = findAddress(T); if (addr) f.address = addr;
        const found = matchClients(L, clients);
        if (found.length === 1) f.client = found[0];
        else if (found.length > 1) r.ambiguous = found;
        else { const nm = extractNewName(T); if (nm) f.newClient = nm; }

        // intention
        const has = rx => rx.test(L);
        const create = has(RX.createVerb), kind = L.match(RX.kind);
        if (has(/^(?:oui|ok|d'accord|confirme|valide|vas-?y|c'est bon|exact)\b/)) r.intent = 'yes';
        else if (has(/^(?:non|laisse tomber|stop|pas du tout)\b/) || has(/^annule\s*$/)) r.intent = 'no';
        else if (has(/^(?:annule|defais|revenir en arriere)\s*(?:ca|cela|la derniere action|l'action|tout ca|ca s'il te plait)?\s*$/) || has(/^(?:annule|defais)\s+(?:ca|cela|la derniere action)\b/)) r.intent = 'undo';
        else if (has(/^(?:aide|help|que sais-?tu faire|qu'est-ce que tu sais faire|que peux-?tu faire|exemples?)\b/)) r.intent = 'help';
        else if (env.hasLast && has(/^(?:et |aussi |en fait |ah |ok )?(?:le |la |l')?(?:l'adresse|adresse|son adresse|son (?:numero|telephone|tel|mail|email|e-mail)|le (?:numero|telephone|tel|mail|email)|telephone|numero|mail|email|note|ajoute (?:une )?note|duree|la duree|l'heure|decale|deplace|reporte|change|modifie|c'est au|c'est a l'adresse|il habite|elle habite|dernier entretien|dernierement)\b/)) r.intent = 'complete';
        else if (has(/\b(?:qu'est-ce que j'ai|qu'ai-je|quels? (?:sont )?(?:mes |les )?(?:chantiers?|rendez-vous|rdv|interventions?)|mon planning|mon agenda|j'ai quoi|quoi de prevu|qu'est ce que j'ai)\b/) || (has(/\b(?:planning|agenda)\b/) && has(/\b(?:demain|aujourd|semaine|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/) && !create)) r.intent = 'query_agenda';
        else if (has(/\b(?:a relancer|dois relancer|mes relances|mes rappels|quels rappels|quelles relances)\b/)) r.intent = 'query_reminders';
        else if (has(/\b(?:supprime|supprimer|efface|effacer|annule|annuler|retire|retirer)\b.*\b(?:chantier|rendez-vous|rdv|visite|intervention)\b/)) r.intent = 'delete_chantier';
        else if (has(/\b(?:termine[e]?s?|terminer|fini|finis|finie|finir|cloture[rz]?|achev[ée])\b/) && (kind || has(/\bchez\b/)) && !create) r.intent = 'done_chantier';
        else if (has(/\b(?:fiche|dossier)\b/) && has(/\b(?:ouvre|ouvrir|montre|affiche|afficher|voir|va sur|donne)\b/)) r.intent = 'open_client';
        else if (has(/\b(?:appelle|appeler|telephone a|passe un appel|joins?|contacter)\b/)) r.intent = 'call';
        else if (has(/\b(?:sms|texto|message)\b/) && has(/\b(?:envoie|envoyer|ecris|ecrire|fais|manda)\b/)) r.intent = 'sms';
        else if (has(/\b(?:mail|e-mail|email|courriel)\b/) && has(/\b(?:envoie|envoyer|ecris|ecrire)\b/)) r.intent = 'mail';
        else if (has(/\b(?:itineraire|navigue|emmene-moi|guide-moi|direction|route vers|comment aller)\b/)) r.intent = 'route';
        else if (has(/\b(?:nouveau client|nouvelle cliente|nouveau contact)\b/) || has(/\b(?:ajoute[rz]?|cree[rz]?|enregistre[rz]?)\s+(?:un |une |le |la )?(?:nouveau |nouvelle )?client(?:e)?\b/)) r.intent = 'new_client';
        else if (has(/\b(?:rappel|entretien)\b/) && has(RX.recur)) r.intent = 'new_entretien';
        else if (has(/\b(?:fais|fait|faire|cree|creer|prepare|preparer|etablis|redige|genere|nouveau|nouvelle)\b.*\bdevis\b/) && !kind) r.intent = 'new_quote';
        else if (has(/^(?:ouvre|ouvrir|va|aller|affiche|afficher|montre|montrer|emmene)\b.*\b(?:agenda|planning|clients?|annuaire|devis|reglages|parametres|notifications?|accueil|tableau de bord|journal|factures?)\b/) || has(/^(?:agenda|planning|annuaire|reglages|parametres|accueil|notifications?)\s*$/)) r.intent = 'navigate';
        else if (kind || (create && (f.dateISO || f.time))) r.intent = 'new_chantier';
        else r.intent = 'unknown';

        // détails propres à chaque intention
        const lead = T.match(/\b(chantier|intervention|d[ée]pannage|visite|rendez-vous|rdv|travaux|diagnostic|r[ée]union|[ée]tat des lieux)\b/i);
        if (lead) {
            r.kindWord = lead[1].toLowerCase();
            const d = T.match(new RegExp('\\b' + esc(lead[1]) + '\\s+(?:de |d[\'’]|du |des |pour )(?!\\d)([^,;]+?)(?=\\s+(?:chez|[àa]\\s|au\\s|pour\\s|demain|apr[eè]s|aujourd|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|avec|dans|le\\s+\\d|\\d)|[,;.]|$)', 'i'));
            if (d && !/^(?:demain|aujourd)/i.test(d[1])) r.desc = d[1].trim();
        }
        r.planned = has(RX.planned);
        if (r.intent === 'new_entretien') Object.assign(r, parseEntretien(T, L, today));
        if (r.intent === 'new_client') {
            const nm = T.match(/\b(?:nouveau client|nouvelle cliente|nouveau contact|client(?:e)?)\s*(?::|,)?\s*(?:(?:monsieur|madame|mademoiselle|m\.|mme)\s+)?([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’-]*(?:\s+[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’-]*){0,2})/i);
            if (nm) { const w = []; for (const x of nm[1].split(/\s+/)) { if (NAME_STOP.has(low(x)) || /^(?:nouveau|nouvelle|client|cliente|contact)$/i.test(x)) break; w.push(x); if (w.length === 2) break; } if (w.length) f.newClient = titleCase(w.join(' ')); }
            if (!f.newClient && found.length === 0) f.newClient = f.newClient || '';
            const nm2 = !f.newClient && T.match(/\bs['’]appelle\s+([A-Za-zÀ-ÿ'’-]+(?:\s+[A-Za-zÀ-ÿ'’-]+)?)/i); if (nm2) f.newClient = titleCase(nm2[1]);
            f.client = undefined;
        }
        if (r.intent === 'new_quote') Object.assign(r, parseQuote(T, L, f));
        if (r.intent === 'navigate') r.target = navTarget(L);
        if (r.intent === 'query_agenda') r.range = queryRange(L, today, date);
        return r;
    };
    function parseEntretien(T, L, today) {
        const out = { label: '', months: 12 };
        let m;
        if ((m = L.match(/tous les (\d+) (mois|ans?)/))) out.months = /^mois/.test(m[2]) ? +m[1] : 12 * +m[1];
        else if ((m = L.match(/tous les (deux|trois|quatre|cinq|six) (mois|ans)/))) { const n = { deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6 }[m[1]]; out.months = m[2] === 'mois' ? n : 12 * n; }
        else if (/\b(semestriel|semestrielle|tous les 6 mois|deux fois par an)\b/.test(L)) out.months = 6;
        else if (/\b(trimestriel|trimestrielle)\b/.test(L)) out.months = 3;
        else out.months = 12;
        const e = T.match(/\b(?:entretien|rappel(?:\s+d['’]entretien)?|contr[ôo]le|r[ée]vision|ramonage|vidange)\s+(?:de la |de l['’]|du |des |de |d['’]|pour la |pour l['’]|pour le |sur la |sur le )?([A-Za-zÀ-ÿ'’ -]+?)(?=\s+(?:chez|pour|tous|chaque|annuel|par|tous|tous les|le |en |dernier|de |du )|[,;.]|\s*$)/i);
        if (e) out.label = cap(e[1].replace(/^(?:rappel|entretien)\s+/i, '').trim());
        if (!out.label) { const eq = L.match(/\b(chaudiere|climatisation|clim|pompe a chaleur|ramonage|poele|cheminee|adoucisseur|vmc|ballon|chauffe-eau|insert)\b/); if (eq) out.label = cap(eq[1]); }
        if (/^(?:chez|pour)$/i.test(out.label) || out.label.length > 40) out.label = '';
        const last = L.match(/\b(?:dernier entretien|derniere fois|fait le|realise le)\b[^.]*?(\d{1,2})\s+(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)(?:\s+(\d{4}))?/);
        if (last) { const mo = MONTHS.indexOf(last[2]), y = last[3] ? +last[3] : dateOf(today).getFullYear(); let iso = y + '-' + p2(mo + 1) + '-' + p2(+last[1]); if (iso > today && !last[3]) iso = addMonthsISO(iso, -12); out.last = iso; }
        else if (/\b(vient d'etre fait|vient d'etre realise|aujourd'hui|ce jour)\b/.test(L)) out.last = today;
        return out;
    }
    function parseQuote(T, L, f) {
        const out = { quote: {} }, q = out.quote;
        const am = T.match(/(\d+(?:[ .]\d{3})*(?:[.,]\d+)?)\s*(?:euros?|€)/i);
        if (am) q.amount = parseFloat(am[1].replace(/\s/g, '').replace(',', '.'));
        let d = T.replace(/^.*?\bdevis\b\s*/i, '');
        const names = f.client ? low(f.client.nom).split(/\s+/) : f.newClient ? low(f.newClient).split(/\s+/) : [];
        const lead = d.match(/(?:^|\s)(?:pour|chez|client(?:e)?)\s+(?:(?:monsieur|madame|m\.|mme)\s+)?/i);
        if (lead && names.length) {
            let rest = d.slice(lead.index + lead[0].length), used = 0;
            while (used < names.length) { const w = rest.match(/^([A-Za-zÀ-ÿ'’-]+)\s*[,:;-]?\s*/); if (w && names.includes(low(w[1]))) { rest = rest.slice(w[0].length); used++; } else break; }
            if (used) d = d.slice(0, lead.index) + ' ' + rest;
        }
        d = d.replace(/(?:pour|de|d['’]un montant de|montant|total|à|a)?\s*\d+(?:[ .]\d{3})*(?:[.,]\d+)?\s*(?:euros?|€)(?:\s*(?:ttc|ht))?/ig, ' ').replace(/^[\s,:;-]+|[\s,:;-]+$/g, '').replace(/^(?:de |d['’]|pour |concernant |sur )/i, '');
        if (d.length >= 3) q.desc = cap(d);
        return out;
    }
    function navTarget(L) {
        const map = [['dashboard', /\b(accueil|tableau de bord)\b/], ['quotes', /\b(devis|factures?)\b/], ['clients', /\b(clients?|annuaire)\b/], ['agenda', /\b(agenda|planning|chantiers)\b/], ['inbox', /\b(notifications?|messages?)\b/], ['journal', /\b(journal|historique)\b/], ['settings', /\b(reglages|parametres|profil|assurances?|rgpd)\b/]];
        const t = map.find(x => x[1].test(L)); return t ? t[0] : null;
    }
    function queryRange(L, today, date) {
        if (/\bsemaine\b/.test(L)) return { from: today, to: addDays(today, 6), label: 'les 7 prochains jours' };
        if (date) return { from: date.iso, to: date.iso, label: date.iso === today ? "aujourd'hui" : date.iso === addDays(today, 1) ? 'demain' : fmtDate(date.iso) };
        return { from: today, to: today, label: "aujourd'hui" };
    }

    /* ---------------------------------------------------------------- Exécution */
    const hist = [];          // pour « annule ça »
    const S = { last: null, pending: null, log: [], speak: false, listening: false };
    A.state = S;
    function snapshot() { hist.push(JSON.stringify({ agenda: appState.agenda, clients: appState.clients })); if (hist.length > 10) hist.shift(); }
    function persist() { S.changed = true; saveAppState(); try { refreshAllViews(); } catch (e) { } }
    function materialize(rc) { return rc.client ? { client: rc.client, created: false } : rc.newName ? { client: ensureClient(rc.newName), created: true } : { client: null, created: false }; }
    function unknownName(rc, res) { if (rc.newName) { res.lines.push(warn('Je ne trouve pas de client « ' + rc.newName + ' » dans l\'annuaire. Rien n\'a été fait.')); return true; } return false; }
    const ok = t => ({ kind: 'ok', text: t }), warn = t => ({ kind: 'warn', text: t }), info = t => ({ kind: 'info', text: t }), err = t => ({ kind: 'err', text: t });
    const chip = (label, run) => ({ label, run });

    function clientContact(c) { return { tel: (c && c.tel || '').trim(), email: (c && c.email || '').trim(), addr: c ? [c.adresse, c.cp, c.ville].filter(Boolean).join(c.cp ? ', ' : ' ').replace(/, (\d{5}), /, ', $1 ') : '' }; }
    function clientFullAddr(c) { return c && c.adresse ? (c.cp || c.ville ? c.adresse + ', ' + [c.cp, c.ville].filter(Boolean).join(' ') : c.adresse) : ''; }

    function resolveClient(r, res) {
        // retourne {client, newName} ou null (et remplit res avec une question si ambigu). Ne crée rien.
        const f = r.fields;
        if (r.ambiguous) {
            res.lines.push(warn('Plusieurs clients correspondent : ' + r.ambiguous.map(c => c.nom).join(', ') + '. Précisez le prénom ou le nom complet.'));
            res.chips = r.ambiguous.map(c => chip(c.nom, () => A.run(r.raw.replace(new RegExp(esc(low(c.nom).split(' ').pop()), 'i'), c.nom))));
            return null;
        }
        return { client: f.client || null, newName: f.newClient || '' };
    }

    const HINT = { client: 'Refaites la demande en précisant le client (« chez Martin »).', adresse: 'Dites par exemple « l\'adresse est 12 rue des Lilas » pour la compléter.', 'téléphone': 'Dites par exemple « son numéro est 06 12 34 56 78 ».', 'durée': 'Dites par exemple « durée 2 heures ».' };
    const EXEC = {
        yes(r, res) {
            if (!S.pending) { res.lines.push(info("Rien à confirmer pour le moment.")); return; }
            const p = S.pending; S.pending = null; p.run(res);
        },
        no(r, res) { if (S.pending) { S.pending = null; res.lines.push(info('D\'accord, je ne fais rien.')); } else res.lines.push(info('Très bien.')); },
        undo(r, res) {
            if (!hist.length) { res.lines.push(info('Aucune action à annuler.')); return; }
            const s = JSON.parse(hist.pop()); appState.agenda = s.agenda; appState.clients = s.clients; S.last = null; persist();
            res.lines.push(ok('Dernière action annulée.'));
        },
        help(r, res) {
            res.lines.push(info('Je peux, à la voix ou au clavier :'));
            EXAMPLES.forEach(e => res.lines.push(info('• ' + e)));
        },
        unknown(r, res) {
            res.lines.push(err("Je n'ai pas compris cette demande. Rien n'a été modifié."));
            res.lines.push(info('Exemple : « mets-moi demain à 10 heures un chantier chez Martin à l\'adresse 12 rue des Lilas ». Dites « aide » pour la liste.'));
        },
        navigate(r, res) {
            const t = r.target; if (!t) { res.lines.push(err('Je ne sais pas quel écran ouvrir.')); return; }
            closePanelIfMobile(); switchTab(t); res.lines.push(ok('Écran ouvert.'));
        },
        query_agenda(r, res) {
            const { from, to, label } = r.range; const rows = [];
            for (let d = from; d <= to; d = addDays(d, 1)) {
                appState.agenda.filter(x => x && x.dateISO && x.dateISO <= d && (x.endDateISO || x.dateISO) >= d).sort((a, b) => (a.time || '').localeCompare(b.time || '')).forEach(x => rows.push((from === to ? '' : fmtDate(d) + ' · ') + (x.time || '') + ' — ' + x.title + (x.address ? ' (' + x.address + ')' : '') + (x.status ? ' [' + x.status + ']' : '')));
            }
            if (!rows.length) res.lines.push(info('Rien de prévu ' + label + '.'));
            else { res.lines.push(ok(rows.length + ' chantier(s) ' + label + ' :')); rows.slice(0, 12).forEach(t => res.lines.push(info('• ' + t))); }
            res.chips = [chip('Ouvrir le planning', () => { agCursor = from; agSelDay = from; switchTab('agenda'); })];
        },
        query_reminders(r, res) {
            const items = collectReminders();
            if (!items.length) { res.lines.push(ok('Aucune relance à faire pour le moment.')); return; }
            res.lines.push(ok(items.length + ' rappel(s) à traiter :'));
            items.slice(0, 8).forEach(x => res.lines.push(info('• ' + (x.kind === 'quote' ? (x.r.kind === 'facture' ? 'Facture impayée ' : 'Devis sans réponse ') + x.q.id + ' — ' + x.q.client : x.kind === 'entretien' ? 'Entretien ' + x.e.label + ' — ' + x.c.nom : x.kind === 'avis' ? 'Avis Google à demander — ' + x.q.client : (x.title || x.label || 'Assurance à renouveler')))));
            res.chips = [chip('Voir les rappels', () => switchTab('quotes'))];
        },
        new_client(r, res) {
            const f = r.fields;
            if (!f.newClient) { res.lines.push(warn("Quel est le nom du client ? Dites par exemple « nouveau client Paul Martin, 06 12 34 56 78 »."), info('Rien n\'a été enregistré.')); return; }
            if (findClient(f.newClient)) { res.lines.push(warn(f.newClient + ' existe déjà dans l\'annuaire. Rien n\'a été créé.')); return; }
            snapshot();
            const c = ensureClient(f.newClient);
            if (f.tel) c.tel = f.tel; if (f.email) c.email = f.email;
            if (f.address) { const a = splitAddress(f.address); c.adresse = a.adresse; c.cp = a.cp; c.ville = a.ville; }
            persist(); S.last = { type: 'client', client: c };
            res.lines.push(ok('Client « ' + c.nom + ' » ajouté à l\'annuaire.'));
            const miss = []; if (!c.tel) miss.push('téléphone'); if (!c.email) miss.push('e-mail'); if (!c.adresse) miss.push('adresse');
            if (miss.length) res.lines.push(warn('Non enregistré : ' + miss.join(', ') + '. Dites par exemple « son numéro est 06… » pour le compléter.'));
            res.lines.push(info('Pensez à lui remettre l\'information RGPD (case sur sa fiche).'));
            res.chips = [chip('Ouvrir la fiche', () => { closePanelIfMobile(); switchTab('clients'); openClientModal(c.id); })];
        },
        new_chantier(r, res) {
            const f = r.fields, rc = resolveClient(r, res); if (rc === null) return;
            if (!f.dateISO) {
                res.lines.push(warn('Pour quel jour ? (« demain », « lundi », « le 18 décembre »…). Rien n\'a été enregistré.'));
                S.pending = null; S.awaitDate = { r }; return;
            }
            snapshot();
            const mz = materialize(rc), client = mz.client, cname = client ? client.nom : '';
            rc.created = mz.created;
            const kind = r.kindWord || 'chantier';
            const title = r.desc ? cap(r.desc) + (cname ? ' — ' + cname : '') : cap(kind) + (cname ? ' ' + cname : '');
            const addr = f.address || (client ? clientFullAddr(client) : '');
            const tel = f.tel || (client && client.tel) || '', email = f.email || (client && client.email) || '';
            const item = { dateISO: f.dateISO, endDateISO: f.endDateISO || f.dateISO, time: f.time || '08:00', duration: f.duration || '', title, address: addr, status: r.planned ? 'Planifié' : 'Confirmé', client: cname, tel: f.tel || '', email: f.email || '', access: '', notes: '', devisRef: '' };
            appState.agenda.push(item);
            if (client) { if (f.tel && !client.tel) client.tel = f.tel; if (f.email && !client.email) client.email = f.email; if (f.address && !client.adresse) { const a = splitAddress(f.address); client.adresse = a.adresse; client.cp = a.cp; client.ville = a.ville; } }
            persist(); S.last = { type: 'chantier', item, client };
            agCursor = f.dateISO; agSelDay = f.dateISO;
            res.lines.push(ok('Chantier ajouté : « ' + title + ' » le ' + fmtDate(item.dateISO) + (item.endDateISO !== item.dateISO ? ' au ' + fmtDate(item.endDateISO) : '') + ' à ' + item.time.replace(':', 'h') + '.'));
            if (rc.created) res.lines.push(info('Nouveau client « ' + cname + ' » ajouté à l\'annuaire.'));
            if (!f.address && addr) res.lines.push(info('Adresse reprise de la fiche client.'));
            const miss = [];
            if (!cname) miss.push('client');
            if (!addr) miss.push('adresse');
            if (!tel) miss.push('téléphone');
            if (!f.duration) miss.push('durée');
            if (!f.time) res.lines.push(warn('Heure non précisée : 08h00 par défaut. Dites « l\'heure est 14h » pour la corriger.'));
            if (miss.length) res.lines.push(warn('Non enregistré : ' + miss.join(', ') + '. ' + HINT[miss[0]]));
            const clash = appState.agenda.filter(x => x !== item && x.dateISO === item.dateISO && x.time && x.time < addTime(item.time, f.durationMin || 90) && addTime(x.time, minutesOf(x.duration)) > item.time);
            if (clash.length) res.lines.push(warn('Attention : « ' + clash[0].title + ' » est déjà prévu à ' + clash[0].time.replace(':', 'h') + ' ce jour-là.'));
            res.chips = [chip('Voir dans le planning', () => { closePanelIfMobile(); switchTab('agenda'); }),
                chip('Ouvrir la fiche', () => { const i = appState.agenda.indexOf(item); if (i >= 0) { closePanelIfMobile(); switchTab('agenda'); openChantier(i); } })];
        },
        complete(r, res) {
            const l = S.last; if (!l) { res.lines.push(info('Dites d\'abord quel chantier ou client concerne cette information.')); return; }
            const f = r.fields, done = [], skipped = [];
            snapshot();
            const c = l.client;
            if (l.type === 'chantier') {
                const it = l.item; if (appState.agenda.indexOf(it) < 0) { res.lines.push(err('Ce chantier n\'existe plus.')); hist.pop(); return; }
                if (f.address) { it.address = f.address; done.push('adresse'); if (c && !c.adresse) { const a = splitAddress(f.address); c.adresse = a.adresse; c.cp = a.cp; c.ville = a.ville; } }
                if (f.tel) { it.tel = f.tel; if (c && !c.tel) c.tel = f.tel; done.push('téléphone'); }
                if (f.email) { it.email = f.email; if (c && !c.email) c.email = f.email; done.push('e-mail'); }
                if (f.time) { it.time = f.time; done.push('heure'); }
                if (f.dateISO) { const span = dateOf(it.endDateISO || it.dateISO) - dateOf(it.dateISO); it.dateISO = f.dateISO; it.endDateISO = f.endDateISO || isoOf(new Date(dateOf(f.dateISO).getTime() + span)); done.push('date'); }
                if (f.duration) { it.duration = f.duration; done.push('durée'); }
                const note = r.raw.match(/\b(?:note|ajoute (?:une )?note)\s*(?::|que)?\s*(.+)$/i); if (note) { it.notes = (it.notes ? it.notes + '\n' : '') + cap(note[1]); done.push('note'); }
                const acc = r.raw.match(/\b(?:digicode|code d['’]acc[èe]s|acc[èe]s|interphone|[ée]tage)\s*(?:est|:)?\s*(.+)$/i); if (acc) { it.access = cap(acc[0]); done.push('accès'); }
            } else if (l.type === 'client') {
                if (f.address) { const a = splitAddress(f.address); c.adresse = a.adresse; c.cp = a.cp; c.ville = a.ville; done.push('adresse'); }
                if (f.tel) { c.tel = f.tel; done.push('téléphone'); }
                if (f.email) { c.email = f.email; done.push('e-mail'); }
                const note = r.raw.match(/\bnote\s*(?::|que)?\s*(.+)$/i); if (note) { c.notes = (c.notes ? c.notes + '\n' : '') + cap(note[1]); done.push('note'); }
            } else if (l.type === 'entretien') {
                if (r.fields.dateISO) { l.e.last = f.dateISO; l.e.next = addMonthsISO(f.dateISO, l.e.months); done.push('date du dernier entretien'); }
            }
            if (!done.length) { hist.pop(); res.lines.push(warn("Je n'ai rien trouvé à compléter dans cette phrase. Rien n'a été modifié.")); return; }
            persist();
            res.lines.push(ok('Enregistré : ' + done.join(', ') + '.'));
            if (l.type === 'chantier') { const it = l.item, miss = []; if (!it.address) miss.push('adresse'); if (!(it.tel || (c && c.tel))) miss.push('téléphone'); if (!it.duration) miss.push('durée'); if (miss.length) res.lines.push(warn('Toujours non enregistré : ' + miss.join(', ') + '.')); }
        },
        new_entretien(r, res) {
            const f = r.fields, rc = resolveClient(r, res); if (rc === null) return;
            if (!rc.client && !rc.newName) { res.lines.push(warn('Pour quel client ? Dites par exemple « rappel d\'entretien chaudière tous les ans chez Martin ». Rien n\'a été enregistré.')); return; }
            if (!r.label) { res.lines.push(warn('Quel équipement faut-il entretenir (chaudière, climatisation, ramonage…) ? Rien n\'a été enregistré.')); return; }
            snapshot();
            const mz = materialize(rc), c = mz.client, today = isoOf(new Date());
            if (mz.created) res.lines.push(info('Nouveau client « ' + c.nom + ' » ajouté à l\'annuaire.'));
            const e = { id: 'E' + Date.now() + Math.floor(Math.random() * 1000), label: r.label, months: r.months, last: r.last || today, next: addMonthsISO(r.last || today, r.months), enabled: true, relances: [] };
            c.entretiens = c.entretiens || []; c.entretiens.push(e); persist(); S.last = { type: 'entretien', client: c, e };
            res.lines.push(ok('Rappel d\'entretien créé : ' + r.label + ' chez ' + c.nom + ', ' + (r.months === 12 ? 'tous les ans' : r.months % 12 === 0 ? 'tous les ' + r.months / 12 + ' ans' : 'tous les ' + r.months + ' mois') + '. Prochain : ' + fmtDate(e.next) + '.'));
            if (!r.last) res.lines.push(warn('Date du dernier entretien non enregistrée : je pars d\'aujourd\'hui. Dites « dernier entretien le 12 mars 2026 » pour la corriger.'));
            if (!c.tel && !c.email) res.lines.push(warn('Aucun téléphone ni e-mail enregistré pour ' + c.nom + ' : la relance ne pourra pas être envoyée.'));
            if (!c.contactOk) res.lines.push(info('Rappel : demandez son accord au client avant toute relance commerciale (case sur sa fiche).'));
            res.chips = [chip('Ouvrir la fiche', () => { closePanelIfMobile(); switchTab('clients'); openClientModal(c.id); })];
        },
        done_chantier(r, res) {
            const rc = resolveClient(r, res); if (rc === null || unknownName(rc, res)) return;
            const today = isoOf(new Date()), cname = rc.client ? rc.client.nom : '';
            let cand = appState.agenda.filter(x => x && (!cname || low(x.client || x.title).includes(low(cname)) || low(x.title).includes(low(cname))) && !/^term/i.test(x.status || ''));
            if (!cname) { res.lines.push(warn('Quel chantier est terminé ? Dites par exemple « le chantier Martin est terminé ». Rien n\'a été modifié.')); return; }
            if (!cand.length) { res.lines.push(warn('Aucun chantier en cours trouvé pour ' + cname + '. Rien n\'a été modifié.')); return; }
            cand.sort((a, b) => Math.abs(dateOf(a.dateISO) - dateOf(today)) - Math.abs(dateOf(b.dateISO) - dateOf(today)));
            snapshot(); const it = cand[0]; it.status = 'Terminé'; persist();
            res.lines.push(ok('« ' + it.title + ' » (' + fmtDate(it.dateISO) + ') marqué terminé.'));
            if (cand.length > 1) res.lines.push(info(cand.length - 1 + ' autre(s) chantier(s) pour ce client restent ouverts.'));
            if (it.devisRef) res.lines.push(info('Pensez à établir la facture du devis ' + it.devisRef + '.'));
            if (appState.artisan && !appState.artisan.avisUrl) res.lines.push(info('Astuce : renseignez le lien de votre fiche Google (Paramètres) pour demander un avis au client.'));
        },
        delete_chantier(r, res) {
            const rc = resolveClient(r, res); if (rc === null || unknownName(rc, res)) return;
            const cname = rc.client ? rc.client.nom : '';
            if (!cname) { res.lines.push(warn('Quel chantier supprimer ? Précisez le client. Rien n\'a été supprimé.')); return; }
            const cand = appState.agenda.filter(x => x && (low(x.client || '').includes(low(cname)) || low(x.title).includes(low(cname)))).sort((a, b) => (a.dateISO || '').localeCompare(b.dateISO || ''));
            if (!cand.length) { res.lines.push(warn('Aucun chantier trouvé pour ' + cname + '.')); return; }
            const it = cand.find(x => x.dateISO >= isoOf(new Date())) || cand[0];
            res.lines.push(warn('Supprimer « ' + it.title + ' » du ' + fmtDate(it.dateISO) + ' ? Dites « oui » pour confirmer.'));
            S.pending = { run(res2) { snapshot(); const i = appState.agenda.indexOf(it); if (i >= 0) appState.agenda.splice(i, 1); persist(); res2.lines.push(ok('Chantier supprimé.')); } };
            res.chips = [chip('Oui, supprimer', () => A.run('oui')), chip('Non', () => A.run('non'))];
        },
        call(r, res) { contactAction(r, res, 'call'); },
        sms(r, res) { contactAction(r, res, 'sms'); },
        mail(r, res) { contactAction(r, res, 'mail'); },
        route(r, res) { contactAction(r, res, 'route'); },
        open_client(r, res) {
            const rc = resolveClient(r, res); if (rc === null || unknownName(rc, res)) return;
            if (!rc.client) { res.lines.push(warn('Quelle fiche ouvrir ? Précisez le nom du client.')); return; }
            closePanelIfMobile(); switchTab('clients'); openClientModal(rc.client.id); res.lines.push(ok('Fiche de ' + rc.client.nom + ' ouverte.'));
        },
        new_quote(r, res) {
            const f = r.fields, rc = resolveClient(r, res); if (rc === null) return;
            closePanelIfMobile(); openNewQuoteModal(false);
            if (!rc.client && rc.newName) rc.client = { nom: rc.newName };
            const q = r.quote || {}, miss = [];
            const cname = rc.client ? rc.client.nom : '';
            document.getElementById('q-client-input').value = cname || '';
            document.getElementById('q-desc').value = q.desc || '';
            document.getElementById('q-amount').value = q.amount != null ? q.amount : '';
            if (!cname) miss.push('client'); if (!q.desc) miss.push('description des travaux'); if (q.amount == null) miss.push('montant');
            res.lines.push(ok('Formulaire de devis pré-rempli' + (cname ? ' pour ' + cname : '') + '. Le devis n\'est pas encore créé : vérifiez puis validez.'));
            if (miss.length) res.lines.push(warn('Non renseigné : ' + miss.join(', ') + '.'));
        }
    };
    function minutesOf(d) { const s = String(d || '').toLowerCase().replace(',', '.'); let m; if (/jour/.test(s)) return 600; if ((m = s.match(/(\d+)\s*h\s*(\d{1,2})?/))) return +m[1] * 60 + (m[2] ? +m[2] : 0); if ((m = s.match(/(\d+)\s*min/))) return +m[1]; return 90; }
    function addTime(t, min) { const [h, m] = String(t || '08:00').split(':').map(Number); const x = h * 60 + m + min; return p2(Math.min(23, Math.floor(x / 60))) + ':' + p2(x % 60); }
    function contactAction(r, res, kind) {
        const rc = resolveClient(r, res); if (rc === null || unknownName(rc, res)) return;
        const c = rc.client; if (!c) { res.lines.push(warn('Quel client ? Précisez son nom (« appelle Martin »). Rien n\'a été fait.')); return; }
        if (kind === 'call' || kind === 'sms') {
            const tel = (c.tel || '').replace(/[^\d+]/g, '');
            if (!tel) { res.lines.push(warn('Aucun téléphone enregistré pour ' + c.nom + '. Dites « nouveau téléphone 06… » après avoir ouvert sa fiche, ou complétez-la.')); return; }
            res.lines.push(ok((kind === 'call' ? 'Appel de ' : 'SMS à ') + c.nom + ' (' + c.tel + ').')); openLink((kind === 'call' ? 'tel:' : 'sms:') + tel);
        } else if (kind === 'mail') {
            if (!c.email) { res.lines.push(warn('Aucun e-mail enregistré pour ' + c.nom + '.')); return; }
            res.lines.push(ok('E-mail à ' + c.nom + ' (' + c.email + ').')); openLink('mailto:' + c.email);
        } else {
            const a = clientFullAddr(c) || (appState.agenda.find(x => x.client === c.nom && x.address) || {}).address;
            if (!a) { res.lines.push(warn('Aucune adresse enregistrée pour ' + c.nom + '. Itinéraire impossible.')); return; }
            res.lines.push(ok('Itinéraire vers ' + a + '.')); openLink('https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(a), true);
        }
    }
    function openLink(href, blank) {
        const a = document.createElement('a'); a.href = href; if (blank) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } a.style.display = 'none'; a.id = 'va-last-link';
        document.body.appendChild(a); A.lastLink = href; try { a.click(); } catch (e) { } setTimeout(() => a.remove(), 500);
    }
    function closePanelIfMobile() { if (window.innerWidth < 768) A.close(); }

    /* Exécute une phrase. Retourne { lines, chips } */
    A.run = function (text, viaVoice) {
        const t = String(text || '').trim(); if (!t) return null;
        addMsg('user', t);
        const res = { lines: [], chips: null };
        S.changed = false; let r;
        try {
            // réponse à « pour quel jour ? »
            if (S.awaitDate && !/^(?:oui|non|annule|aide)\b/i.test(t)) {
                const prev = S.awaitDate.r; S.awaitDate = null;
                const d = parseDate(low(numberize(t)).replace(/[’]/g, "'"), isoOf(new Date()));
                if (d) { const merged = A.parse(prev.raw + ' ' + t, { clients: appState.clients, today: isoOf(new Date()), hasLast: !!S.last }); merged.intent = 'new_chantier'; r = merged; }
            }
            if (!r) r = A.parse(t, { clients: appState.clients, today: isoOf(new Date()), hasLast: !!S.last });
            if (r.intent !== 'new_chantier') S.awaitDate = null;
            if (r.intent !== 'yes' && r.intent !== 'no' && S.pending) S.pending = null;
            EXEC[r.intent](r, res);
        } catch (e) {
            console.error(e); res.lines.push(err('Une erreur est survenue : ' + e.message + '. Vérifiez vos données avant de réessayer.'));
        }
        res.undoable = S.changed && r && r.intent !== 'undo';
        addMsg('bot', res);
        if (viaVoice && S.speak) speak(res.lines.filter(l => l.kind !== 'info' || res.lines.length < 3).map(l => l.text).join(' '));
        return res;
    };
    const EXAMPLES = [
        '« Mets-moi demain à 10 heures un chantier chez Martin à l\'adresse 12 rue des Lilas »',
        '« Ajoute une visite lundi à 14h30 chez Durand pour 2 heures »',
        '« L\'adresse est 5 avenue Foch » (complète le dernier chantier)',
        '« Nouveau client Paul Martin, 06 12 34 56 78 »',
        '« Rappel d\'entretien chaudière tous les ans chez Martin »',
        '« Le chantier Martin est terminé » · « Supprime le chantier Durand »',
        '« Qu\'est-ce que j\'ai demain ? » · « Qu\'est-ce que je dois relancer ? »',
        '« Appelle Martin » · « Itinéraire chez Martin » · « Ouvre la fiche de Martin »',
        '« Fais un devis pour Martin remplacement chaudière 2400 euros »',
        '« Annule ça » défait la dernière modification'
    ];
    A.examples = EXAMPLES;

    /* ---------------------------------------------------------------- Interface */
    let root, logEl, inputEl, micBtn, recog, chipsStore = [];
    function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
    const H = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    function addMsg(who, payload) {
        if (!logEl) return;
        const wrap = el('div', 'va-msg va-' + who);
        if (who === 'user') wrap.textContent = payload;
        else {
            payload.lines.forEach(l => wrap.appendChild(el('div', 'va-line va-' + l.kind, (l.kind === 'ok' ? '✅ ' : l.kind === 'warn' ? '⚠️ ' : l.kind === 'err' ? '❌ ' : '') + H(l.text))));
            if (payload.chips && payload.chips.length) {
                const row = el('div', 'va-chips');
                payload.chips.forEach(c => { const b = el('button', 'va-chip', H(c.label)); b.type = 'button'; b.addEventListener('click', () => { try { c.run(); } catch (e) { console.error(e); } }); row.appendChild(b); });
                wrap.appendChild(row);
            }
            if (payload.undoable && hist.length) { const u = el('button', 'va-chip va-undo', '↩︎ Annuler'); u.type = 'button'; u.addEventListener('click', () => A.run('annule ça')); const row = wrap.querySelector('.va-chips') || wrap.appendChild(el('div', 'va-chips')); row.appendChild(u); }
        }
        if (who === 'bot' && window.Sound) Sound.play(payload.lines.some(l => l.kind === 'err') ? 'danger' : payload.lines.some(l => l.kind === 'warn') ? 'warn' : payload.lines.some(l => l.kind === 'ok') ? 'ok' : 'tap');
        logEl.appendChild(wrap); logEl.scrollTop = logEl.scrollHeight;
    }
    function speak(t) {
        try { if (!window.speechSynthesis || !t) return; const u = new SpeechSynthesisUtterance(t.replace(/[«»]/g, '')); u.lang = 'fr-FR'; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) { }
    }
    const CSS = `
    #va-fab{position:fixed;right:16px;bottom:92px;width:58px;height:58px;border-radius:50%;border:0;z-index:40;cursor:pointer;font-size:26px;line-height:1;color:#fff;
        background:linear-gradient(135deg,rgba(var(--accent-rgb,56,189,248),.95),rgba(var(--accent-rgb,56,189,248),.6));box-shadow:0 8px 24px rgba(0,0,0,.45),inset 0 1px 1px rgba(255,255,255,.4)}
    #va-fab:focus-visible{outline:3px solid #fff;outline-offset:2px}
    @media(min-width:768px){#va-fab{bottom:24px;right:24px;width:62px;height:62px}}
    #va-panel{position:fixed;z-index:56;right:0;left:0;bottom:0;max-height:82vh;display:none;flex-direction:column;background:#0b1424;color:#eef2f8;border:1px solid rgba(255,255,255,.14);border-radius:22px 22px 0 0;box-shadow:0 -10px 40px rgba(0,0,0,.55);font-size:14px}
    #va-panel.open{display:flex}
    @media(min-width:768px){#va-panel{left:auto;right:24px;bottom:96px;width:410px;max-height:70vh;border-radius:22px}}
    .va-head{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,.1)}
    .va-head b{flex:1;font-size:15px}.va-head button{background:rgba(255,255,255,.08);border:0;color:inherit;border-radius:999px;padding:6px 10px;cursor:pointer;font-size:12px}
    .va-log{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px;min-height:140px}
    .va-msg{max-width:92%;padding:9px 12px;border-radius:16px;line-height:1.35;word-wrap:break-word}
    .va-user{align-self:flex-end;background:rgba(var(--accent-rgb,56,189,248),.35)}
    .va-bot{align-self:flex-start;background:rgba(255,255,255,.08)}
    .va-line+.va-line{margin-top:5px}.va-warn{color:#fcd34d}.va-err{color:#fca5a5}.va-ok{color:#a7f3d0}.va-info{opacity:.85}
    .va-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.va-chip{background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.2);color:inherit;border-radius:999px;padding:6px 11px;font-size:12px;cursor:pointer}
    .va-bar{display:flex;gap:8px;padding:10px 12px;border-top:1px solid rgba(255,255,255,.1);align-items:center}
    .va-bar input{flex:1;min-width:0;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18);border-radius:999px;padding:10px 14px;color:#fff;font-size:16px}
    .va-bar button{border:0;border-radius:50%;width:42px;height:42px;cursor:pointer;color:#fff;background:rgba(var(--accent-rgb,56,189,248),.55);font-size:18px}
    #va-mic.rec{background:#dc2626;animation:vapulse 1.1s infinite}@keyframes vapulse{50%{box-shadow:0 0 0 8px rgba(220,38,38,.25)}}
    .va-hint{padding:0 14px 10px;font-size:11px;opacity:.6}`;
    function build() {
        if (root) return;
        const st = el('style'); st.textContent = CSS; document.head.appendChild(st);
        const fab = el('button', '', '🎙️'); fab.id = 'va-fab'; fab.type = 'button'; fab.setAttribute('aria-label', "Ouvrir l'assistant vocal"); fab.title = 'Assistant vocal'; fab.addEventListener('click', () => A.toggle());
        root = el('div'); root.id = 'va-panel'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Assistant vocal');
        root.innerHTML = '<div class="va-head"><b>🎙️ Assistant vocal</b><button type="button" id="va-speak" aria-pressed="false" title="Réponses à voix haute">🔈 Voix</button><button type="button" id="va-help">Aide</button><button type="button" id="va-close" aria-label="Fermer">✕</button></div><div class="va-log" id="va-log" aria-live="polite"></div><div class="va-bar"><input id="va-input" type="text" placeholder="Dites ou écrivez une demande…" autocomplete="off" enterkeyhint="send" aria-label="Votre demande"><button id="va-mic" type="button" aria-label="Parler">🎤</button><button id="va-send" type="button" aria-label="Envoyer">➤</button></div><div class="va-hint">Tout ce qui n\'est pas enregistré vous est signalé. « Annule ça » défait la dernière modification.</div>';
        document.body.appendChild(fab); document.body.appendChild(root);
        logEl = root.querySelector('#va-log'); inputEl = root.querySelector('#va-input'); micBtn = root.querySelector('#va-mic');
        root.querySelector('#va-close').addEventListener('click', () => A.close());
        root.querySelector('#va-help').addEventListener('click', () => A.run('aide'));
        root.querySelector('#va-send').addEventListener('click', submit);
        inputEl.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
        micBtn.addEventListener('click', toggleMic);
        const sp = root.querySelector('#va-speak');
        try { S.speak = localStorage.getItem('devisExpress_vaSpeak') === '1'; } catch (e) { }
        const paint = () => { sp.setAttribute('aria-pressed', String(S.speak)); sp.textContent = S.speak ? '🔊 Voix' : '🔈 Voix'; };
        sp.addEventListener('click', () => { S.speak = !S.speak; try { localStorage.setItem('devisExpress_vaSpeak', S.speak ? '1' : '0'); } catch (e) { } paint(); if (!S.speak) try { speechSynthesis.cancel(); } catch (e) { } });
        paint();
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && root.classList.contains('open')) A.close(); });
        addMsg('bot', { lines: [info('Bonjour ! Appuyez sur le micro et dites par exemple : « mets-moi demain à 10 heures un chantier chez Martin ». Je vous préviens de tout ce qui manque.')], chips: [chip("Voir des exemples", () => A.run('aide'))] });
    }
    function submit() { const v = inputEl.value.trim(); if (!v) return; const voice = !!inputEl.dataset.voice; inputEl.value = ''; delete inputEl.dataset.voice; A.run(v, voice); }
    function setupRecog() {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return null;
        const r = new SR(); r.lang = 'fr-FR'; r.continuous = false; r.interimResults = true; r.maxAlternatives = 1;
        r.onstart = () => { S.listening = true; micBtn.classList.add('rec'); micBtn.textContent = '⏹️'; inputEl.placeholder = 'Je vous écoute…'; };
        r.onresult = ev => {
            let fin = '', tmp = '';
            for (let i = ev.resultIndex; i < ev.results.length; i++) { const p = ev.results[i][0].transcript; if (ev.results[i].isFinal) fin += p; else tmp += p; }
            inputEl.value = (fin || tmp).trim(); inputEl.dataset.voice = '1';
            if (fin.trim()) { try { r.stop(); } catch (e) { } setTimeout(submit, 150); }
        };
        r.onerror = ev => {
            const m = { 'not-allowed': 'Accès au micro refusé : autorisez-le dans les réglages du navigateur, ou tapez votre demande.', 'no-speech': "Je n'ai rien entendu. Réessayez ou tapez votre demande.", 'audio-capture': 'Aucun micro détecté.', 'network': 'La reconnaissance vocale du navigateur demande une connexion Internet. Vous pouvez taper votre demande.' };
            if (ev.error !== 'aborted') addMsg('bot', { lines: [err(m[ev.error] || 'Erreur vocale : ' + ev.error)] });
        };
        r.onend = () => { S.listening = false; micBtn.classList.remove('rec'); micBtn.textContent = '🎤'; inputEl.placeholder = 'Dites ou écrivez une demande…'; };
        return r;
    }
    function toggleMic() {
        if (S.listening) { try { recog.stop(); } catch (e) { } return; }
        try { if (typeof stopVoiceDictation === 'function') stopVoiceDictation(); } catch (e) { }
        if (!recog) recog = setupRecog();
        if (!recog) { addMsg('bot', { lines: [warn("La dictée vocale n'est pas disponible sur ce navigateur (essayez Chrome, Edge ou Safari récent). Vous pouvez taper votre demande ci-dessous.")] }); inputEl.focus(); return; }
        try { recog.start(); } catch (e) { addMsg('bot', { lines: [err('Impossible de démarrer le micro : ' + e.message)] }); }
    }
    A.open = function () { build(); root.classList.add('open'); document.getElementById('va-fab').setAttribute('aria-expanded', 'true'); setTimeout(() => { try { inputEl.focus({ preventScroll: true }); } catch (e) { } }, 50); };
    A.close = function () { if (!root) return; root.classList.remove('open'); try { if (recog && S.listening) recog.stop(); speechSynthesis.cancel(); } catch (e) { } const f = document.getElementById('va-fab'); if (f) f.setAttribute('aria-expanded', 'false'); };
    A.toggle = function () { build(); root.classList.contains('open') ? A.close() : A.open(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
