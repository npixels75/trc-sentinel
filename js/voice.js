/* Notes vocales : enregistrement au micro et lecture. Rien n'est envoyé d'ici : la note est un fichier
   comme une photo, rangé dans le même magasin (kind: 'audio') et synchronisé par js/sync.js. */
const Voice = (() => {
  'use strict';
  const MAX = 120; // secondes
  // AAC d'abord : c'est le seul format lu partout, y compris par les iPhone plus anciens.
  const TYPES = [['audio/mp4;codecs=mp4a.40.2', 96000], ['audio/webm;codecs=opus', 32000], ['audio/mp4', 96000]];

  const supported = () => !!navigator.mediaDevices?.getUserMedia && 'MediaRecorder' in window;
  let current = null; // enregistrement en cours
  let player = null;  // lecture en cours

  function explain(err) {
    if (err.name === 'NotAllowedError' || err.name === 'SecurityError') {
      return new Error('Micro refusé. Autorisez-le pour ce site dans les réglages du navigateur, puis réessayez.');
    }
    if (err.name === 'NotFoundError') return new Error('Aucun micro trouvé sur cet appareil.');
    if (err.name === 'NotReadableError') return new Error('Le micro est utilisé par une autre application.');
    return new Error('Enregistrement impossible : ' + (err.message || err.name));
  }

  // Démarre. onTick(secondes) est appelé plusieurs fois par seconde ; s'il renvoie false, on abandonne.
  // Renvoie { done } : promesse de { blob, dur }, ou de null si l'enregistrement est abandonné ou vide.
  async function record(onTick) {
    if (current) throw new Error('Un enregistrement est déjà en cours.');
    stop();
    const rec = current = { cancelled: false };
    let stream;
    const free = () => {
      clearInterval(rec.timer);
      stream?.getTracks().forEach(t => t.stop());
      rec.lock?.release().catch(() => {});
      document.removeEventListener('visibilitychange', hidden);
      if (current === rec) current = null;
    };
    // En arrière-plan, le téléphone coupe le micro : on garde ce qui est déjà enregistré.
    const hidden = () => { if (document.visibilityState === 'hidden') finish(); };
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
      if (rec.cancelled) { free(); return { done: Promise.resolve(null) }; }
      const [type, rate] = TYPES.find(([t]) => MediaRecorder.isTypeSupported(t)) || [];
      rec.recorder = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: rate } : {});
      const chunks = [];
      rec.recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      const started = performance.now();
      const seconds = () => (performance.now() - started) / 1000;
      const done = new Promise((resolve, reject) => {
        rec.recorder.onstop = () => {
          const dur = Math.min(MAX, Math.round((rec.dur ?? seconds()) * 10) / 10);
          const mime = (chunks[0]?.type || rec.recorder.mimeType || type || 'audio/mp4').split(';')[0];
          free();
          const blob = new Blob(chunks, { type: mime });
          resolve(rec.cancelled || dur < .5 || !blob.size ? null : { blob, dur });
        };
        rec.recorder.onerror = e => { free(); reject(explain(e.error || {})); };
      });
      rec.finish = () => {
        if (rec.recorder.state === 'inactive') return;
        rec.dur = seconds();
        rec.recorder.stop();
      };
      rec.recorder.start();
      stream.getTracks().forEach(t => t.addEventListener('ended', rec.finish)); // appel entrant, micro débranché
      document.addEventListener('visibilitychange', hidden);
      // L'écran qui se verrouille couperait l'enregistrement.
      navigator.wakeLock?.request('screen').then(l => { if (current === rec) rec.lock = l; else l.release(); }).catch(() => {});
      rec.timer = setInterval(() => {
        const s = seconds();
        if (onTick(s) === false) cancel(); else if (s >= MAX) rec.finish();
      }, 200);
      return { done };
    } catch (err) {
      free();
      throw explain(err);
    }
  }
  function finish() {
    if (current?.finish) current.finish();
    else if (current) current.cancelled = true; // autorisation du micro encore en attente
  }
  function cancel() {
    if (!current) return;
    current.cancelled = true;
    finish();
  }

  // Lecture d'une note à la fois. onState(avancement de 0 à 1, ou null à la fin).
  function play(id, url, dur, onState, onError) {
    stop();
    const audio = new Audio(url);
    const me = player = { id, audio, onState };
    const end = () => { if (player === me) { player = null; onState(null); } };
    audio.ontimeupdate = () => { if (player === me) onState(dur ? Math.min(1, audio.currentTime / dur) : 0); };
    audio.onended = end;
    const fail = () => { if (player === me) { end(); onError(); } };
    audio.onerror = fail;
    onState(0);
    audio.play().catch(err => { if (err.name !== 'AbortError') fail(); });
  }
  function stop() {
    if (!player) return;
    const p = player;
    player = null;
    p.audio.pause();
    p.onState(null);
  }

  return { MAX, supported, record, finish, cancel, play, stop, playing: () => player?.id || null };
})();
