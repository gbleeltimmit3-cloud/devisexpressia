// Connexion Supabase pour DevisExpress IA : comptes (inscription, connexion, mot de passe oublié) et sauvegarde des données par compte.
// Client léger écrit à la main (API REST de Supabase) : aucune bibliothèque externe à charger.
(function () {
  'use strict';
  var C = window.DX_SUPABASE || {};
  var KEY = 'dx_sb_session_v1';
  var base = String(C.url || '').trim().replace(/\/+$/, '');
  function configured() {
    return (/^https:\/\/[a-z0-9.-]+$/i.test(base) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(base)) && !!C.anonKey;
  }
  function now() { return Math.floor(Date.now() / 1000); }
  function redirectUrl() { return location.origin + location.pathname.replace(/[^/]*$/, '') + 'compte.html'; }

  // ---------- Session (stockée sur l'appareil) ----------
  function readSession() { try { var s = JSON.parse(localStorage.getItem(KEY) || 'null'); return s && s.access_token && s.refresh_token ? s : null; } catch (e) { return null; } }
  function writeSession(s) { try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY); } catch (e) { } }
  function fromTokens(j, prev) {
    var exp = j.expires_at ? Number(j.expires_at) : now() + (Number(j.expires_in) || 3600);
    return { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: exp, user: j.user || (prev && prev.user) || null };
  }

  // ---------- Messages d'erreur en français ----------
  var MSG = {
    invalid_credentials: 'E-mail ou mot de passe incorrect.',
    email_not_confirmed: "Adresse e-mail pas encore confirmée : cliquez sur le lien reçu par e-mail (pensez aux courriers indésirables).",
    user_already_exists: 'Cette adresse a déjà un compte. Connectez-vous.',
    email_exists: 'Cette adresse a déjà un compte. Connectez-vous.',
    weak_password: 'Mot de passe trop faible : 10 caractères minimum, évitez les mots de passe courants.',
    over_email_send_rate_limit: 'Trop de demandes d\'e-mail. Réessayez dans quelques minutes.',
    over_request_rate_limit: 'Trop de tentatives. Réessayez dans quelques minutes.',
    signup_disabled: 'Les inscriptions sont fermées pour le moment.',
    email_address_invalid: 'Adresse e-mail invalide.',
    validation_failed: 'Adresse e-mail ou mot de passe invalide.',
    same_password: 'Choisissez un mot de passe différent de l\'ancien.',
    session_not_found: 'Session expirée, reconnectez-vous.',
    refresh_token_not_found: 'Session expirée, reconnectez-vous.',
    bad_jwt: 'Session expirée, reconnectez-vous.',
    user_banned: 'Ce compte est suspendu.'
  };
  function errorText(r) {
    var b = (r && r.body) || {}, code = b.error_code || b.code;
    if (typeof code === 'string' && MSG[code]) return MSG[code];
    var m = String(b.msg || b.message || b.error_description || '').toLowerCase();
    if (/invalid login credentials/.test(m)) return MSG.invalid_credentials;
    if (/email not confirmed/.test(m)) return MSG.email_not_confirmed;
    if (/already registered/.test(m)) return MSG.user_already_exists;
    if (/rate limit/.test(m)) return MSG.over_email_send_rate_limit;
    if (r && r.status === 0) return 'Service injoignable, vérifiez votre connexion et réessayez.';
    return 'Une erreur est survenue, réessayez.';
  }

  // ---------- Requêtes ----------
  function request(path, opt) {
    opt = opt || {};
    var h = { apikey: C.anonKey, 'Content-Type': 'application/json' };
    if (opt.token) h.Authorization = 'Bearer ' + opt.token;
    if (opt.headers) Object.keys(opt.headers).forEach(function (k) { h[k] = opt.headers[k]; });
    return fetch(base + path, { method: opt.method || 'GET', headers: h, body: opt.body === undefined ? undefined : JSON.stringify(opt.body), cache: 'no-store' })
      .then(function (r) {
        return r.text().then(function (t) {
          var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
          return { ok: r.ok, status: r.status, body: j };
        });
      })
      .catch(function () { return { ok: false, status: 0, body: null }; });
  }

  // ---------- Compte ----------
  function signUp(email, password, meta) {
    return request('/auth/v1/signup?redirect_to=' + encodeURIComponent(redirectUrl()), { method: 'POST', body: { email: email, password: password, data: meta || {} } }).then(function (r) {
      if (!r.ok) return { ok: false, error: errorText(r), status: r.status };
      var b = r.body || {};
      if (b.access_token) { writeSession(fromTokens(b)); return { ok: true, session: true }; }          // confirmation d'e-mail désactivée côté Supabase
      return { ok: true, confirm: true };                                                                  // e-mail de confirmation envoyé (ou adresse déjà connue : même réponse, par discrétion)
    });
  }
  function signIn(email, password) {
    return request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: email, password: password } }).then(function (r) {
      if (!r.ok || !r.body || !r.body.access_token) return { ok: false, error: errorText(r), status: r.status, code: r.body && (r.body.error_code || r.body.code) };
      writeSession(fromTokens(r.body)); return { ok: true };
    });
  }
  var refreshing = null;
  function refresh() {
    if (refreshing) return refreshing;
    var s = readSession(); if (!s) return Promise.resolve(false);
    refreshing = request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh_token } }).then(function (r) {
      refreshing = null;
      if (r.ok && r.body && r.body.access_token) { writeSession(fromTokens(r.body, s)); return true; }
      if (r.status === 400 || r.status === 401 || r.status === 403) writeSession(null);                    // session révoquée : on la supprime ; une panne réseau, elle, la conserve
      return false;
    });
    return refreshing;
  }
  function getAccessToken() {
    var s = readSession(); if (!s) return Promise.resolve(null);
    if (s.expires_at - now() > 60) return Promise.resolve(s.access_token);
    return refresh().then(function (ok) { var n = readSession(); return ok && n ? n.access_token : (n && n.expires_at > now() ? n.access_token : null); });
  }
  function authed(path, opt) {
    return getAccessToken().then(function (t) {
      if (!t) return { ok: false, status: 401, body: { error_code: 'session_not_found' } };
      opt = opt || {}; opt.token = t; return request(path, opt);
    });
  }
  function recover(email) { return request('/auth/v1/recover?redirect_to=' + encodeURIComponent(redirectUrl()), { method: 'POST', body: { email: email } }).then(function (r) { return r.ok ? { ok: true } : { ok: false, error: errorText(r), status: r.status }; }); }
  function resend(email) { return request('/auth/v1/resend?redirect_to=' + encodeURIComponent(redirectUrl()), { method: 'POST', body: { type: 'signup', email: email } }).then(function (r) { return r.ok ? { ok: true } : { ok: false, error: errorText(r), status: r.status }; }); }
  function updatePassword(password) { return authed('/auth/v1/user', { method: 'PUT', body: { password: password } }).then(function (r) { return r.ok ? { ok: true } : { ok: false, error: errorText(r), status: r.status }; }); }
  function signOut() {
    var s = readSession(); writeSession(null);
    if (!s) return Promise.resolve();
    return request('/auth/v1/logout?scope=local', { method: 'POST', token: s.access_token }).then(function () { });
  }
  function oauthUrl(provider) { return base + '/auth/v1/authorize?provider=' + encodeURIComponent(provider) + '&redirect_to=' + encodeURIComponent(redirectUrl()); }
  function loadUser() {
    return authed('/auth/v1/user').then(function (r) { var s = readSession(); if (r.ok && r.body && s) { s.user = r.body; writeSession(s); } return r.ok ? r.body : null; });
  }
  // Retour d'un lien reçu par e-mail ou d'une connexion Google : les jetons arrivent dans l'adresse (#access_token=...)
  function parseHash() {
    var h = location.hash ? location.hash.slice(1) : '';
    if (!h || !/(access_token|error)=/.test(h)) return Promise.resolve(null);
    var p = new URLSearchParams(h);
    history.replaceState(null, '', location.pathname + location.search);                                    // les jetons quittent la barre d'adresse tout de suite
    if (p.get('error')) return Promise.resolve({ error: p.get('error_description') || p.get('error'), code: p.get('error_code') || '' });
    if (!p.get('access_token') || !p.get('refresh_token')) return Promise.resolve(null);
    writeSession(fromTokens({ access_token: p.get('access_token'), refresh_token: p.get('refresh_token'), expires_in: p.get('expires_in'), expires_at: p.get('expires_at') }));
    return loadUser().then(function () { return { type: p.get('type') || 'login' }; });
  }

  // ---------- Données de l'application (table app_state, protégée par compte) ----------
  function dataFetch(method, body) {
    var s = readSession(); var uid = s && s.user && s.user.id;
    function wrap(ok, status, obj) { return { ok: ok, status: status, json: function () { return Promise.resolve(obj || {}); } }; }
    if (!s) return Promise.resolve(wrap(false, 401, { error: 'Non connecté.' }));
    var ensureUid = uid ? Promise.resolve(uid) : loadUser().then(function (u) { return u && u.id; });
    return ensureUid.then(function (id) {
      if (!id) return wrap(false, 401, { error: 'Non connecté.' });
      if (method === 'GET') {
        return authed('/rest/v1/app_state?select=data,version&limit=1').then(function (r) {
          if (!r.ok) return wrap(false, r.status, {});
          var row = Array.isArray(r.body) ? r.body[0] : null;
          return wrap(true, 200, row ? { data: row.data, version: row.version } : { data: null, version: 0 });
        });
      }
      if (method === 'DELETE') {
        return authed('/rest/v1/app_state?user_id=eq.' + encodeURIComponent(id), { method: 'DELETE' }).then(function (r) { return wrap(r.ok, r.status, {}); });
      }
      var base0 = Number(body && body.baseVersion) || 0, data = body && body.data;
      if (base0 === 0) {
        return authed('/rest/v1/app_state', { method: 'POST', body: { user_id: id, data: data, version: 1 }, headers: { Prefer: 'return=representation' } }).then(function (r) {
          if (r.ok) return wrap(true, 200, { version: 1 });
          return wrap(false, r.status === 409 ? 409 : r.status, {});                                         // une ligne existe déjà : conflit, on relit
        });
      }
      return authed('/rest/v1/app_state?user_id=eq.' + encodeURIComponent(id) + '&version=eq.' + base0, { method: 'PATCH', body: { data: data, version: base0 + 1, updated_at: new Date().toISOString() }, headers: { Prefer: 'return=representation' } }).then(function (r) {
        if (!r.ok) return wrap(false, r.status, {});
        if (Array.isArray(r.body) && r.body.length === 1) return wrap(true, 200, { version: base0 + 1 });
        return wrap(false, 409, {});                                                                         // version modifiée ailleurs
      });
    });
  }
  function deleteAccount() {
    return authed('/rest/v1/rpc/delete_my_account', { method: 'POST', body: {} }).then(function (r) { if (r.ok) writeSession(null); return r.ok ? { ok: true } : { ok: false, error: 'Suppression impossible pour le moment, réessayez.' }; });
  }

  // ---------- Abonnement (table subscriptions, écrite uniquement par le serveur) ----------
  function subscription() {
    return authed('/rest/v1/subscriptions?select=status,trial_end,current_period_end,cancel_at_period_end&limit=1').then(function (r) {
      if (!r.ok) return { error: true };
      return Array.isArray(r.body) && r.body[0] ? r.body[0] : null;
    });
  }
  // Accès autorisé : essai, abonnement actif ou impayé depuis moins de 3 jours après la fin de période
  function hasAccess(row) {
    if (!row || row.error) return false;
    if (['trialing', 'active', 'past_due'].indexOf(row.status) < 0) return false;
    var end = row.current_period_end ? Date.parse(row.current_period_end) : 0;
    return !!end && end + 3 * 864e5 > Date.now();
  }
  function callFunction(name, body) {
    return getAccessToken().then(function (t) {
      if (!t) return { ok: false, status: 401, body: { error: 'Session expirée, reconnectez-vous.' } };
      return fetch(base + '/functions/v1/' + name, { method: 'POST', headers: { apikey: C.anonKey, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}), cache: 'no-store' })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { return { ok: r.ok, status: r.status, body: b }; }); })
        .catch(function () { return { ok: false, status: 0, body: { error: 'Service injoignable, réessayez.' } }; });
    });
  }

  window.DXAuth = {
    configured: configured, google: function () { return configured() && C.google === true; },
    session: readSession, user: function () { var s = readSession(); return s && s.user || null; },
    signUp: signUp, signIn: signIn, signOut: signOut, recover: recover, resend: resend, updatePassword: updatePassword,
    parseHash: parseHash, loadUser: loadUser, oauthUrl: oauthUrl, getAccessToken: getAccessToken, refresh: refresh,
    dataFetch: dataFetch, deleteAccount: deleteAccount, errorText: errorText,
    stripe: function () { return configured() && C.stripe === true; }, subscription: subscription, hasAccess: hasAccess, callFunction: callFunction
  };
})();
