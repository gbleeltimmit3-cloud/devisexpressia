// Configuration de la connexion Supabase (comptes et sauvegarde des données par compte).
// La clé ci-dessous est la clé « publishable » (publique par conception) : elle peut apparaître dans le site.
// Ne mettez JAMAIS une clé « secret » ou « service_role » dans ce fichier.
window.DX_SUPABASE = {
  url: 'https://wlttujtouoaycwqsjsvk.supabase.co',
  anonKey: 'sb_publishable_0dFMpcphF7myu4WBkBGcOA_Ubq4K5w-',
  google: false,      // mettre true après avoir activé « Google » dans Authentication > Providers
  stripe: true        // mettre false pour désactiver l'abonnement ; true quand le paiement Stripe est prêt (voir supabase/STRIPE_LISEZMOI.md) : l'accès devient réservé aux abonnés et aux essais
};
