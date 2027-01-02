// KEW 단어카드 기록 저장소.
// 모든 기록 읽기/쓰기는 이 파일을 거칩니다.
// 기록은 먼저 이 기기 안의 브라우저 저장소(localStorage)에 저장합니다(오프라인에서도 동작).
// 외부 주소로는 아무것도 요청하지 않습니다.
// Netlify(*.netlify.app)나 netlify dev(localhost)에서는 그다음 같은 사이트의 /api/records 와 자동으로 맞춥니다.
// GitHub Pages(*.github.io)에서는 이 기기 안에만 저장하고, /api 요청이나 가족 코드 묻기를 하지 않습니다.
// 다른 외부 주소로는 요청하지 않습니다.
// 저장소를 쓸 수 없으면 메모리에만 저장하고, 화면에 안내를 보여 줍니다.
(function () {
  const DEFAULT_LEARNER = "세연";

  // ---------- 저장소: localStorage, 안 되면 메모리 ----------
  const memory = {};
  let storageOK = true;
  const memStore = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(memory, k) ? memory[k] : null),
    setItem: (k, v) => { memory[k] = String(v); },
    removeItem: (k) => { delete memory[k]; },
    key: (i) => Object.keys(memory)[i] || null,
    get length() { return Object.keys(memory).length; }
  };
  function fallback() {
    if (!storageOK) return;
    // 이미 저장된 내용이 있으면 메모리로 옮겨서 이번 사용 동안은 이어서 씁니다.
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && memStore.getItem(k) == null) memStore.setItem(k, localStorage.getItem(k));
      }
    } catch (e) {}
    storageOK = false;
    showNotice();
  }
  try {
    const t = "__kew_test__";
    localStorage.setItem(t, "1");
    if (localStorage.getItem(t) !== "1") throw new Error("storage");
    localStorage.removeItem(t);
  } catch (e) {
    storageOK = false;
  }
  const store = {
    getItem(k) {
      if (!storageOK) return memStore.getItem(k);
      try { return localStorage.getItem(k); } catch (e) { fallback(); return memStore.getItem(k); }
    },
    setItem(k, v) {
      memStore.setItem(k, v);
      if (!storageOK) return;
      try { localStorage.setItem(k, v); } catch (e) { fallback(); }
    },
    removeItem(k) {
      memStore.removeItem(k);
      if (!storageOK) return;
      try { localStorage.removeItem(k); } catch (e) { fallback(); }
    },
    keys() {
      if (!storageOK) return Object.keys(memory);
      try {
        const out = [];
        for (let i = 0; i < localStorage.length; i++) out.push(localStorage.key(i));
        return out;
      } catch (e) { fallback(); return Object.keys(memory); }
    }
  };
  function showNotice() {
    const put = () => {
      if (document.getElementById("kewStorageNotice")) return;
      const d = document.createElement("div");
      d.id = "kewStorageNotice";
      d.className = "storage-notice";
      d.setAttribute("role", "status");
      d.textContent = "이 기기에서는 기록이 저장되지 않아요";
      document.body.insertBefore(d, document.body.firstChild);
    };
    if (document.body) put();
    else document.addEventListener("DOMContentLoaded", put);
  }

  const BLOB_KEY = "kew-cards-records-v2";
  const LEARNER_KEY = "kew-cards-learner";
  const CARD_MODES = ["ko2en", "en2en", "en2ko", "readKo2en", "sentence"];

  function now() { return new Date().toISOString(); }
  function learnerName() {
    try { return store.getItem(LEARNER_KEY) || DEFAULT_LEARNER; } catch (e) { return DEFAULT_LEARNER; }
  }

  function emptyBlob() {
    return { version: 2, learner: learnerName(), updatedAt: now(), cards: {}, book: {}, lastCard: {}, rounds: {}, tests: [], passes: {}, selection: null, resets: [] };
  }

  function readBlob() {
    try {
      const raw = store.getItem(BLOB_KEY);
      if (raw) {
        const b = JSON.parse(raw);
        if (b && typeof b === "object") {
          b.cards = b.cards || {};
          b.book = b.book || {};
          b.lastCard = b.lastCard || {};
          b.rounds = b.rounds || {};
          b.tests = b.tests || [];
          b.passes = b.passes || {};
          b.resets = b.resets || [];
          if (!b.learner) b.learner = learnerName();
          return b;
        }
      }
    } catch (e) {}
    return null;
  }

  function writeBlob(b, touch) {
    if (touch !== false) b.updatedAt = now();
    b.learner = b.learner || learnerName();
    try { store.setItem(BLOB_KEY, JSON.stringify(b)); } catch (e) {}
    schedulePush();
  }

  // 예전 버전(단원+모드별 키 "kew-cards-unit21-ko2en")의 기록을 새 형식으로 옮깁니다.
  // 예전 키는 지우지 않습니다.
  function migrate(b) {
    let changed = false;
    const keys = store.keys();
    keys.forEach(k => {
      const m = /^kew-cards-unit([A-Za-z0-9]+)-(ko2en|en2en|en2ko)$/.exec(k || "");
      if (!m) return;
      const unit = m[1], mode = m[2];
      let old = null;
      try { old = JSON.parse(store.getItem(k)); } catch (e) {}
      if (!old || !old.words) return;
      b.cards[unit] = b.cards[unit] || {};
      if (b.cards[unit][mode]) return; // 이미 옮긴 기록은 건드리지 않음
      const words = {};
      Object.keys(old.words).forEach(w => {
        const r = old.words[w] || {};
        words[w] = { weight: r.weight == null ? 1 : r.weight, correct: r.correct || 0, wrong: r.wrong || 0, updatedAt: b.updatedAt || now() };
      });
      b.cards[unit][mode] = { words: words, last: old.last || null, updatedAt: now() };
      changed = true;
    });
    try {
      const sel = store.getItem("kew-cards-selection");
      if (sel && !b.selection) { b.selection = Object.assign(JSON.parse(sel), { updatedAt: now() }); changed = true; }
    } catch (e) {}
    CARD_MODES.forEach(mode => {
      try {
        const v = store.getItem("kew-cards-last-" + mode);
        if (v && !b.lastCard[mode]) { b.lastCard[mode] = { value: v, updatedAt: now() }; changed = true; }
      } catch (e) {}
    });
    return changed;
  }


  // 예전 영어단어→한글뜻 기록에서 읽기 통과 상태를 옮깁니다.
  function migratePasses(b) {
    if (!b || b.passMigrated) return false;
    b.passes = b.passes || {};
    Object.keys(b.cards || {}).forEach(unit => {
      const u = b.cards[unit] && b.cards[unit].en2ko;
      if (!u || !u.words) return;
      Object.keys(u.words).forEach(word => {
        const r = u.words[word] || {};
        const correct = r.correct || 0;
        const w = r.weight == null ? 1 : r.weight;
        // 틀린 적이 없고 2번 이상 맞았거나, 비중이 0.25 이하(마지막 2번 연속 정답)이면 통과
        const passed = correct >= 2 && ((r.wrong || 0) === 0 || w <= 0.25);
        let streak = 0;
        if (passed) streak = 2;
        else if (correct >= 1 && w <= 0.5) streak = 1;
        b.passes[unit] = b.passes[unit] || {};
        if (streak && !b.passes[unit][word]) {
          b.passes[unit][word] = { passed: passed, streak: streak, migrated: true, updatedAt: r.updatedAt || b.updatedAt || new Date().toISOString() };
        }
      });
    });
    b.passMigrated = true;
    return true;
  }

  let blob = readBlob();
  if (!blob) { blob = emptyBlob(); migrate(blob); migratePasses(blob); writeBlob(blob, false); }
  else {
    const m1 = migrate(blob);
    const m2 = migratePasses(blob);
    if (m1 || m2) writeBlob(blob, false);
  }

  function reload() {
    const b = readBlob();
    if (b) blob = b;
  }

  // ---------- 단어카드 ----------
  // 예전 단어 기록의 wrong에는 미응답도 포함되어 있었습니다.
  function normalizeWordCounts(r) {
    if (!r || r.separateUnanswered) return r;
    const c = Object.assign({}, r);
    c.wrong = Math.max(0, (r.wrong || 0) - (r.unanswered || 0));
    c.separateUnanswered = true;
    return c;
  }
  function getCardUnit(unit, mode) {
    reload();
    const u = blob.cards[unit] && blob.cards[unit][mode];
    if (!u) return { words: {}, last: null };
    const c = JSON.parse(JSON.stringify(u));
    Object.keys(c.words || {}).forEach(w => { c.words[w] = normalizeWordCounts(c.words[w]); });
    return c;
  }
  function getWord(unit, mode, word) {
    const u = getCardUnit(unit, mode);
    return u.words[word] || { weight: 1, correct: 0, wrong: 0 };
  }
  function saveWord(unit, mode, word, rec) {
    reload();
    blob.cards[unit] = blob.cards[unit] || {};
    const u = blob.cards[unit][mode] || { words: {}, last: null };
    const t = now();
    const prev = u.words[word] || {};
    u.words[word] = { weight: rec.weight, correct: rec.correct || 0, wrong: rec.wrong || 0, timeout: rec.timeout || 0, unanswered: rec.unanswered || 0, separateUnanswered: true, updatedAt: t };
    const seen = rec.lastSeenRound != null ? rec.lastSeenRound : prev.lastSeenRound;
    if (seen != null) u.words[word].lastSeenRound = seen;
    u.updatedAt = t;
    blob.cards[unit][mode] = u;
    writeBlob(blob);
  }
  function setUnitLast(unit, mode, word) {
    reload();
    blob.cards[unit] = blob.cards[unit] || {};
    const u = blob.cards[unit][mode] || { words: {}, last: null };
    u.last = word;
    blob.cards[unit][mode] = u;
    writeBlob(blob, false);
  }
  function getLastCard(mode) {
    reload();
    return blob.lastCard[mode] ? blob.lastCard[mode].value : null;
  }
  function setLastCard(mode, value) {
    reload();
    blob.lastCard[mode] = { value: value, updatedAt: now() };
    writeBlob(blob, false);
  }

  // 라운드 진행 상태. key = 고른 단원 + 방법.
  function getRoundState(key) {
    reload();
    const r = blob.rounds && blob.rounds[key];
    return r ? JSON.parse(JSON.stringify(r)) : null;
  }
  function setRoundState(key, state) {
    reload();
    blob.rounds = blob.rounds || {};
    blob.rounds[key] = Object.assign({}, state, { updatedAt: now() });
    writeBlob(blob, false);
  }
  function clearRoundStates() {
    reload();
    blob.rounds = {};
    writeBlob(blob, false);
  }
  // 카드가 나온 라운드 번호를 기록합니다. 비중은 바꾸지 않습니다.
  function markSeen(unit, mode, word, round) {
    reload();
    blob.cards[unit] = blob.cards[unit] || {};
    const u = blob.cards[unit][mode] || { words: {}, last: null };
    const w = Object.assign({ weight: 1, correct: 0, wrong: 0 }, u.words[word] || {});
    w.lastSeenRound = round;
    w.updatedAt = now();
    u.words[word] = w;
    blob.cards[unit][mode] = u;
    writeBlob(blob);
  }

  function getPass(unit, word) {
    reload();
    const p = blob.passes && blob.passes[unit] && blob.passes[unit][word];
    return p ? JSON.parse(JSON.stringify(p)) : { passed: false, streak: 0 };
  }
  function setPass(unit, word, state) {
    reload();
    blob.passes = blob.passes || {};
    blob.passes[unit] = blob.passes[unit] || {};
    blob.passes[unit][word] = { passed: !!state.passed, streak: state.streak || 0, updatedAt: now() };
    writeBlob(blob);
  }
  function countPassed(unit, words) {
    reload();
    const p = (blob.passes && blob.passes[unit]) || {};
    return (words || []).filter(w => p[w] && p[w].passed).length;
  }

  // 테스트 결과. 최근 것만 남깁니다.
  function addTest(result) {
    reload();
    blob.tests = blob.tests || [];
    blob.tests.push(Object.assign({}, result, { updatedAt: now() }));
    blob.tests.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    if (blob.tests.length > 40) blob.tests = blob.tests.slice(-40);
    writeBlob(blob);
  }
  function getTests() {
    reload();
    return JSON.parse(JSON.stringify(blob.tests || []));
  }

  // ---------- 책 문제 ----------
  function getBook(unit) {
    reload();
    const b = blob.book[unit];
    return b ? JSON.parse(JSON.stringify(b)) : { questions: {}, best: null, last: null, attempts: 0 };
  }
  function recordAnswer(unit, qid, ok) {
    reload();
    const b = blob.book[unit] || { questions: {}, best: null, last: null, attempts: 0 };
    b.questions = b.questions || {};
    const r = b.questions[qid] || { correct: 0, wrong: 0, last: null };
    if (ok) r.correct = (r.correct || 0) + 1; else r.wrong = (r.wrong || 0) + 1;
    r.last = ok ? "correct" : "wrong";
    r.updatedAt = now();
    b.questions[qid] = r;
    b.updatedAt = r.updatedAt;
    blob.book[unit] = b;
    writeBlob(blob);
  }
  // 한 단원의 문제를 모두 푼 경우에만 점수 기록 (틀린 문제만 다시 풀기는 점수에 넣지 않음)
  function recordScore(unit, score, total) {
    reload();
    const b = blob.book[unit] || { questions: {}, best: null, last: null, attempts: 0 };
    const t = now();
    b.last = { score: score, total: total, at: t };
    if (!b.best || score / total > b.best.score / b.best.total || (score / total === b.best.score / b.best.total && score > b.best.score)) {
      b.best = { score: score, total: total, at: t };
    }
    b.attempts = (b.attempts || 0) + 1;
    b.updatedAt = t;
    blob.book[unit] = b;
    writeBlob(blob);
  }

  // ---------- 선택 기억 ----------
  function getSelection() {
    reload();
    return blob.selection ? JSON.parse(JSON.stringify(blob.selection)) : null;
  }
  function setSelection(sel) {
    reload();
    blob.selection = Object.assign({}, sel, { updatedAt: now() });
    writeBlob(blob, false);
  }

  // ---------- 초기화 ----------
  // scope: { type: "unitMode", unit, mode } | { type: "unit", unit } | { type: "all" }
  function reset(scope) {
    reload();
    const t = now();
    if (scope.type === "all") {
      const learner = blob.learner;
      blob = emptyBlob();
      blob.learner = learner;
    } else if (scope.type === "unit") {
      delete blob.cards[scope.unit];
      delete blob.book[scope.unit];
      if (blob.passes) delete blob.passes[scope.unit];
      CARD_MODES.forEach(m => {
        const lc = blob.lastCard[m];
        if (lc && String(lc.value).split(":")[0] === String(scope.unit)) delete blob.lastCard[m];
      });
    } else if (scope.type === "unitMode") {
      if (scope.mode === "book") {
        delete blob.book[scope.unit];
      } else {
        if (blob.cards[scope.unit]) delete blob.cards[scope.unit][scope.mode];
        const lc = blob.lastCard[scope.mode];
        if (lc && String(lc.value).split(":")[0] === String(scope.unit)) delete blob.lastCard[scope.mode];
      }
    }
    blob.resets.push(Object.assign({ at: t }, scope));
    try {
      const key = "kew-cards-active-sessions-v1";
      const active = JSON.parse(store.getItem(key) || "{}");
      Object.keys(active).forEach(k => {
        let id = [];
        try { id = JSON.parse(k); } catch (e) {}
        const item = active[k] || {};
        const matches = scope.type === "all" || (
          id[0] === learnerName() && Array.isArray(item.units) && item.units.indexOf(String(scope.unit)) >= 0 &&
          (scope.type === "unit" || (scope.type === "unitMode" && Array.isArray(id[3]) && id[3].indexOf(scope.mode) >= 0))
        );
        if (matches) delete active[k];
      });
      if (Object.keys(active).length) store.setItem(key, JSON.stringify(active));
      else store.removeItem(key);
    } catch (e) {}
    blob.updatedAt = t;
    if (blob.resets.length > 200) blob.resets = blob.resets.slice(-200);
    writeBlob(blob);
    // 예전 키도 같이 지워서, 다음에 열 때 예전 기록이 다시 살아나지 않게 합니다.
    try {
      if (scope.type === "all") {
        const kill = [];
        store.keys().forEach(k => {
          if (/^kew-cards-unit.+-(ko2en|en2en|en2ko)$/.test(k) || /^kew-cards-last-/.test(k)) kill.push(k);
        });
        kill.forEach(k => store.removeItem(k));
      } else if (scope.type === "unit") {
        CARD_MODES.forEach(m => store.removeItem("kew-cards-unit" + scope.unit + "-" + m));
      } else if (scope.type === "unitMode" && scope.mode !== "book") {
        store.removeItem("kew-cards-unit" + scope.unit + "-" + scope.mode);
      }
    } catch (e) {}
    syncNow(); // 초기화한 내용을 서버에도 바로 반영
  }

  function getBlob() { reload(); return JSON.parse(JSON.stringify(blob)); }
  function setLearner(name) {
    reload();
    blob.learner = name || DEFAULT_LEARNER;
    try { store.setItem(LEARNER_KEY, blob.learner); } catch (e) {}
    writeBlob(blob);
  }

  function getSettings() {
    reload();
    const s = blob.settings || {};
    return { timerOn: true, speed: ["slow", "normal", "fast"].indexOf(s.speed) >= 0 ? s.speed : "normal" };
  }
  function setSettings(patch) {
    reload();
    blob.settings = Object.assign({}, blob.settings || {}, patch, { updatedAt: now() });
    writeBlob(blob, false);
  }

  window.KEWStore = {
    isPersistent: () => storageOK,
    getCardUnit, getWord, saveWord, setUnitLast, getLastCard, setLastCard,
    getRoundState, setRoundState, clearRoundStates, markSeen, addTest, getTests, getPass, setPass, countPassed,
    getBook, recordAnswer, recordScore,
    getSelection, setSelection,
    reset, getBlob, setLearner, getSettings, setSettings
  };


  if (!storageOK) showNotice();

  // ---------- 동기화 켜기 조건 ----------
  // *.netlify.app 에서만 자동으로 켭니다. localhost / 127.0.0.1 은 netlify dev 로 볼 때만 켭니다.
  // *.github.io 에서는 항상 꺼져 있어서 이 기기 안에만 저장합니다.
  function syncHostEnabled() {
    const h = String(location.hostname || "").toLowerCase();
    if (h.endsWith(".github.io")) return false;
    if (h.endsWith(".netlify.app")) return true;
    if (h === "localhost" || h === "127.0.0.1" || h === "[::1]") return true;
    return false;
  }
  const SYNC_ON = syncHostEnabled();
  window.__kewSyncOn = SYNC_ON;

  const API = "/api/records";

  // ---------- 합치기: 항목마다 더 최근에 고친 쪽을 남김 ----------
  function newer(a, b) {
    if (!a) return b;
    if (!b) return a;
    return String(b.updatedAt || "") > String(a.updatedAt || "") ? b : a;
  }
  function mergeWord(a, b) {
    let win = newer(a, b);
    if (!a || !b) return win;
    const other = win === a ? b : a;
    if (win.lastSeenRound == null && other.lastSeenRound != null) {
      win = Object.assign({}, win, { lastSeenRound: other.lastSeenRound });
    } else if (win.lastSeenRound != null && other.lastSeenRound != null && other.lastSeenRound > win.lastSeenRound) {
      win = Object.assign({}, win, { lastSeenRound: other.lastSeenRound });
    }
    return win;
  }
  function migrateCopy(b) {
    const c = JSON.parse(JSON.stringify(b));
    migratePasses(c);
    return c;
  }
  function merge(local, remote) {
    if (!remote) return local;
    if (!local) return remote;
    if (!local.passMigrated) local = migrateCopy(local);
    if (!remote.passMigrated) remote = migrateCopy(remote);
    const out = JSON.parse(JSON.stringify(local));
    out.cards = out.cards || {}; out.book = out.book || {}; out.lastCard = out.lastCard || {};
    const seen = {};
    out.resets = (local.resets || []).concat(remote.resets || []).filter(r => {
      const k = JSON.stringify(r);
      if (seen[k]) return false;
      seen[k] = true;
      return true;
    }).sort((a, b) => String(a.at).localeCompare(String(b.at)));

    const rc = remote.cards || {};
    Object.keys(rc).forEach(unit => {
      out.cards[unit] = out.cards[unit] || {};
      Object.keys(rc[unit]).forEach(mode => {
        const r = rc[unit][mode];
        const l = out.cards[unit][mode];
        if (!l) { out.cards[unit][mode] = r; return; }
        const words = Object.assign({}, l.words);
        Object.keys(r.words || {}).forEach(w => { words[w] = mergeWord(words[w], r.words[w]); });
        const rNewer = String(r.updatedAt || "") > String(l.updatedAt || "");
        out.cards[unit][mode] = { words: words, last: rNewer ? r.last : l.last, updatedAt: rNewer ? r.updatedAt : l.updatedAt };
      });
    });
    const rb = remote.book || {};
    Object.keys(rb).forEach(unit => {
      const r = rb[unit], l = out.book[unit];
      if (!l) { out.book[unit] = r; return; }
      const qs = Object.assign({}, l.questions);
      Object.keys(r.questions || {}).forEach(q => { qs[q] = newer(qs[q], r.questions[q]); });
      const m = Object.assign({}, l, { questions: qs });
      if (r.best && (!l.best || r.best.score / r.best.total > l.best.score / l.best.total)) m.best = r.best;
      if (r.last && (!l.last || String(r.last.at) > String(l.last.at))) m.last = r.last;
      m.attempts = Math.max(l.attempts || 0, r.attempts || 0);
      m.updatedAt = String(r.updatedAt || "") > String(l.updatedAt || "") ? r.updatedAt : l.updatedAt;
      out.book[unit] = m;
    });
    Object.keys(remote.lastCard || {}).forEach(m => { out.lastCard[m] = newer(out.lastCard[m], remote.lastCard[m]); });
    out.rounds = out.rounds || {};
    Object.keys(remote.rounds || {}).forEach(k => { out.rounds[k] = newer(out.rounds[k], remote.rounds[k]); });
    const tests = {};
    (out.tests || []).concat(remote.tests || []).forEach(t => { if (t && t.id) tests[t.id] = tests[t.id] || t; });
    out.tests = Object.keys(tests).map(k => tests[k]).sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(-40);
    out.passes = out.passes || {};
    Object.keys(remote.passes || {}).forEach(unit => {
      out.passes[unit] = out.passes[unit] || {};
      Object.keys(remote.passes[unit] || {}).forEach(word => {
        out.passes[unit][word] = newer(out.passes[unit][word], remote.passes[unit][word]);
      });
    });
    out.passMigrated = !!(out.passMigrated || remote.passMigrated);
    out.selection = newer(out.selection, remote.selection);
    if (remote.settings) out.settings = newer(out.settings, remote.settings);

    out.resets.forEach(rs => {
      const before = (t) => !t || String(t) <= String(rs.at);
      const clearBook = (u) => {
        const b = out.book[u];
        if (!b) return;
        const qs = b.questions || {};
        Object.keys(qs).forEach(q => { if (before(qs[q].updatedAt)) delete qs[q]; });
        if (b.last && before(b.last.at)) { b.last = null; b.best = null; b.attempts = 0; }
      };
      const clearCards = (u, m) => {
        const cu = out.cards[u] && out.cards[u][m];
        if (cu) Object.keys(cu.words || {}).forEach(w => { if (before(cu.words[w].updatedAt)) delete cu.words[w]; });
      };
      if (rs.type === "all") {
        Object.keys(out.passes || {}).forEach(u => {
          Object.keys(out.passes[u] || {}).forEach(w => { if (before(out.passes[u][w].updatedAt)) delete out.passes[u][w]; });
        });
        out.tests = (out.tests || []).filter(t => !before(t.at));
        Object.keys(out.cards).forEach(u => CARD_MODES.forEach(m => clearCards(u, m)));
        Object.keys(out.book).forEach(u => clearBook(u));
      } else if (rs.type === "unit") {
        if (out.passes && out.passes[rs.unit]) Object.keys(out.passes[rs.unit]).forEach(w => { if (before(out.passes[rs.unit][w].updatedAt)) delete out.passes[rs.unit][w]; });
        CARD_MODES.forEach(m => clearCards(rs.unit, m));
        clearBook(rs.unit);
      } else if (rs.type === "unitMode") {
        if (rs.mode === "book") clearBook(rs.unit); else clearCards(rs.unit, rs.mode);
      }
    });
    out.learner = local.learner || remote.learner || DEFAULT_LEARNER;
    out.updatedAt = String(remote.updatedAt || "") > String(local.updatedAt || "") ? remote.updatedAt : local.updatedAt;
    return out;
  }

  // ---------- 동기화 상태 표시 ----------
  let status = "offline";
  const STATUS_TEXT = { synced: "동기화됨", offline: "오프라인", syncing: "동기화 중…", };
  function setStatus(s) {
    status = s;
    const el = document.getElementById("kewSyncStatus");
    if (el) { el.textContent = STATUS_TEXT[s] || s; el.setAttribute("data-status", s); }
  }
  function addStatusBadge() {
    if (!SYNC_ON || document.getElementById("kewSyncStatus")) return;
    const el = document.createElement("div");
    el.id = "kewSyncStatus";
    el.className = "sync-status";
    el.setAttribute("role", "status");
    document.body.appendChild(el);
    setStatus(status);
  }

  // ---------- 서버와 맞추기 ----------
  let pushTimer = null;
  let syncing = false;
  let again = false;
  function schedulePush() {
    if (!window.__kewSyncOn) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { syncNow(); }, 1200);
  }
  function headers() {
    return { "Content-Type": "application/json" };
  }
  async function syncNow() {
    if (!SYNC_ON) return false;
    if (!window.fetch) { setStatus("offline"); return false; }
    if (typeof navigator !== "undefined" && navigator.onLine === false) { setStatus("offline"); return false; }
    if (syncing) { again = true; return false; }
    syncing = true;
    setStatus("syncing");
    try {
      reload();
      const learner = blob.learner || DEFAULT_LEARNER;
      const g = await fetch(API + "?learner=" + encodeURIComponent(learner), { headers: headers(), cache: "no-store" });
      if (!g.ok) { setStatus("offline"); return false; }
      const got = await g.json();
      if (got && got.blob) {
        reload();
        blob = merge(blob, got.blob);
        try { store.setItem(BLOB_KEY, JSON.stringify(blob)); } catch (e) {}
      }
      reload();
      const p = await fetch(API, { method: "PUT", headers: headers(), body: JSON.stringify({ learner: learner, blob: blob }) });
      if (!p.ok) { setStatus("offline"); return false; }
      const saved = await p.json();
      if (saved && saved.blob) {
        reload();
        blob = merge(blob, saved.blob);
        try { store.setItem(BLOB_KEY, JSON.stringify(blob)); } catch (e) {}
      }
      setStatus("synced");
      document.dispatchEvent(new Event("kew-records-synced"));
      return true;
    } catch (e) {
      setStatus("offline");
      return false;
    } finally {
      syncing = false;
      if (again) { again = false; schedulePush(); }
    }
  }

  window.KEWStore.syncEnabled = () => SYNC_ON;
  window.KEWStore.syncNow = syncNow;
  window.KEWStore.getStatus = () => status;
  window.KEWStore.merge = merge;

  if (SYNC_ON) {
    document.addEventListener("DOMContentLoaded", () => {
      addStatusBadge();
      syncNow();
    });
    document.addEventListener("visibilitychange", () => { syncNow(); });
    window.addEventListener("online", () => { syncNow(); });
    window.addEventListener("offline", () => { setStatus("offline"); });
  }
})();

