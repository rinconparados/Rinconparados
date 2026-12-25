// shared/firebase-core.js
const firebaseConfig = {
  apiKey: "AIzaSyDDS5fI1VZbzrYF7QV0u4Tra1BKZ7NYOlI",
  authDomain: "rinconparados.firebaseapp.com",
  projectId: "rinconparados",
  storageBucket: "rinconparados.firebasestorage.app",
  messagingSenderId: "627009376841",
  appId: "1:627009376841:web:0512d5d7681b6458ac2598"
};

if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}

const RPD = {
  auth: firebase.auth(),
  db: firebase.firestore(),
  currentUser: null,
  profile: null,
  roomKey: 'rinconparados_room',

  getRoom() {
    try {
      return localStorage.getItem(this.roomKey) || '';
    } catch (e) {
      return '';
    }
  },

  setRoom(code) {
    const clean = String(code || '').trim().toLowerCase().replace(/[^a-z0-9-_]/g, '');
    try {
      if (clean) localStorage.setItem(this.roomKey, clean);
      else localStorage.removeItem(this.roomKey);
    } catch (e) {}
    return clean;
  },

  // ID único y determinístico para la sala de dos amigos (orden alfabético)
  pairId(uid1, uid2) {
    return [uid1, uid2].sort().join('_');
  },

  toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  },

  formatPoints(n) {
    return Number(n || 0).toLocaleString('es-CO');
  },

  formatCompact(n) {
    const num = Number(n || 0);
    if (num >= 1000000) return (num / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (num >= 100000) return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
    return num.toLocaleString('es-CO');
  },

  // Calcula el ID de la semana en hora oficial de Colombia (UTC-5)
  getWeekId() {
    const nowCol = new Date(Date.now() - 5 * 3600 * 1000);
    const d = new Date(Date.UTC(nowCol.getUTCFullYear(), nowCol.getUTCMonth(), nowCol.getUTCDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  },

  // Cuenta regresiva hasta el próximo lunes 00:00 (UTC-5)
  getNextResetCountdown() {
    const nowCol = new Date(Date.now() - 5 * 3600 * 1000);
    const day = nowCol.getUTCDay();
    const daysToMon = day === 0 ? 1 : (8 - day);
    const nextMon = new Date(Date.UTC(
      nowCol.getUTCFullYear(),
      nowCol.getUTCMonth(),
      nowCol.getUTCDate() + daysToMon,
      0, 0, 0
    ));
    const diff = Math.max(0, nextMon - nowCol);
    const days = Math.floor(diff / 86400000);
    const hours = Math.floor((diff % 86400000) / 3600000);
    const minutes = Math.floor((diff % 3600000) / 60000);
    const seconds = Math.floor((diff % 60000) / 1000);
    const pad = n => String(n).padStart(2, '0');
    return `${days}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
  },

  async ensureProfile(user) {
    if (!user) {
      this.profile = null;
      return null;
    }
    const ref = this.db.collection('profiles').doc(user.uid);
    const snap = await ref.get();
    if (snap.exists) {
      this.profile = snap.data();
      return this.profile;
    }
    this.profile = null;
    return null;
  },

  // Registra puntos en el perfil, en el ranking semanal y deja ticket en match_logs
  async addPoints({ game, mode = 'solo', points = 0, meta = {} }) {
    if (!this.currentUser || !this.profile || !points) return;
    const uid = this.currentUser.uid;
    const mult = mode === 'pair' ? 3 : 1;
    const finalPoints = Math.round(points * mult);
    const weekId = this.getWeekId();

    const batch = this.db.batch();

    // 1. Perfil del usuario
    const pRef = this.db.collection('profiles').doc(uid);
    batch.set(pRef, {
      stats: {
        gamesPlayed: firebase.firestore.FieldValue.increment(1),
        [mode === 'pair' ? 'pairPoints' : 'soloPoints']: firebase.firestore.FieldValue.increment(finalPoints)
      },
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    // 2. Ranking semanal
    const rRef = this.db.collection('ranking').doc(weekId).collection('players').doc(uid);
    batch.set(rRef, {
      uid,
      username: this.profile.username || 'usuario',
      displayName: this.profile.displayName || 'Jugador',
      points: firebase.firestore.FieldValue.increment(finalPoints),
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    // 3. Log de auditoría de la partida
    const logRef = this.db.collection('match_logs').doc();
    batch.set(logRef, {
      uid,
      username: this.profile.username || 'usuario',
      game,
      mode,
      basePoints: points,
      multiplier: mult,
      finalPoints,
      weekId,
      meta,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });

    await batch.commit();
    return finalPoints;
  }
};

window.RPD = RPD;
