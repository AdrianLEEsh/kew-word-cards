// Netlify Function: /api/records
// Netlify Blobs 저장소: kew-records (처음 저장할 때 생깁니다)
// 저장 키: 학습자 이름 (기본 "세연")
// 가족 코드는 없습니다.
//
// GET    /api/records?learner=세연       -> { ok: true, blob: {...} | null }
// PUT    /api/records  { learner, blob }  -> 서버 기록과 항목별 최신 시각으로 합친 뒤 저장
// POST   /api/records  { learner, blob }  -> PUT과 같음
// DELETE /api/records?learner=이름        -> 그 학습자의 서버 기록을 지움

import { getStore } from "@netlify/blobs";

const DEFAULT_LEARNER = "세연";
const CARD_MODES = ["ko2en", "en2en", "en2ko", "readKo2en", "sentence"];
const MAX_BYTES = 200 * 1024;

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

// 학습자 이름: 한글, 영문, 숫자, 공백, _ - 만 남기고 30자까지.
function cleanLearner(name) {
  let s = String(name || "").normalize("NFC").trim();
  s = s.replace(/[^0-9A-Za-z가-힣ㄱ-ㅎㅏ-ㅣ _-]/g, "").replace(/\s+/g, " ").trim().slice(0, 30);
  return s || DEFAULT_LEARNER;
}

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

export function migratePassesBlob(b) {
  if (!b || b.passMigrated) return b;
  const c = JSON.parse(JSON.stringify(b));
  migratePasses(c);
  return c;
}

export function merge(local, remote) {
  if (!remote) return migratePassesBlob(local);
  if (!local) return migratePassesBlob(remote);
  local = migratePassesBlob(local);
  remote = migratePassesBlob(remote);
  const out = JSON.parse(JSON.stringify(local));
  out.cards = out.cards || {};
  out.book = out.book || {};
  out.lastCard = out.lastCard || {};

  const seen = {};
  out.resets = (local.resets || []).concat(remote.resets || []).filter((r) => {
    const k = JSON.stringify(r);
    if (seen[k]) return false;
    seen[k] = true;
    return true;
  }).sort((a, b) => String(a.at).localeCompare(String(b.at)));

  const rc = remote.cards || {};
  Object.keys(rc).forEach((unit) => {
    out.cards[unit] = out.cards[unit] || {};
    Object.keys(rc[unit]).forEach((mode) => {
      const r = rc[unit][mode];
      const l = out.cards[unit][mode];
      if (!l) { out.cards[unit][mode] = r; return; }
      const words = Object.assign({}, l.words);
      Object.keys(r.words || {}).forEach((w) => { words[w] = mergeWord(words[w], r.words[w]); });
      const rNewer = String(r.updatedAt || "") > String(l.updatedAt || "");
      out.cards[unit][mode] = { words, last: rNewer ? r.last : l.last, updatedAt: rNewer ? r.updatedAt : l.updatedAt };
    });
  });

  const rb = remote.book || {};
  Object.keys(rb).forEach((unit) => {
    const r = rb[unit];
    const l = out.book[unit];
    if (!l) { out.book[unit] = r; return; }
    const qs = Object.assign({}, l.questions);
    Object.keys(r.questions || {}).forEach((q) => { qs[q] = newer(qs[q], r.questions[q]); });
    const m = Object.assign({}, l, { questions: qs });
    if (r.best && (!l.best || r.best.score / r.best.total > l.best.score / l.best.total)) m.best = r.best;
    if (r.last && (!l.last || String(r.last.at) > String(l.last.at))) m.last = r.last;
    m.attempts = Math.max(l.attempts || 0, r.attempts || 0);
    m.updatedAt = String(r.updatedAt || "") > String(l.updatedAt || "") ? r.updatedAt : l.updatedAt;
    out.book[unit] = m;
  });

  Object.keys(remote.lastCard || {}).forEach((mode) => { out.lastCard[mode] = newer(out.lastCard[mode], remote.lastCard[mode]); });
  const tests = {};
  (out.tests || []).concat(remote.tests || []).forEach((t) => { if (t && t.id) tests[t.id] = tests[t.id] || t; });
  out.tests = Object.keys(tests).map((k) => tests[k]).sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(-40);
  out.rounds = out.rounds || {};
  Object.keys(remote.rounds || {}).forEach((k) => { out.rounds[k] = newer(out.rounds[k], remote.rounds[k]); });
  out.passes = out.passes || {};
  Object.keys(remote.passes || {}).forEach((unit) => {
    out.passes[unit] = out.passes[unit] || {};
    Object.keys(remote.passes[unit] || {}).forEach((word) => {
      out.passes[unit][word] = newer(out.passes[unit][word], remote.passes[unit][word]);
    });
  });
  out.passMigrated = !!(out.passMigrated || remote.passMigrated);
  out.selection = newer(out.selection, remote.selection);
  if (remote.settings) out.settings = newer(out.settings, remote.settings);

  out.resets.forEach((rs) => {
    const before = (t) => !t || String(t) <= String(rs.at);
    const clearBook = (u) => {
      const b = out.book[u];
      if (!b) return;
      const qs = b.questions || {};
      Object.keys(qs).forEach((q) => { if (before(qs[q].updatedAt)) delete qs[q]; });
      if (b.last && before(b.last.at)) { b.last = null; b.best = null; b.attempts = 0; }
    };
    const clearCards = (u, mode) => {
      const cu = out.cards[u] && out.cards[u][mode];
      if (cu) Object.keys(cu.words || {}).forEach((w) => { if (before(cu.words[w].updatedAt)) delete cu.words[w]; });
    };
    if (rs.type === "all") {
      Object.keys(out.passes || {}).forEach((u) => {
        Object.keys(out.passes[u] || {}).forEach((w) => { if (before(out.passes[u][w].updatedAt)) delete out.passes[u][w]; });
      });
      out.tests = (out.tests || []).filter((t) => !before(t.at));
      Object.keys(out.cards).forEach((u) => CARD_MODES.forEach((m) => clearCards(u, m)));
      Object.keys(out.book).forEach((u) => clearBook(u));
    } else if (rs.type === "unit") {
      if (out.passes && out.passes[rs.unit]) Object.keys(out.passes[rs.unit]).forEach((w) => { if (before(out.passes[rs.unit][w].updatedAt)) delete out.passes[rs.unit][w]; });
      CARD_MODES.forEach((m) => clearCards(rs.unit, m));
      clearBook(rs.unit);
    } else if (rs.type === "unitMode") {
      if (rs.mode === "book") clearBook(rs.unit);
      else clearCards(rs.unit, rs.mode);
    }
  });

  out.learner = local.learner || remote.learner || DEFAULT_LEARNER;
  out.version = Math.max(local.version || 2, remote.version || 2);
  out.updatedAt = String(remote.updatedAt || "") > String(local.updatedAt || "") ? remote.updatedAt : local.updatedAt;
  return out;
}

function store() {
  return getStore({ name: "kew-records", consistency: "strong" });
}

async function readBlob(learner) {
  const blob = await store().get(learner, { type: "json", consistency: "strong" });
  return blob && typeof blob === "object" ? blob : null;
}

export default async (request) => {
  if (request.method === "GET") {
    const url = new URL(request.url);
    const learner = cleanLearner(url.searchParams.get("learner"));
    const blob = await readBlob(learner);
    return json({ ok: true, learner, blob });
  }

  if (request.method === "DELETE") {
    const url = new URL(request.url);
    const learner = cleanLearner(url.searchParams.get("learner"));
    await store().delete(learner);
    return json({ ok: true, learner, deleted: true });
  }

  if (request.method === "PUT" || request.method === "POST") {
    const len = Number(request.headers.get("content-length") || 0);
    if (len > MAX_BYTES) return json({ ok: false, error: "too large" }, 413);
    const text = await request.text();
    if (new TextEncoder().encode(text).length > MAX_BYTES) return json({ ok: false, error: "too large" }, 413);
    let data;
    try { data = JSON.parse(text); } catch (e) { return json({ ok: false, error: "bad json" }, 400); }
    if (!data || !data.blob || typeof data.blob !== "object" || Array.isArray(data.blob)) return json({ ok: false, error: "no blob" }, 400);
    const learner = cleanLearner(data.learner || data.blob.learner);
    const existing = await readBlob(learner);
    const merged = existing ? merge(data.blob, existing) : migratePassesBlob(data.blob);
    await store().setJSON(learner, merged);
    return json({ ok: true, learner, blob: merged });
  }

  return json({ ok: false, error: "method not allowed" }, 405);
};

export const config = { path: "/api/records" };
