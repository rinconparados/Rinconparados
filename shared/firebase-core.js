// Reemplaza estos valores por los de tu firebaseConfig actual si son diferentes
const firebaseConfig = window.RPD_FIREBASE_CONFIG || {
  apiKey: "TU_API_KEY",
  authDomain: "TU_PROYECTO.firebaseapp.com",
  projectId: "TU_PROYECTO",
  storageBucket: "TU_PROYECTO.appspot.com",
  messagingSenderId: "TU_SENDER_ID",
  appId: "TU_APP_ID"
};

if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}

window.RPD = {
  auth: firebase.auth(),
  db: firebase.firestore(),
  currentUser: null,
  profile: null,

  // Constante de expiración: 15 minutos en milisegundos
  MATCH_TTL_MS: 15 * 60 * 1000,

  toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(window._rpdToastTimer);
    window._rpdToastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  },

  pairId(uid1, uid2) {
    return [uid1, uid2].sort().join('_');
  },

  getMatchId(game, uid1, uid2) {
    return `${game}_${this.pairId(uid1, uid2)}`;
  },

  getWeekId() {
    const now = new Date();
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  },

  getNextResetCountdown() {
    const now = new Date();
    const colNow = new Date(now.toLocaleString('en-US', { timeZone: 'America/Bogota' }));
    const nextMonday = new Date(colNow);
    const day = colNow.getDay();
    const daysUntilMonday = day === 0 ? 1 : (8 - day);
    nextMonday.setDate(colNow.getDate() + daysUntilMonday);
    nextMonday.setHours(0, 0, 0, 0);

    const diff = Math.max(0, nextMonday - colNow);
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff % 86400000) / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    return `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  },

  // Verifica si una partida ya superó los 15 minutos desde la última jugada
  isMatchExpired(matchData) {
    if (!matchData) return true;
    const now = Date.now();
    const updatedMs = matchData.updatedAtMs || (matchData.updatedAt?.toMillis ? matchData.updatedAt.toMillis() : 0);
    if (!updatedMs) return false;
    return (now - updatedMs) > this.MATCH_TTL_MS;
  },

  getRemainingMinutes(matchData) {
    const updatedMs = matchData.updatedAtMs || (matchData.updatedAt?.toMillis ? matchData.updatedAt.toMillis() : Date.now());
    const expiresAt = updatedMs + this.MATCH_TTL_MS;
    const rem = Math.max(0, expiresAt - Date.now());
    return Math.ceil(rem / 60000);
  },

  // Guarda el progreso de cualquier juego en active_matches
  async saveMatchState({ game, gameName, friendUid, friendName, friendUsername, state = {}, score = 0, label = '' }) {
    if (!this.currentUser || !friendUid) return null;
    const myUid = this.currentUser.uid;
    const matchId = this.getMatchId(game, myUid, friendUid);
    const nowMs = Date.now();

    const myName = (this.profile && (this.profile.displayName || this.profile.username)) || this.currentUser.displayName || 'Jugador';
    const myUsername = (this.profile && this.profile.username) || 'usuario';

    const payload = {
      matchId,
      game,
      gameName: gameName || game,
      participants: [myUid, friendUid].sort(),
      players: {
        [myUid]: { uid: myUid, displayName: myName, username: myUsername },
        [friendUid]: { uid: friendUid, displayName: friendName || 'Amigo', username: friendUsername || 'amigo' }
      },
      score: Number(score || 0),
      label: label || '',
      state,
      updatedBy: myUid,
      updatedAtMs: nowMs,
      expiresAtMs: nowMs + this.MATCH_TTL_MS,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };

    try {
      await this.db.collection('active_matches').doc(matchId).set(payload, { merge: true });
      return payload;
    } catch (e) {
      console.error('Error guardando estado de partida:', e);
      return null;
    }
  },

  // Carga el estado guardado. Si pasaron más de 15 minutos, lo borra y devuelve null (inicia de cero).
  async loadMatchState(game, friendUid) {
    if (!this.currentUser || !friendUid) return null;
    const matchId = this.getMatchId(game, this.currentUser.uid, friendUid);
    try {
      const ref = this.db.collection('active_matches').doc(matchId);
      const snap = await ref.get();
      if (!snap.exists) return null;
      const data = snap.data();
      if (this.isMatchExpired(data)) {
        await ref.delete().catch(() => {});
        return null;
      }
      return data;
    } catch (e) {
      console.error('Error cargando estado de partida:', e);
      return null;
    }
  },

  // Elimina/reinicia una partida activa
  async clearMatchState(game, friendUid) {
    if (!this.currentUser || !friendUid) return;
    const matchId = this.getMatchId(game, this.currentUser.uid, friendUid);
    try {
      await this.db.collection('active_matches').doc(matchId).delete();
    } catch (e) {
      console.error('Error eliminando partida:', e);
    }
  }
};
