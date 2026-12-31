/* Facturation électronique (réforme française 2026-2027)
 * - build()        : fichier de facture au format CII (profil EN 16931 / Factur-X) : celui que votre plateforme agréée (PA) accepte
 * - check()        : contrôle de chaque facture (mentions obligatoires, SIREN du client, IBAN…) + canal : facture électronique (B2B) ou e-reporting (particuliers)
 * - cycle de vie   : statuts Déposée / Rejetée / Refusée / Encaissée
 * - e-reporting    : export des données de transaction et de paiement
 * - parseReceived(): lecture des factures REÇUES (CII ou UBL) pour la réception obligatoire
 * Ce module ne transmet rien lui-même : l'envoi et la réception passent obligatoirement par une plateforme agréée par l'État.
 */
(function (root, factory) {
  var api = factory();
  root.EInvoice = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var xmlEsc = function (v) { return String(v == null ? '' : v).replace(/[<>&"']/g, function (c) { return { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]; }); };
  // caractères interdits en XML 1.0 (contrôles) retirés
  var clean = function (v) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, ''); };
  var T = function (v) { return xmlEsc(clean(v)); };
  var r2 = function (n) { return Math.round((Number(n) + (n < 0 ? -1e-9 : 1e-9)) * 100) / 100; };
  var f2 = function (n) { return Math.abs(r2(n)).toFixed(2); };
  var digits = function (v) { return String(v || '').replace(/\D/g, ''); };

  // ---------- Dates clés de la réforme (source : calendrier officiel, 1er septembre 2026 / 2027) ----------
  var DATES = { reception: '2026-09-01', emissionPME: '2027-09-01', livraisonAdresse: '2027-09-01' };
  function phase(todayISO) {
    var t = todayISO || new Date().toISOString().slice(0, 10);
    if (t < DATES.reception) return { code: 'avant', label: 'Avant la réforme', receptionOk: false, emissionOblig: false, days: daysTo(t, DATES.reception) };
    if (t < DATES.emissionPME) return { code: 'reception', label: 'Réception obligatoire en cours', receptionOk: true, emissionOblig: false, days: daysTo(t, DATES.emissionPME) };
    return { code: 'emission', label: 'Émission obligatoire en vigueur', receptionOk: true, emissionOblig: true, days: 0 };
  }
  function daysTo(a, b) { return Math.max(0, Math.ceil((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 864e5)); }

  // ---------- Identifiants ----------
  function luhn(s) { var sum = 0; for (var i = 0; i < s.length; i++) { var d = +s[s.length - 1 - i]; if (i % 2) { d *= 2; if (d > 9) d -= 9; } sum += d; } return sum % 10 === 0; }
  function validSiren(v) { var d = digits(v); return d.length === 9 && luhn(d); }
  function validSiret(v) { var d = digits(v); return d.length === 14 && luhn(d.slice(0, 9)) && (luhn(d) || d.slice(0, 9) === '356000000'); }   // exception La Poste
  function validIban(v) {
    var s = String(v || '').replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
    var m = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, function (c) { return c.charCodeAt(0) - 55; }), rem = 0;
    for (var i = 0; i < m.length; i++) rem = (rem * 10 + +m[i]) % 97;
    return rem === 1;
  }
  function splitAddress(str) {
    var s = String(str || '').trim(), m = /^(.*?)[,\s]+(\d{5})\s+(.+)$/.exec(s);
    return m ? { line: m[1].trim(), post: m[2], city: m[3].trim() } : { line: s, post: '', city: '' };
  }
  var UNITS = { h: 'HUR', heure: 'HUR', heures: 'HUR', 'm²': 'MTK', m2: 'MTK', m: 'MTR', ml: 'MTR', 'm³': 'MTQ', m3: 'MTQ', kg: 'KGM', j: 'DAY', jour: 'DAY', jours: 'DAY', l: 'LTR', litre: 'LTR', kwh: 'KWH' };
  var unitCode = function (u) { return UNITS[String(u || '').trim().toLowerCase()] || 'C62'; };

  // ---------- Contrôle d'une facture ----------
  var OPERATIONS = { PS: 'Prestation de services', LB: 'Livraison de biens', LBPS: 'Livraison de biens et prestation de services' };
  function nature(q, a) { var k = (q && q.operation) || (a && a.operation) || 'PS'; return OPERATIONS[k] ? k : 'PS'; }
  function channel(client) { return client && client.kind === 'pro' ? 'einvoicing' : 'ereporting'; }

  function check(q, ctx) {
    var a = ctx.a || {}, c = ctx.client || {}, d = ctx.d, errors = [], warns = [], ch = channel(c);
    var sa = splitAddress(a.adresse);
    if (!a.nom) errors.push('Votre nom ou raison sociale est manquant (Paramètres).');
    if (!validSiret(a.siret)) errors.push('Votre SIRET est invalide : 14 chiffres, clé de contrôle comprise (Paramètres).');
    if (!a.adresse || !sa.post || !sa.city) errors.push('Votre adresse doit contenir le code postal et la ville, par exemple « 12 rue des Artisans, 31000 Toulouse » (Paramètres).');
    if (!a.franchise && !String(a.tvaNum || '').trim()) errors.push('Votre numéro de TVA intracommunautaire est manquant (ou cochez « franchise en base de TVA »).');
    if (!c.nom && !q.client) errors.push('Nom du client manquant.');
    if (!c.adresse || !c.cp || !c.ville) errors.push('Adresse complète du client manquante (fiche client : rue, code postal, ville).');
    if (!d || !d.rows || !d.rows.length || !(Math.abs(d.ttc) > 0)) errors.push('La facture ne contient aucune ligne chiffrée.');
    if (ch === 'einvoicing') {
      if (!validSiren(c.siren)) errors.push('SIREN du client manquant ou invalide : obligatoire sur toute facture à un professionnel depuis le 1er septembre 2026 (fiche client).');
    } else {
      warns.push('Client particulier : pas de facture électronique à transmettre, mais ses données de transaction et de paiement relèvent de l\'e-reporting (onglet « E-reporting » ci-dessous).');
    }
    if (q.type === 'avoir' && !q.factureRef) errors.push('Un avoir doit référencer la facture d\'origine.');
    if (a.iban && !validIban(a.iban)) warns.push('Votre IBAN semble invalide : il ne sera pas inclus dans le fichier (Paramètres).');
    if (!a.iban) warns.push('Pas d\'IBAN renseigné : le fichier n\'indiquera pas de coordonnées de paiement (recommandé).');
    if (!(a.pa && a.pa.name)) warns.push('Aucune plateforme agréée (PA) renseignée : sans elle, l\'envoi officiel est impossible (voir la rubrique).');
    if (a.tvaDebits) warns.push('Option « TVA sur les débits » : la mention sera ajoutée à la facture.');
    var built = totals(q, ctx);
    if (built && Math.abs(built.ttc - Math.abs(q.amount)) >= 0.005) warns.push('Écart d\'arrondi de ' + f2(built.ttc - Math.abs(q.amount)) + ' € entre le total calculé ligne par ligne (' + f2(built.ttc) + ' € TTC) et le montant affiché (' + f2(q.amount) + ' €) : le fichier utilise le total calculé, conforme à la norme.');
    return { channel: ch, errors: errors, warns: warns, ok: errors.length === 0 };
  }

  // Montants calculés comme l'exige la norme : total des lignes arrondies, TVA = base × taux arrondie, TTC = base + TVA
  function totals(q, ctx) {
    var d = ctx.d, a = ctx.a || {}; if (!d || !d.rows) return null;
    var rows = d.rows.map(function (r) {
      var qty = r.qty == null ? 1 : Math.abs(Number(r.qty)), pu = r.pu == null ? Math.abs(Number(r.total)) : Math.abs(Number(r.pu));
      return { label: r.label || 'Prestation', qty: qty, unit: r.unit, pu: pu, total: r2(qty * pu) };
    });
    var ht = r2(rows.reduce(function (s, r) { return s + r.total; }, 0)), rate = a.franchise ? 0 : Number(d.rate) || 0;
    var tva = r2(ht * rate / 100);
    return { rows: rows, ht: ht, rate: rate, tva: tva, ttc: r2(ht + tva) };
  }

  // ---------- Génération du fichier CII (EN 16931) ----------
  function dateStr(iso) { return String(iso || '').replace(/-/g, '').slice(0, 8); }
  function addr(s) {
    var p = splitAddress(s);
    return '<ram:PostalTradeAddress>' + (p.post ? '<ram:PostcodeCode>' + T(p.post) + '</ram:PostcodeCode>' : '') + '<ram:LineOne>' + T(p.line) + '</ram:LineOne>' +
      (p.city ? '<ram:CityName>' + T(p.city) + '</ram:CityName>' : '') + '<ram:CountryID>FR</ram:CountryID></ram:PostalTradeAddress>';
  }
  var validEmail = function (e) { return /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(String(e || '')); };
  function build(q, ctx) {
    var a = ctx.a || {}, c = ctx.client || {}, t = totals(q, ctx), avoir = q.type === 'avoir';
    var cat = t.rate > 0 ? 'S' : 'E';                                         // E : exonéré (franchise en base art. 293 B ou taux 0)
    var exo = cat === 'E' ? '<ram:ExemptionReason>' + T(a.franchise ? 'TVA non applicable, art. 293 B du CGI' : 'Exonération de TVA') + '</ram:ExemptionReason>' : '';
    var siret = digits(a.siret), siren = siret.slice(0, 9), date = dateStr(q.date || ctx.today);
    var buyerAddr = c.adresse && c.cp && c.ville ? c.adresse + ', ' + c.cp + ' ' + c.ville : (q.clientAdresse || '');
    var nat = nature(q, a), prepaid = (!avoir && q.depositPaid) ? r2(t.ttc * 0.30) : 0;
    var due = r2(t.ttc - prepaid);

    var notes = [];
    if (!avoir) {
      notes.push(['En cas de retard de paiement : pénalités égales à 3 fois le taux d\'intérêt légal.', 'PMT']);
      notes.push(['Indemnité forfaitaire pour frais de recouvrement en cas de retard de paiement : 40 € (professionnels).', 'PMD']);
      notes.push(['Pas d\'escompte pour paiement anticipé.', 'AAB']);
    }
    notes.push(['Nature de l\'opération : ' + OPERATIONS[nat].toLowerCase() + '.', null]);
    if (a.tvaDebits && t.rate > 0) notes.push(['TVA acquittée sur les débits.', null]);
    (ctx.d.mentions || []).forEach(function (m) { if (!/pénalités|indemnité forfaitaire|escompte|Facture payable/i.test(m) && !/^TVA non applicable/.test(m)) notes.push([m, null]); });
    if (a.franchise) notes.push(['TVA non applicable, art. 293 B du CGI.', null]);

    var lines = t.rows.map(function (r, i) {
      return '<ram:IncludedSupplyChainTradeLineItem><ram:AssociatedDocumentLineDocument><ram:LineID>' + (i + 1) + '</ram:LineID></ram:AssociatedDocumentLineDocument>' +
        '<ram:SpecifiedTradeProduct><ram:Name>' + T(String(r.label).slice(0, 200)) + '</ram:Name></ram:SpecifiedTradeProduct>' +
        '<ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>' + f2(r.pu) + '</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>' +
        '<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="' + unitCode(r.unit) + '">' + (+r.qty.toFixed(4)) + '</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>' +
        '<ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>' + cat + '</ram:CategoryCode><ram:RateApplicablePercent>' + t.rate.toFixed(2) + '</ram:RateApplicablePercent></ram:ApplicableTradeTax>' +
        '<ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>' + f2(r.total) + '</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement></ram:IncludedSupplyChainTradeLineItem>';
    }).join('');

    var seller = '<ram:SellerTradeParty>' + (siret ? '<ram:ID schemeID="0009">' + siret + '</ram:ID>' : '') + '<ram:Name>' + T(a.nom) + '</ram:Name>' +
      (siren ? '<ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">' + siren + '</ram:ID></ram:SpecifiedLegalOrganization>' : '') + addr(a.adresse) +
      (validEmail(a.email) ? '<ram:URIUniversalCommunication><ram:URIID schemeID="EM">' + T(a.email) + '</ram:URIID></ram:URIUniversalCommunication>' : '') +
      (a.tvaNum ? '<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">' + T(String(a.tvaNum).replace(/\s+/g, '')) + '</ram:ID></ram:SpecifiedTaxRegistration>' : '') + '</ram:SellerTradeParty>';
    var cs = digits(c.siren);
    var buyer = '<ram:BuyerTradeParty><ram:Name>' + T(c.nom || q.client) + '</ram:Name>' +
      (cs ? '<ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">' + cs.slice(0, 9) + '</ram:ID></ram:SpecifiedLegalOrganization>' : '') + addr(buyerAddr) +
      (validEmail(c.email) ? '<ram:URIUniversalCommunication><ram:URIID schemeID="EM">' + T(c.email) + '</ram:URIID></ram:URIUniversalCommunication>' : '') +
      (c.tvaNum ? '<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">' + T(String(c.tvaNum).replace(/\s+/g, '')) + '</ram:ID></ram:SpecifiedTaxRegistration>' : '') + '</ram:BuyerTradeParty>';
    var liv = q.livraison || c.livraison;
    var delivery = liv ? '<ram:ApplicableHeaderTradeDelivery><ram:ShipToTradeParty><ram:Name>' + T(c.nom || q.client) + '</ram:Name>' + addr(liv) + '</ram:ShipToTradeParty></ram:ApplicableHeaderTradeDelivery>' : '<ram:ApplicableHeaderTradeDelivery/>';
    var iban = String(a.iban || '').replace(/\s+/g, '').toUpperCase();
    var means = iban && validIban(iban) ? '<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>30</ram:TypeCode><ram:PayeePartyCreditorFinancialAccount><ram:IBANID>' + T(iban) + '</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>' +
      (a.bic ? '<ram:PayeeSpecifiedCreditorFinancialInstitution><ram:BICID>' + T(String(a.bic).replace(/\s+/g, '').toUpperCase()) + '</ram:BICID></ram:PayeeSpecifiedCreditorFinancialInstitution>' : '') + '</ram:SpecifiedTradeSettlementPaymentMeans>' : '';
    var vatDue = t.rate > 0 ? '<ram:DueDateTypeCode>' + (a.tvaDebits ? '5' : '72') + '</ram:DueDateTypeCode>' : '';   // 5 : TVA exigible à la date de facture (débits) ; 72 : à l'encaissement
    var settlement = '<ram:ApplicableHeaderTradeSettlement><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>' + means +
      '<ram:ApplicableTradeTax><ram:CalculatedAmount>' + f2(t.tva) + '</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode>' + exo + '<ram:BasisAmount>' + f2(t.ht) + '</ram:BasisAmount><ram:CategoryCode>' + cat + '</ram:CategoryCode>' + vatDue + '<ram:RateApplicablePercent>' + t.rate.toFixed(2) + '</ram:RateApplicablePercent></ram:ApplicableTradeTax>' +
      (avoir ? '' : '<ram:SpecifiedTradePaymentTerms><ram:Description>Payable à réception de facture</ram:Description><ram:DueDateDateTime><udt:DateTimeString format="102">' + date + '</udt:DateTimeString></ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>') +
      '<ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:LineTotalAmount>' + f2(t.ht) + '</ram:LineTotalAmount><ram:TaxBasisTotalAmount>' + f2(t.ht) + '</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">' + f2(t.tva) + '</ram:TaxTotalAmount><ram:GrandTotalAmount>' + f2(t.ttc) + '</ram:GrandTotalAmount>' +
      (prepaid ? '<ram:TotalPrepaidAmount>' + f2(prepaid) + '</ram:TotalPrepaidAmount>' : '') + '<ram:DuePayableAmount>' + f2(due) + '</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>' +
      (avoir && q.factureRef ? '<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>' + T(q.factureRef) + '</ram:IssuerAssignedID></ram:InvoiceReferencedDocument>' : '') + '</ram:ApplicableHeaderTradeSettlement>';

    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<rsm:ExchangedDocumentContext><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext>' +
      '<rsm:ExchangedDocument><ram:ID>' + T(q.id) + '</ram:ID><ram:TypeCode>' + (avoir ? '381' : '380') + '</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">' + date + '</udt:DateTimeString></ram:IssueDateTime>' +
      notes.map(function (n) { return '<ram:IncludedNote><ram:Content>' + T(n[0]) + '</ram:Content>' + (n[1] ? '<ram:SubjectCode>' + n[1] + '</ram:SubjectCode>' : '') + '</ram:IncludedNote>'; }).join('') + '</rsm:ExchangedDocument>' +
      '<rsm:SupplyChainTradeTransaction>' + lines + '<ram:ApplicableHeaderTradeAgreement>' + seller + buyer + '</ram:ApplicableHeaderTradeAgreement>' + delivery + settlement + '</rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>';
  }

  // ---------- Cycle de vie (statuts obligatoires : Déposée, Rejetée, Refusée, Encaissée) ----------
  var STATES = {
    a_emettre: { label: 'À déposer', hint: 'Pas encore remise à votre plateforme agréée.' },
    deposee: { label: 'Déposée', hint: 'Prise en charge par la plateforme.' },
    rejetee: { label: 'Rejetée', hint: 'Refusée par la plateforme (format ou données invalides) : corrigez puis redéposez.' },
    refusee: { label: 'Refusée', hint: 'Refusée par le client : émettez un avoir ou une facture rectificative.' },
    encaissee: { label: 'Encaissée', hint: 'Paiement reçu.' }
  };
  var NEXT = { a_emettre: ['deposee', 'rejetee'], deposee: ['refusee', 'encaissee', 'rejetee'], rejetee: ['deposee'], refusee: [], encaissee: [] };
  function stateOf(q) { return (q.ei && STATES[q.ei.state]) ? q.ei.state : 'a_emettre'; }
  function setState(q, state, note, atISO) {
    var cur = stateOf(q);
    if (!STATES[state] || (state !== cur && NEXT[cur].indexOf(state) < 0)) return false;
    q.ei = q.ei || { state: 'a_emettre', history: [] };
    q.ei.state = state; q.ei.history = (q.ei.history || []).concat([{ state: state, at: atISO || new Date().toISOString(), note: String(note || '').slice(0, 200) }]).slice(-30);
    return true;
  }

  // ---------- E-reporting (clients particuliers) ----------
  function reportCSV(docs, ctxFor) {
    var cell = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var n2 = function (v) { return Number(v).toFixed(2).replace('.', ','); };
    var head = ['Numéro', 'Type', 'Date', 'Client (type)', 'Nature opération', 'Total HT', 'Taux TVA', 'TVA', 'Total TTC', 'Date encaissement', 'Montant encaissé'];
    var lines = [head.map(cell).join(';')];
    docs.forEach(function (q) {
      var ctx = ctxFor(q), c = check(q, ctx); if (c.channel !== 'ereporting') return;
      var t = totals(q, ctx), sign = q.type === 'avoir' ? -1 : 1, paid = q.paidAt ? n2(sign * t.ttc) : '';
      lines.push([q.id, q.type === 'avoir' ? 'Avoir' : 'Facture', q.date, 'Particulier / hors e-invoicing', nature(q, ctx.a), n2(sign * t.ht), n2(t.rate), n2(sign * t.tva), n2(sign * t.ttc), q.paidAt || '', paid].map(cell).join(';'));
    });
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }

  // ---------- Factures REÇUES (CII ou UBL) ----------
  function parseReceived(text, DP) {
    var s = String(text || '');
    if (s.length > 2 * 1024 * 1024) throw new Error('Fichier trop volumineux (2 Mo maximum).');
    if (/<!DOCTYPE|<!ENTITY/i.test(s)) throw new Error('Fichier refusé : déclaration DOCTYPE/ENTITY non autorisée.');
    var doc = new DP().parseFromString(s, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('Fichier XML illisible.');
    var root = doc.documentElement, rn = root.localName;
    var all = function (node, name) { return Array.prototype.filter.call(node.getElementsByTagName('*'), function (e) { return e.localName === name; }); };
    var first = function (node, name) { return all(node, name)[0] || null; };
    var txt = function (node, name) { var e = node && first(node, name); return e ? e.textContent.trim() : ''; };
    var path = function (node, names) { var n = node; for (var i = 0; i < names.length && n; i++) n = first(n, names[i]); return n; };
    var out = { format: '', number: '', date: '', type: '', supplier: '', supplierSiren: '', ht: 0, tva: 0, ttc: 0, due: 0, currency: 'EUR', buyer: '' };
    if (rn === 'CrossIndustryInvoice') {
      out.format = 'CII';
      var ed = first(root, 'ExchangedDocument'); out.number = txt(ed, 'ID'); out.type = txt(ed, 'TypeCode');
      var ds = ed && first(ed, 'DateTimeString'); var d = ds ? ds.textContent.trim() : ''; out.date = /^\d{8}$/.test(d) ? d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6) : d;
      var sp = first(root, 'SellerTradeParty'), bp = first(root, 'BuyerTradeParty');
      out.supplier = txt(sp, 'Name'); out.buyer = txt(bp, 'Name');
      var lo = sp && first(sp, 'SpecifiedLegalOrganization'); out.supplierSiren = lo ? txt(lo, 'ID').replace(/\D/g, '').slice(0, 9) : '';
      var ms = first(root, 'SpecifiedTradeSettlementHeaderMonetarySummation');
      out.ht = parseFloat(txt(ms, 'TaxBasisTotalAmount')) || 0; out.tva = parseFloat(txt(ms, 'TaxTotalAmount')) || 0; out.ttc = parseFloat(txt(ms, 'GrandTotalAmount')) || 0; out.due = parseFloat(txt(ms, 'DuePayableAmount')) || out.ttc;
      out.currency = txt(root, 'InvoiceCurrencyCode') || 'EUR';
    } else if (rn === 'Invoice' || rn === 'CreditNote') {
      out.format = 'UBL';
      out.number = txt(root, 'ID'); out.date = txt(root, 'IssueDate'); out.type = txt(root, rn === 'CreditNote' ? 'CreditNoteTypeCode' : 'InvoiceTypeCode') || (rn === 'CreditNote' ? '381' : '380');
      var sup = path(root, ['AccountingSupplierParty']), cus = path(root, ['AccountingCustomerParty']);
      out.supplier = (sup && (txt(path(sup, ['PartyLegalEntity']), 'RegistrationName') || txt(path(sup, ['PartyName']), 'Name'))) || '';
      out.buyer = (cus && (txt(path(cus, ['PartyLegalEntity']), 'RegistrationName') || txt(path(cus, ['PartyName']), 'Name'))) || '';
      var cid = sup && path(sup, ['PartyLegalEntity']); out.supplierSiren = cid ? txt(cid, 'CompanyID').replace(/\D/g, '').slice(0, 9) : '';
      var lm = first(root, 'LegalMonetaryTotal'); out.ht = parseFloat(txt(lm, 'TaxExclusiveAmount')) || 0; out.ttc = parseFloat(txt(lm, 'TaxInclusiveAmount')) || 0; out.due = parseFloat(txt(lm, 'PayableAmount')) || out.ttc;
      var tt = path(root, ['TaxTotal']); out.tva = tt ? parseFloat(txt(tt, 'TaxAmount')) || 0 : Math.round((out.ttc - out.ht) * 100) / 100;
      out.currency = txt(root, 'DocumentCurrencyCode') || 'EUR';
    } else throw new Error('Format non reconnu : fichier CII (Factur-X) ou UBL attendu.');
    if (!out.number) throw new Error('Numéro de facture introuvable dans le fichier.');
    ['number', 'supplier', 'buyer', 'currency', 'date', 'type'].forEach(function (k) { out[k] = String(out[k]).slice(0, 120); });
    return out;
  }

  return { DATES: DATES, phase: phase, validSiren: validSiren, validSiret: validSiret, validIban: validIban, splitAddress: splitAddress, OPERATIONS: OPERATIONS, nature: nature, channel: channel,
    check: check, totals: totals, build: build, STATES: STATES, NEXT: NEXT, stateOf: stateOf, setState: setState, reportCSV: reportCSV, parseReceived: parseReceived };
});
