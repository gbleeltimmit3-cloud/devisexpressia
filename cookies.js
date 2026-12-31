/* Bandeau de consentement : « Tout refuser » aussi visible que « Tout accepter », rien de coché d'avance,
   aucun traceur facultatif déposé avant le clic, et un lien « Gérer mes cookies » pour changer d'avis à tout moment.
   Aujourd'hui l'application n'utilise AUCUN cookie publicitaire ni de mesure d'audience : seuls des stockages indispensables
   (cookie de connexion, préférences et données de l'application). Tout futur outil facultatif doit être chargé via
   window.dxConsent.onChange / dxConsent.allowed('mesure') et jamais avant le consentement. */
(function () {
  'use strict';
  var KEY = 'dx_cookie_choice', MONTHS = 6, CATS = { mesure: 'Mesure d\'audience (non utilisée aujourd\'hui)', pub: 'Publicité (non utilisée, jamais)' };
  var listeners = [];
  function read() { try { var v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v && v.at && Date.now() - v.at < MONTHS * 30 * 864e5) return v; } catch (e) { } return null; }
  function write(c) { var v = { at: Date.now(), mesure: !!c.mesure, pub: !!c.pub }; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { } listeners.forEach(function (f) { try { f(v); } catch (e) { } }); return v; }
  window.dxConsent = { get: read, allowed: function (cat) { var v = read(); return !!(v && v[cat]); }, onChange: function (f) { listeners.push(f); }, open: open };
  var box;
  function close() { if (box) { box.remove(); box = null; } }
  function open() {
    close();
    var cur = read() || {};
    box = document.createElement('div');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'false'); box.setAttribute('aria-labelledby', 'dxc-t');
    box.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;max-width:640px;margin:0 auto;z-index:2147483000;background:#0b1730;color:#f8fafc;border:1px solid rgba(255,255,255,.35);border-radius:18px;padding:16px;box-shadow:0 12px 40px rgba(0,0,0,.6);font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
    var btn = 'flex:1 1 140px;min-height:44px;padding:10px 16px;border-radius:999px;border:2px solid #f8fafc;background:#f8fafc;color:#0b1730;font:600 14px system-ui,sans-serif;cursor:pointer';
    box.innerHTML = '<p id="dxc-t" style="margin:0 0 6px;font-weight:700;font-size:15px">Vos choix sur les cookies</p>' +
      '<p style="margin:0 0 10px">Nous n\'utilisons que les cookies et stockages <b>indispensables</b> (connexion, enregistrement de vos devis). <b>Aucun cookie publicitaire</b>, aucun traceur déposé avant votre choix. Détails dans la <a href="confidentialite.html#cookies" style="color:#7dd3fc">politique de confidentialité</a>.</p>' +
      '<div id="dxc-opts" style="display:none;margin:0 0 10px"><label style="display:flex;gap:8px;align-items:center;margin:4px 0"><input type="checkbox" checked disabled> Indispensables (toujours actifs)</label>' +
      '<label style="display:flex;gap:8px;align-items:center;margin:4px 0"><input type="checkbox" id="dxc-mesure"' + (cur.mesure ? ' checked' : '') + '> ' + CATS.mesure + '</label>' +
      '<label style="display:flex;gap:8px;align-items:center;margin:4px 0"><input type="checkbox" id="dxc-pub"' + (cur.pub ? ' checked' : '') + '> ' + CATS.pub + '</label></div>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap"><button type="button" id="dxc-no" style="' + btn + '">Tout refuser</button>' +
      '<button type="button" id="dxc-cfg" style="' + btn.replace('background:#f8fafc;color:#0b1730', 'background:transparent;color:#f8fafc') + '">Personnaliser</button>' +
      '<button type="button" id="dxc-yes" style="' + btn + '">Tout accepter</button></div>';
    document.body.appendChild(box);
    var q = function (id) { return box.querySelector('#' + id); };
    q('dxc-no').onclick = function () { write({}); close(); };
    q('dxc-yes').onclick = function () { write({ mesure: true, pub: true }); close(); };
    q('dxc-cfg').onclick = function () { var o = q('dxc-opts'), on = o.style.display === 'none'; o.style.display = on ? 'block' : 'none'; this.textContent = on ? 'Enregistrer mes choix' : 'Personnaliser'; if (!on) { write({ mesure: q('dxc-mesure').checked, pub: q('dxc-pub').checked }); close(); } };
    q('dxc-no').focus();
  }
  function init() {
    if (!read()) open();
    document.addEventListener('click', function (e) { var t = e.target.closest && e.target.closest('[data-cookie-settings]'); if (t) { e.preventDefault(); open(); } });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
