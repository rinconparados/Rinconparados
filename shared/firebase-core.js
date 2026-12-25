const RPD_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDDS5fI1VZbzrYF7QV0u4Tra1BKZ7NYOlI",
  authDomain: "rinconparados.firebaseapp.com",
  projectId: "rinconparados",
  storageBucket: "rinconparados.firebasestorage.app",
  messagingSenderId: "627009376841",
  appId: "1:627009376841:web:0512d5d7681b6458ac2598"
};

if (!firebase.apps.length) {
  firebase.initializeApp(RPD_FIREBASE_CONFIG);
}

window.RPD = {
  auth: firebase.auth(),
  db: firebase.firestore(),
  currentUser: null,
  profile: null,
  roomKey: 'rinconparados_room',
  getRoom() {
    return localStorage.getItem(this.roomKey) || '';
  },
  setRoom(code) {
    const clean = (code || '').trim().toLowerCase().replace(/[^a-z0-9-_]/g, '');
    if (clean) localStorage.setItem(this.roomKey, clean);
    else localStorage.removeItem(this.roomKey);
    return clean;
  },
  // Hora actual en Colombia (UTC-5) sin depender del reloj del celular
  getColombiaNow() {
    const now = new Date();
    const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
    return new Date(utcMs - 5 * 3600000);
  },
  // ID de semana ISO-8601 en hora Colombia (corta lunes 00:00 COL)
  getWeekId() {
    const d = this.getColombiaNow();
    const temp = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dayNum = temp.getUTCDay() || 7;
    temp.setUTCDate(temp.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(temp.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((temp - yearStart) / 86400000) + 1) / 7);
    return `${temp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  },
  // Cuánto falta exactamente para el próximo lunes 00:00 hora Colombia
  getNextResetCountdown() {
    const col = this.getColombiaNow();
    const day = col.getDay(); // 0=dom, 1=lun ... 6=sáb
    const daysUntilMonday = day === 0 ? 1 : (8 - day);
    const nextReset = new Date(col);
    nextReset.setDate(col.getDate() + daysUntilMonday);
    nextReset.setHours(0, 0, 0, 0);

    const diffMs = Math.max(0, nextReset.getTime() - col.getTime());
    const d = Math.floor(diffMs / 86400000);
    const h = Math.floor((diffMs % 86400000) / 3600000);
    const m = Math.floor((diffMs % 3600000) / 60000);
    const s = Math.floor((diffMs % 60000) / 1000);
    return {
      d, h, m, s,
      text: `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`
    };
  },
  cleanUsername(u) {
    return (u || '').trim().toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_]/g, '');
  },
  pairId(uidA, uidB) {
    return [uidA, uidB].sort().join('__');
  },
  async ensureProfile(user) {
    const ref = this.db.collection('profiles').doc(user.uid);
    const snap = await ref.get();
    if (snap.exists) {
      this.profile = snap.data();
      return this.profile;
    }
    return null;
  },
  async saveProfile(user, displayName, rawUsername) {
    const username = this.cleanUsername(rawUsername);
    if (!username || username.length < 3) throw new Error('El usuario debe tener al menos 3 letras o números.');
    const name = (displayName || '').trim().slice(0, 24);
    if (!name) throw new Error('Escribe un nombre breve.');

    const uRef = this.db.collection('usernames').doc(username);
    const uSnap = await uRef.get();
    if (uSnap.exists && uSnap.data().uid !== user.uid) {
      throw new Error(`El usuario @${username} ya está en uso. Elige otro.`);
    }

    const oldUsername = this.profile?.username;
    if (oldUsername && oldUsername !== username) {
      await this.db.collection('usernames').doc(oldUsername).delete().catch(() => {});
    }

    const data = {
      uid: user.uid,
      email: user.email || '',
      photoURL: user.photoURL || '',
      displayName: name,
      username,
      friends: this.profile?.friends || [],
      stats: this.profile?.stats || { playMinutes: 0, gamesPlayed: 0, soloPoints: 0, pairPoints: 0 },
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };

    await uRef.set({ uid: user.uid, username, displayName: name });
    await this.db.collection('profiles').doc(user.uid).set(data, { merge: true });
    this.profile = data;
    return data;
  },
  async addFriendByUsername(rawUsername) {
    if (!this.currentUser || !this.profile) throw new Error('Inicia sesión y crea tu @usuario primero.');
    const target = this.cleanUsername(rawUsername);
    if (!target) throw new Error('Escribe un @usuario válido.');
    if (target === this.profile.username) throw new Error('No puedes agregarte a ti mismo.');

    const uSnap = await this.db.collection('usernames').doc(target).get();
    if (!uSnap.exists) throw new Error(`No encontramos a @${target}.`);

    const fData = uSnap.data();
    const friends = Array.isArray(this.profile.friends) ? [...this.profile.friends] : [];
    if (friends.some(f => f.uid === fData.uid)) throw new Error(`@${target} ya está en tu lista.`);

    friends.push({ uid: fData.uid, username: fData.username, displayName: fData.displayName });
    await this.db.collection('profiles').doc(this.currentUser.uid).update({ friends });
    this.profile.friends = friends;
    return fData;
  },
  async getWeeklyRanking(limit = 10) {
    const weekId = this.getWeekId();
    const snap = await this.db.collection('ranking').doc(weekId).collection('players')
      .orderBy('points', 'desc').limit(limit).get();
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  },
  toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.style.display = 'block';
    clearTimeout(this._t);
    this._t = setTimeout(() => { el.style.display = 'none'; }, 2600);
  }
};
