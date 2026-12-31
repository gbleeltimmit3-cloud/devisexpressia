(function () {
  var $ = function (id) { return document.getElementById(id); };
  function post(url, body) { return fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dx' }, body: JSON.stringify(body || {}) }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, status: r.status, body: j }; }); }); }
  fetch('/api/status', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (st) {
    if (st && st.state && st.state !== 'none') { $('wd-msg').textContent = 'Vous pouvez renoncer à votre abonnement ci-dessous. Cette action résilie l\'abonnement immédiatement.'; $('wd-btn').disabled = false; }
    else { $('wd-msg').textContent = 'Connectez-vous pour renoncer au contrat en un clic, ou écrivez-nous avec le modèle ci-dessous.'; $('wd-login').style.display = 'inline'; }
  }).catch(function () { $('wd-msg').textContent = 'Service injoignable. Écrivez-nous avec le modèle ci-dessous.'; });
  $('wd-btn').onclick = function () {
    if (!confirm('Confirmer : vous renoncez au contrat et votre abonnement est résilié immédiatement ?')) return;
    var b = this; b.disabled = true;
    post('/api/withdraw', {}).then(function (r) {
      if (r.ok) $('wd-msg').textContent = 'Votre renonciation est enregistrée le ' + new Date(r.body.at).toLocaleString('fr-FR') + '. Un accusé de réception vous est envoyé par e-mail ; le remboursement intervient sous 14 jours.';
      else { $('wd-msg').textContent = r.body.error || 'Impossible pour le moment.'; b.disabled = r.status === 409; }
    });
  };
})();
