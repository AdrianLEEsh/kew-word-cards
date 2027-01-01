
(function () {
  const UNIT = window.KEW_UNIT;
  const WORDS = window.KEW_WORDS || [];
  const EX = window.KEW_EXERCISES || null;
  const IS_REVIEW = !!window.KEW_REVIEW;

  const $ = (id) => document.getElementById(id);
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  function speak(text) {
    try {
      if (!window.speechSynthesis) return;
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US";
      u.rate = 0.9;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch (e) {}
  }

  function blankExample(example, word) {
    const w = word.toLowerCase();
    const forms = new Set([w, w + "s", w + "es", w + "ed", w + "d", w + "ing"]);
    if (w.endsWith("e")) {
      forms.add(w.slice(0, -1) + "ing");
      forms.add(w + "d");
    }
    if (w.endsWith("y")) {
      forms.add(w.slice(0, -1) + "ies");
      forms.add(w.slice(0, -1) + "ied");
    }
    const list = Array.from(forms).sort((a, b) => b.length - a.length);
    const re = new RegExp("\\b(" + list.map(f => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")\\b", "gi");
    return example.replace(re, "______");
  }

  function underline(word) {
    return word.split("").map(ch => ch === " " ? "  " : "_").join(" ");
  }

  const MODES = {
    ko2en: "한글뜻→영어단어",
    en2en: "영어 뜻→영어단어",
    en2ko: "영어단어→한글뜻"
  };

  function storeKey(mode) { return "kew-cards-unit" + UNIT + "-" + mode; }

  function loadState(mode) {
    try {
      const raw = localStorage.getItem(storeKey(mode));
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    const words = {};
    WORDS.forEach(w => { words[w.word] = { weight: 1, correct: 0, wrong: 0 }; });
    return { words, last: null };
  }
  function saveState(mode, st) {
    localStorage.setItem(storeKey(mode), JSON.stringify(st));
  }

  let mode = null;
  let current = null;
  let session = { done: 0, correct: 0, wrong: 0 };
  let hintOn = false;

  function pick(mode) {
    const st = loadState(mode);
    const pool = WORDS.filter(w => WORDS.length === 1 || w.word !== st.last);
    let total = 0;
    pool.forEach(w => { total += (st.words[w.word] && st.words[w.word].weight) || 1; });
    let r = Math.random() * total;
    for (const w of pool) {
      r -= (st.words[w.word] && st.words[w.word].weight) || 1;
      if (r <= 0) return w;
    }
    return pool[pool.length - 1];
  }

  function show(id) {
    ["start","quiz","book"].forEach(x => { const el = $(x); if (el) el.classList.toggle("hidden", x !== id); });
  }

  function renderStats() {
    if (!mode || mode === "book") return;
    const st = loadState(mode);
    let html = "<div class='stats'>이번 연습: " + session.done + "장 · 맞았어요 " + session.correct + " · 틀렸어요 " + session.wrong + "</div>";
    html += "<details><summary>단어별 기록</summary><table class='wordstats'><tr><th>단어</th><th>맞음</th><th>틀림</th></tr>";
    WORDS.forEach(w => {
      const r = st.words[w.word] || { correct: 0, wrong: 0 };
      html += "<tr><td>" + esc(w.word) + "</td><td>" + r.correct + "</td><td>" + r.wrong + "</td></tr>";
    });
    html += "</table></details>";
    $("stats").innerHTML = html;
  }

  function nextCard() {
    current = pick(mode);
    hintOn = false;
    const st = loadState(mode);
    st.last = current.word;
    saveState(mode, st);
    renderQuestion();
    renderStats();
  }

  function renderQuestion() {
    const w = current;
    let html = "<div class='section'>" + esc(MODES[mode]) + "</div>";
    if (mode === "ko2en") {
      html += "<div class='pos'>" + esc(w.pos) + "</div>";
      html += "<div class='prompt'>" + esc(w.ko) + "</div>";
      html += "<div class='blanks' id='blanks'>" + esc(underline(w.word)) + "</div>";
      html += "<div class='hint' id='hint'></div>";
      html += "<div class='row'><button class='big ghost' id='hintBtn'>첫 글자 힌트</button></div>";
    } else if (mode === "en2en") {
      html += "<div class='pos'>" + esc(w.pos) + "</div>";
      html += "<div class='prompt'>" + esc(w.en) + "</div>";
      html += "<div class='example'>" + esc(blankExample(w.example, w.word)) + "</div>";
      html += "<div class='blanks'>" + esc(underline(w.word)) + "</div>";
      html += "<div class='hint' id='hint'></div>";
      html += "<div class='row'><button class='big ghost' id='hintBtn'>첫 글자 힌트</button></div>";
    } else {
      html += "<div class='pos'>" + esc(w.pos) + "</div>";
      html += "<div class='answer-word'>" + esc(w.word) + "</div>";
      html += "<div class='row'><button class='big ghost' id='speakQ'>🔊 듣기</button></div>";
    }
    html += "<div class='row'><button class='big primary' id='reveal'>정답 확인</button></div>";
    $("card").innerHTML = html;
    const hb = $("hintBtn");
    if (hb) hb.onclick = () => {
      hintOn = true;
      $("hint").textContent = "첫 글자: " + w.word.charAt(0);
    };
    const sq = $("speakQ");
    if (sq) sq.onclick = () => speak(w.word);
    $("reveal").onclick = renderAnswer;
  }

  function renderAnswer() {
    const w = current;
    let html = "<div class='section'>정답</div>";
    if (mode === "en2ko") {
      html += "<div class='answer-word'>" + esc(w.word) + "</div>";
      html += "<div class='ko'>" + esc(w.ko) + "</div>";
    } else {
      html += "<div class='answer-word'>" + esc(w.word) + "</div>";
      html += "<div class='ko'>" + esc(w.ko) + "</div>";
    }
    html += "<p><span class='pos'>" + esc(w.pos) + "</span></p>";
    html += "<div class='prompt' style='font-size:24px'>" + esc(w.en) + "</div>";
    html += "<div class='example'>" + esc(w.example) + "</div>";
    html += "<div class='row'><button class='big ghost' id='speakA'>🔊 듣기</button></div>";
    html += "<div class='row'><button class='big ok' id='got'>맞았어요</button><button class='big bad' id='miss'>틀렸어요</button></div>";
    $("card").innerHTML = html;
    $("speakA").onclick = () => speak(w.word + ". " + w.example);
    $("got").onclick = () => grade(true);
    $("miss").onclick = () => grade(false);
    speak(w.word);
  }

  function grade(ok) {
    const st = loadState(mode);
    const rec = st.words[current.word] || { weight: 1, correct: 0, wrong: 0 };
    if (ok) {
      rec.correct += 1;
      rec.weight = Math.max(0.1, (rec.weight || 1) / 2);
      session.correct += 1;
    } else {
      rec.wrong += 1;
      rec.weight = Math.min(2, Math.max(1, (rec.weight || 1) * 2));
      session.wrong += 1;
    }
    st.words[current.word] = rec;
    saveState(mode, st);
    session.done += 1;
    nextCard();
  }

  function startMode(m) {
    mode = m;
    session = { done: 0, correct: 0, wrong: 0 };
    show("quiz");
    nextCard();
  }

  // ----- book exercises -----
  let bIndex = 0;
  let bScore = 0;
  let bAnswered = false;
  let bWrong = [];

  function startBook() {
    bIndex = 0; bScore = 0; bAnswered = false; bWrong = [];
    show("book");
    renderBook();
  }

  function renderBook() {
    const qs = EX.questions;
    if (bIndex >= qs.length) {
      let html = "<div class='section'>끝!</div>";
      html += "<div class='answer-word'>" + bScore + " / " + qs.length + "</div>";
      if (bWrong.length) {
        html += "<p>틀린 문제</p><ul>";
        bWrong.forEach(i => {
          const q = qs[i];
          html += "<li>" + esc(q.section) + " — " + esc(q.prompt) + "<br>정답: " + esc(q.options[q.answer]) + "</li>";
        });
        html += "</ul>";
      } else {
        html += "<p>모두 맞았어요!</p>";
      }
      html += "<div class='row'><button class='big primary' id='retry'>다시 풀기</button><button class='big ghost' id='toStart'>처음으로</button></div>";
      $("bookcard").innerHTML = html;
      $("retry").onclick = startBook;
      $("toStart").onclick = () => show("start");
      return;
    }
    const q = qs[bIndex];
    let html = "<div class='section'>" + esc(q.section) + " · " + (bIndex + 1) + " / " + qs.length + "</div>";
    if (q.passage) html += "<div class='passage'>" + esc(q.passage) + "</div>";
    html += "<div class='prompt'>" + esc(q.prompt) + "</div>";
    html += "<div class='opts'>";
    q.options.forEach((o, i) => {
      html += "<button class='opt' data-i='" + i + "'>" + esc(o) + "</button>";
    });
    html += "</div><div class='feedback' id='fb'></div>";
    html += "<div class='row hidden' id='nextrow'><button class='big primary' id='bnext'>다음</button></div>";
    $("bookcard").innerHTML = html;
    bAnswered = false;
    Array.from(document.querySelectorAll("#bookcard .opt")).forEach(btn => {
      btn.onclick = () => {
        if (bAnswered) return;
        bAnswered = true;
        const i = Number(btn.getAttribute("data-i"));
        const ok = i === q.answer;
        if (ok) bScore += 1; else bWrong.push(bIndex);
        Array.from(document.querySelectorAll("#bookcard .opt")).forEach(b => {
          b.disabled = true;
          const bi = Number(b.getAttribute("data-i"));
          if (bi === q.answer) b.classList.add("correct");
          else if (bi === i) b.classList.add("wrong");
        });
        $("fb").textContent = ok ? "맞았어요!" : "틀렸어요. 정답: " + q.options[q.answer];
        $("fb").style.color = ok ? "#1f9d55" : "#d64545";
        $("nextrow").classList.remove("hidden");
      };
    });
    $("bnext").onclick = () => { bIndex += 1; renderBook(); };
  }

  function bind() {
    if (IS_REVIEW) {
      startBook();
      return;
    }
    document.querySelectorAll("[data-mode]").forEach(btn => {
      btn.onclick = () => {
        const m = btn.getAttribute("data-mode");
        if (m === "book") startBook();
        else startMode(m);
      };
    });
    $("quit").onclick = () => show("start");
    $("bookquit").onclick = () => show("start");
    $("reset").onclick = () => {
      if (!mode || mode === "book") return;
      if (confirm("이 모드의 기록을 지울까요?")) {
        localStorage.removeItem(storeKey(mode));
        session = { done: 0, correct: 0, wrong: 0 };
        nextCard();
      }
    };
  }

  document.addEventListener("DOMContentLoaded", bind);
})();
