// KEW 단어카드 기록 저장소.
// 모든 기록 읽기/쓰기는 이 파일을 거칩니다.
// 기록은 먼저 이 기기 안의 브라우저 저장소(localStorage)에 저장합니다(오프라인에서도 동작).
// 외부 주소로는 아무것도 요청하지 않습니다.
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
  const CARD_MODES = ["ko2en", "en2en", "en2ko"];

  function now() { return new Date().toISOString(); }
  function learnerName() {
    try { return store.getItem(LEARNER_KEY) || DEFAULT_LEARNER; } catch (e) { return DEFAULT_LEARNER; }
  }

  function emptyBlob() {
    return { version: 2, learner: learnerName(), updatedAt: now(), cards: {}, book: {}, lastCard: {}, selection: null, resets: [] };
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

  let blob = readBlob();
  if (!blob) { blob = emptyBlob(); migrate(blob); writeBlob(blob, false); }
  else if (migrate(blob)) writeBlob(blob, false);

  function reload() {
    const b = readBlob();
    if (b) blob = b;
  }

  // ---------- 단어카드 ----------
  function getCardUnit(unit, mode) {
    reload();
    const u = blob.cards[unit] && blob.cards[unit][mode];
    return u ? JSON.parse(JSON.stringify(u)) : { words: {}, last: null };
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
    u.words[word] = { weight: rec.weight, correct: rec.correct || 0, wrong: rec.wrong || 0, timeout: rec.timeout || 0, updatedAt: t };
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
    return { timerOn: s.timerOn !== false, speed: ["slow", "normal", "fast"].indexOf(s.speed) >= 0 ? s.speed : "normal" };
  }
  function setSettings(patch) {
    reload();
    blob.settings = Object.assign({}, blob.settings || {}, patch, { updatedAt: now() });
    writeBlob(blob, false);
  }

  window.KEWStore = {
    isPersistent: () => storageOK,
    getCardUnit, getWord, saveWord, setUnitLast, getLastCard, setLastCard,
    getBook, recordAnswer, recordScore,
    getSelection, setSelection,
    reset, getBlob, setLearner, getSettings, setSettings
  };


  if (!storageOK) showNotice();
})();

