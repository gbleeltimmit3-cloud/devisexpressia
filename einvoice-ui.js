/* Écran « Facturation électronique » — s'appuie sur einvoice.js et sur l'état global de l'application. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return escapeHTML(String(s == null ? '' : s)); };
  var eur = function (n) { return (Number(n) || 0).toFixed(2).replace('.', ',') + ' €'; };
  var BTN = 'px-3 py-1.5 rounded-xl text-xs font-semibold glass-input cursor-pointer';
  var monthFilter = '';

  function invoices() { return appState.quotes.map(function (q, i) { return { q: q, i: i }; }).filter(function (x) { return x.q.type === 'facture' || x.q.type === 'avoir'; }); }
  function ctx(q) { return einvoiceCtx(q); }

  function banner() {
    var ph = EInvoice.phase(getTodayISO()), h = '<h3 class="font-bold text-lg">🧾 Facturation électronique</h3>';
    var msg = ph.code === 'avant'
      ? 'La réforme commence le 1er septembre 2026 : réception obligatoire pour toutes les entreprises.'
      : ph.code === 'reception'
        ? '<b>Réception des factures électroniques : obligatoire depuis le 1er septembre 2026.</b> Vous devez pouvoir en recevoir via une plateforme agréée. <b>Émission et e-reporting : obligatoires pour les TPE/PME et micro-entreprises à partir du 1er septembre 2027</b> (dans ' + ph.days + ' jours).'
        : '<b>Émission obligatoire en vigueur</b> : vos factures à des professionnels doivent passer par une plateforme agréée.';
    h += '<p class="text-sm opacity-90">' + msg + '</p>'
      + '<p class="text-xs opacity-70">Clients particuliers : pas de facture électronique, mais un « e-reporting » (transmission des données de vente et d\'encaissement). Voir plus bas.</p>';
    $('ei-banner').innerHTML = h;
  }

  function paCard() {
    var pa = appState.artisan.pa || { name: '', since: '', ok: false };
    $('ei-pa').innerHTML = '<h4 class="font-semibold">Ma plateforme agréée (PA)</h4>'
      + '<p class="text-xs opacity-80">Seule une plateforme agréée par l\'administration peut transmettre et recevoir vos factures. Cette application prépare les fichiers conformes ; <b>elle ne remplace pas la plateforme</b>. Choisissez-en une (liste officielle sur impots.gouv.fr) et déposez-y les fichiers.</p>'
      + '<div class="grid grid-cols-1 md:grid-cols-3 gap-3">'
      + '<input id="ei-pa-name" class="glass-input px-4 py-2.5 rounded-2xl text-sm" placeholder="Nom de ma plateforme" maxlength="80" value="' + esc(pa.name) + '">'
      + '<input id="ei-pa-since" type="date" class="glass-input px-4 py-2.5 rounded-2xl text-sm" value="' + esc(pa.since) + '">'
      + '<label class="flex items-center gap-2 text-sm"><input id="ei-pa-ok" type="checkbox" class="accent-sky-400"' + (pa.ok ? ' checked' : '') + '> Je suis inscrit et mon adresse de réception est active</label></div>';
  }

  function readiness() {
    var a = appState.artisan, items = [
      [!!(a.nom && a.adresse), 'Nom et adresse complète (avec code postal et ville) renseignés'],
      [EInvoice.validSiret(a.siret), 'SIRET valide'],
      [!!(a.franchise || a.tvaNum), 'N° de TVA renseigné (ou franchise en base cochée)'],
      [EInvoice.validIban(a.iban), 'IBAN valide (facultatif mais conseillé)'],
      [!!(a.pa && a.pa.name && a.pa.ok), 'Plateforme agréée choisie et active']
    ];
    $('ei-ready').innerHTML = '<h4 class="font-semibold">Suis-je prêt ?</h4>' + items.map(function (it) {
      return '<div class="text-sm">' + (it[0] ? '✅' : '⬜') + ' ' + esc(it[1]) + '</div>';
    }).join('') + '<p class="text-xs opacity-70">Complétez ces informations dans Paramètres.</p>';
  }

  function invoicesCard() {
    var list = invoices().reverse();
    var h = '<h4 class="font-semibold">Mes factures et avoirs</h4>';
    if (!list.length) h += '<p class="text-sm opacity-70">Aucune facture pour l\'instant.</p>';
    list.forEach(function (x) {
      var q = x.q, c = EInvoice.check(q, ctx(q)), st = EInvoice.stateOf(q), t = EInvoice.totals(q, ctx(q));
      var nat = EInvoice.nature(q, appState.artisan);
      h += '<div class="rounded-2xl p-3 border border-white/10 space-y-2" data-i="' + x.i + '">'
        + '<div class="flex flex-wrap justify-between gap-2 text-sm"><b>' + esc(q.id) + ' — ' + esc(q.client) + '</b><span>' + eur(t.ttc) + '</span></div>'
        + '<div class="flex flex-wrap gap-2 text-xs"><span class="px-2 py-0.5 rounded-full bg-white/10">' + (q.type === 'avoir' ? 'Avoir' : 'Facture') + '</span>'
        + '<span class="px-2 py-0.5 rounded-full bg-white/10">' + (c.channel === 'einvoicing' ? 'Facture électronique (pro)' : 'E-reporting (particulier)') + '</span>'
        + '<span class="px-2 py-0.5 rounded-full bg-white/10" data-state>' + esc(EInvoice.STATES[st].label) + '</span></div>';
      if (c.channel === 'einvoicing') {
        h += c.errors.map(function (e) { return '<div class="text-xs text-red-300">⛔ ' + esc(e) + '</div>'; }).join('')
          + c.warns.map(function (e) { return '<div class="text-xs text-amber-300">⚠️ ' + esc(e) + '</div>'; }).join('')
          + '<div class="flex flex-wrap gap-2 items-center"><select data-act="nature" class="glass-input px-3 py-1.5 rounded-xl text-xs">'
          + Object.keys(EInvoice.OPERATIONS).map(function (k) { return '<option value="' + k + '"' + (k === nat ? ' selected' : '') + '>' + esc(EInvoice.OPERATIONS[k]) + '</option>'; }).join('') + '</select>'
          + '<button class="' + BTN + '" data-act="xml">⬇️ Fichier XML</button>';
        EInvoice.NEXT[st].forEach(function (n) { h += '<button class="' + BTN + '" data-act="state" data-to="' + n + '">→ ' + esc(EInvoice.STATES[n].label) + '</button>'; });
        if (q.paidAt && st === 'deposee') h += '<span class="text-xs opacity-80">💡 Paiement noté : passez-la en « Encaissée ».</span>';
        h += '</div><div class="text-xs opacity-60">' + esc(EInvoice.STATES[st].hint) + '</div>';
      } else {
        h += '<div class="text-xs opacity-70">Client particulier : à inclure dans l\'export e-reporting ci-dessous.</div>';
      }
      h += '</div>';
    });
    $('ei-invoices').innerHTML = h;
  }

  function reportCard() {
    $('ei-report').innerHTML = '<h4 class="font-semibold">E-reporting (ventes aux particuliers)</h4>'
      + '<p class="text-xs opacity-80">Export des opérations clients particuliers (montants, TVA, encaissements) à transmettre via votre plateforme.</p>'
      + '<div class="flex flex-wrap gap-2 items-center"><input id="ei-month" type="month" class="glass-input px-3 py-1.5 rounded-xl text-xs" value="' + esc(monthFilter) + '">'
      + '<button class="' + BTN + '" data-act="csv">⬇️ Exporter le CSV</button></div>';
  }

  function receivedCard() {
    var l = appState.achats || [];
    var h = '<h4 class="font-semibold">Factures reçues de mes fournisseurs</h4>'
      + '<p class="text-xs opacity-80">Importez les fichiers XML (Factur-X/CII ou UBL) reçus de votre plateforme. Ils sont lus dans votre navigateur et gardés sur votre compte.</p>'
      + '<div class="flex flex-wrap gap-2"><label class="' + BTN + '">📥 Importer un fichier XML<input id="ei-file" type="file" accept=".xml,text/xml,application/xml" class="hidden"></label>'
      + (l.length ? '<button class="' + BTN + '" data-act="achats-csv">⬇️ Exporter la liste</button>' : '') + '</div><div id="ei-msg" class="text-xs"></div>';
    l.forEach(function (r, i) {
      h += '<div class="rounded-2xl p-3 border border-white/10 flex flex-wrap justify-between gap-2 text-sm" data-ach="' + i + '"><span><b>' + esc(r.number) + '</b> · ' + esc(r.supplier) + ' · ' + esc(r.date) + ' · ' + esc(r.format) + '</span><span>' + eur(r.ttc) + ' <button class="' + BTN + '" data-act="achat-del">🗑️</button></span></div>';
    });
    $('ei-received').innerHTML = h;
  }

  function render() { if (!$('view-einvoice')) return; banner(); paCard(); readiness(); invoicesCard(); reportCard(); receivedCard(); }
  window.renderEInvoice = render;

  function persist() { saveAppState(); }
  function msg(t, bad) { var m = $('ei-msg'); if (m) { m.textContent = t; m.className = 'text-xs ' + (bad ? 'text-red-300' : 'text-emerald-300'); } }

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('#view-einvoice [data-act]'); if (!b) return;
    var act = b.dataset.act, card = b.closest('[data-i]'), q = card ? appState.quotes[+card.dataset.i] : null;
    if (act === 'xml' && q) { activeQuoteIndexForShare = +card.dataset.i; downloadFacturX(); }
    else if (act === 'state' && q) { if (EInvoice.setState(q, b.dataset.to, '', new Date().toISOString())) { persist(); render(); } }
    else if (act === 'csv') {
      var docs = invoices().map(function (x) { return x.q; }).filter(function (q) { return !monthFilter || String(q.date).slice(0, 7) === monthFilter; });
      downloadText('e-reporting.csv', EInvoice.reportCSV(docs, ctx), 'text/csv;charset=utf-8');
    }
    else if (act === 'achats-csv') {
      var cell = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
      var rows = [['Numéro', 'Date', 'Fournisseur', 'SIREN', 'HT', 'TVA', 'TTC', 'Format']].concat((appState.achats || []).map(function (r) { return [r.number, r.date, r.supplier, r.supplierSiren, r.ht, r.tva, r.ttc, r.format]; }));
      downloadText('factures-recues.csv', '\uFEFF' + rows.map(function (r) { return r.map(cell).join(';'); }).join('\r\n') + '\r\n', 'text/csv;charset=utf-8');
    }
    else if (act === 'achat-del') { var ac = b.closest('[data-ach]'); if (ac && confirm('Supprimer cette facture reçue de la liste ?')) { appState.achats.splice(+ac.dataset.ach, 1); persist(); render(); } }
  });

  document.addEventListener('change', function (e) {
    var t = e.target; if (!t || !t.closest || !t.closest('#view-einvoice')) return;
    if (t.dataset.act === 'nature') {
      var card = t.closest('[data-i]'), q = card && appState.quotes[+card.dataset.i];
      if (q && EInvoice.OPERATIONS[t.value]) { q.operation = t.value; persist(); }   // métadonnée d'export, pas le contenu facturé
    } else if (t.id === 'ei-month') { monthFilter = t.value; }
    else if (t.id === 'ei-pa-name' || t.id === 'ei-pa-since' || t.id === 'ei-pa-ok') {
      appState.artisan.pa = { name: $('ei-pa-name').value.slice(0, 80), since: $('ei-pa-since').value, ok: $('ei-pa-ok').checked };
      persist(); readiness();
    } else if (t.id === 'ei-file') {
      var f = t.files && t.files[0]; if (!f) return;
      if (f.size > 2 * 1024 * 1024) return msg('Fichier trop volumineux (2 Mo maximum).', true);
      var rd = new FileReader();
      rd.onload = function () {
        try {
          var r = EInvoice.parseReceived(String(rd.result), DOMParser);
          appState.achats = appState.achats || [];
          if (appState.achats.some(function (x) { return x.number === r.number && x.supplier === r.supplier && x.date === r.date; })) { render(); return msg('Cette facture est déjà dans la liste.', true); }
          appState.achats.unshift(r); persist(); render(); msg('Facture ' + r.number + ' importée.');
        } catch (err) { msg(err.message, true); }
      };
      rd.readAsText(f);
    }
  });
})();
