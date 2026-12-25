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

window.RPD = {
  auth: firebase.auth(),
  db: firebase.firestore(),
  currentUser: null,
  profile: null,
  _authResolved: false,
  _authPromise: null,

  // Constante de expiración: 15 minutos en milisegundos
  MATCH_TTL_MS: 15 * 60 * 1000,

  // Persiste la sesión entre páginas HTML (index -> juegos)
  initPersistence() {
    try {
      this.auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(() => {});
    } catch (e) {}
  },

  // Promesa que ESPERA a que Firebase recupere la sesión antes de verificar si hay usuario
  waitForAuth() {
    if (this._authPromise) return this._authPromise;
    this._authPromise = new Promise((resolve) => {
      const unsub = this.auth.onAuthStateChanged(async (user) => {
        this.currentUser = user || null;
        if (user) {
          try {
            const snap = await this.db.collection('profiles').doc(user.uid).get();
            if (snap.exists) {
              this.profile = snap.data();
            }
          } catch (e) {
            console.warn('No se pudo cargar el perfil aún:', e);
          }
        } else {
          this.profile = null;
        }
        this._authResolved = true;
        unsub();
        resolve(this.currentUser);
      });
    });
    return this._authPromise;
  },

  // Úsalo en los juegos antes de exigir login: await RPD.requireAuth()
  async requireAuth() {
    const user = await this.waitForAuth();
    return user;
  },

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
    const user = await this.waitForAuth();
    if (!user || !friendUid) return null;
    const myUid = user.uid;
    const matchId = this.getMatchId(game, myUid, friendUid);
    const nowMs = Date.now();

    const myName = (this.profile && (this.profile.displayName || this.profile.username)) || user.displayName || 'Jugador';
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

  // Carga el estado guardado (espera auth automáticamente)
  async loadMatchState(game, friendUid) {
    const user = await this.waitForAuth();
    if (!user || !friendUid) return null;
    const matchId = this.getMatchId(game, user.uid, friendUid);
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

  // Escucha en tiempo real TODAS tus partidas en pareja activas
  listenActiveMatches(callback) {
    this.waitForAuth().then((user) => {
      if (!user) {
        callback([]);
        return;
      }
      this.db.collection('active_matches')
        .where('participants', 'array-contains', user.uid)
        .onSnapshot((snap) => {
          const list = [];
          snap.forEach((doc) => {
            const data = doc.data();
            if (!this.isMatchExpired(data)) {
              list.push({ id: doc.id, ...data });
            } else {
              doc.ref.delete().catch(() => {});
            }
          });
          list.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
          callback(list);
        }, (err) => {
          console.error('Error escuchando partidas activas:', err);
          callback([]);
        });
    });
  },

  async clearMatchState(game, friendUid) {
    const user = await this.waitForAuth();
    if (!user || !friendUid) return;
    const matchId = this.getMatchId(game, user.uid, friendUid);
    try {
      await this.db.collection('active_matches').doc(matchId).delete();
    } catch (e) {
      console.error('Error eliminando partida:', e);
    }
  }
};

// Inicia persistencia y detección de sesión desde el primer milisegundo
window.RPD.initPersistence();
window.RPD.waitForAuth();
