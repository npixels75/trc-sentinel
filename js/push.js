/* Notifications push : reçues même app fermée et écran verrouillé.
   L'appareil s'inscrit auprès du service push de son navigateur (Apple, Google, Mozilla), puis donne
   cette adresse à la base partagée. Quand quelqu'un d'autre signale un problème, en termine un ou crée
   une fermeture, la fonction Supabase « notify » envoie la notification (voir supabase/PUSH.md).
   Sur iPhone : seulement si l'app est installée sur l'écran d'accueil (iOS 16.4 ou plus récent). */
const Push = (() => {
  'use strict';
  // Clé publique VAPID (la clé privée n'est que dans Supabase). La même que dans supabase/functions/notify.
  const PUBLIC_KEY = 'BNQLSAKjYykpzau2HjNZD5VuPUNhSAED_3HXBZCun4YP26or0bojisDQBidBe-t6gL9H4wZXM9KnRXooSvWn3aw';
  const KEY = 'jalon.push';
  const DEFAULTS = { on: false, done: true, critical: true, allNew: false, closure: true };

  const settings = () => {
    try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (_) { return { ...DEFAULTS }; }
  };
  const save = s => localStorage.setItem(KEY, JSON.stringify(s));
  const prefsOf = s => ({ done: s.done, critical: s.critical, allNew: s.allNew, closure: s.closure });

  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  // Ce qui empêche les notifications sur cet appareil, ou '' si tout est possible.
  function blocker() {
    if (!window.isSecureContext || !('serviceWorker' in navigator)) return 'unsupported';
    if (isIOS() && !installed()) return 'install';
    if (!('PushManager' in window) || !('Notification' in window)) return 'unsupported';
    if (Notification.permission === 'denied') return 'denied';
    return '';
  }

  function keyBytes() {
    const b64 = PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - PUBLIC_KEY.length % 4) % 4);
    return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  }
  async function subscription(create) {
    // Sans service worker installé, « ready » n'arrive jamais : la déconnexion resterait bloquée.
    const reg = create ? await navigator.serviceWorker.ready : await navigator.serviceWorker.getRegistration();
    if (!reg) return null;
    const sub = await reg.pushManager.getSubscription();
    if (sub || !create) return sub;
    return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes() });
  }

  // Active (ou met à jour les choix). À appeler depuis un geste de l'utilisateur : le navigateur demande l'autorisation.
  async function enable(choice) {
    const why = blocker();
    if (why) throw Object.assign(new Error(why), { code: why });
    if (Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') {
      throw Object.assign(new Error('denied'), { code: 'denied' });
    }
    const sub = await subscription(true);
    const s = { ...settings(), ...choice, on: true };
    await Sync.rpc('push_subscribe', { sub: sub.toJSON(), prefs: prefsOf(s) });
    save(s);
    return s;
  }

  // Désactive sur cet appareil : la base l'oublie, puis le navigateur aussi.
  async function disable() {
    const s = { ...settings(), on: false };
    save(s);
    const sub = 'serviceWorker' in navigator ? await subscription(false).catch(() => null) : null;
    if (!sub) return s;
    if (Sync.session()) await Sync.rpc('push_unsubscribe', { endpoint_: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
    return s;
  }

  // Au démarrage : l'adresse d'envoi peut changer (le navigateur la renouvelle) ; on la redonne à la base.
  async function refresh() {
    const s = settings();
    if (!s.on || !Sync.session() || blocker() || Notification.permission !== 'granted') return;
    const sub = await subscription(true);
    await Sync.rpc('push_subscribe', { sub: sub.toJSON(), prefs: prefsOf(s) });
  }

  return { settings, blocker, enable, disable, refresh, isIOS };
})();
