(function () {
  // 데이터 파일들이 등록한 단원을 목록(units.js) 순서대로 모읍니다.
  const ALL = (window.KEW_REGISTRY || window.KEW_UNITS || []).slice();
  const SEL_KEY = "kew-cards-selection";
  // ===== 타이머 설정 (여기서 숫자를 바꾸면 조절됩니다) =====
  const TIMER = {
    write: { base: 4, perLetter: 0.8, perReadWord: 0.4, min: 6 },   // 한글뜻→영어단어, 영어 뜻→영어단어
    speak: { base: 3, perSyllable: 0.3, min: 4, max: 10 },          // 영어단어→한글뜻
    sentence: { base: 4, perReadWord: 0.35, min: 6, max: 15 },    // 문장 적용: 말하기 시간만
    speeds: { slow: 1.2, normal: 1, fast: 0.75 }                     // 느리게 / 보통 / 빠르게
  };
  const ANSWER_SCREEN_SECONDS = 4; // 정답 화면을 보여 주는 시간. 속도 설정과 상관없이 4초
  const TEST_LENGTH = 30; // 단어카드 테스트 한 번의 카드 수
  const RESULT_SCREEN_SECONDS = 5; // 테스트 결과 화면을 보여 주는 시간
  // ===== 라운드 출제 설정 =====
  const WEAK_WEIGHT = 1.5;   // 이 비중 이상이면 약한 카드: 같은 라운드에 한 번 더
  const KNOWN_WEIGHT = 0.25; // 이 비중 이하이면 잘 아는 카드: 약 3라운드에 한 번
  const KNOWN_EVERY = 3;     // 잘 아는 카드는 마지막 등장 후 이만큼 라운드가 지나야 다시 나옴
  const KNOWN_MAX_GAP = 4;   // 잘 아는 카드도 마지막 등장 후 이 라운드가 되면 반드시 나옴
  const MIN_SPACING = 5;     // 약한 카드의 두 번째 등장은 첫 등장보다 최소 이만큼 뒤
  const MIN_ROUND = 5;       // 라운드 카드가 이보다 적으면 건너뛴 카드로 채움
  // ============================
  // ======================================================

  const READ_PASS_STREAK = 2; // 읽기에서 이만큼 연속으로 맞으면 쓰기로 넘어갑니다
  const MODES = {
    ko2en: "한글뜻→영어단어",
    en2en: "영어 뜻→영어단어",
    en2ko: "영어단어→한글뜻",
    readKo2en: "한글뜻→영어단어",
    sentence: "영어 뜻→영어단어",
    book: "책 문제"
  };
  const STAGES = { read: "읽기", sentence: "문장 적용", write: "쓰기", book: "책 문제" };

  const $ = (id) => document.getElementById(id);
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  function byId(id) { return ALL.find(u => u.id === String(id)); }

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
    if (/[bcdfgklmnprstz]$/.test(w) && w.length >= 2) {
      forms.add(w + w.slice(-1) + "ed");
      forms.add(w + w.slice(-1) + "ing");
    }
    if (w.endsWith("f")) forms.add(w.slice(0, -1) + "ves");
    if (w.endsWith("fe")) forms.add(w.slice(0, -2) + "ves");
    if (w === "overcome") forms.add("overcame");
    const list = Array.from(forms).sort((a, b) => b.length - a.length);
    const re = new RegExp("\\b(" + list.map(f => f.replace(/[.*+?^\x24{}()|[\]\\]/g, "\\$&")).join("|") + ")\\b", "gi");
    return example.replace(re, (m) => m.charAt(0) + "_".repeat(Math.max(1, m.length - 1)));
  }

  // 답이 영어 단어인 방법에서는 각 단어의 첫 글자를 항상 보여 줍니다.
  function underline(word) {
    return String(word).split(/(\s+|-)/).map(part => {
      if (!part) return "";
      if (/^\s+$/.test(part)) return "   ";
      if (part === "-") return "-";
      return part.split("").map((ch, i) => i === 0 ? ch : "_").join(" ");
    }).join(" ");
  }

  function letterCount(word) {
    return (word.match(/[A-Za-z]/g) || []).length;
  }
  function readWordCount(text) {
    return String(text).replace(/_+/g, " ").split(/\s+/).filter(t => /[A-Za-z0-9]/.test(t)).length;
  }
  function hangulCount(ko) {
    const primary = String(ko).split(/[;,\x2f(]/)[0];
    return (primary.match(/[가-힣]/g) || []).length;
  }
  function timerSeconds(m, w) {
    const speed = TIMER.speeds[S.getSettings().speed] || 1;
    let t;
    if (m === "readKo2en") {
      // 읽기의 한글뜻→영어단어는 말하기라서, 영어 단어 글자 수로 말하기 시간을 잡습니다.
      t = Math.min(TIMER.speak.max, Math.max(TIMER.speak.min, Math.ceil(TIMER.speak.base + TIMER.speak.perSyllable * letterCount(w.word))));
    } else if (m === "ko2en") {
      t = Math.max(TIMER.write.min, Math.ceil(TIMER.write.base + TIMER.write.perLetter * letterCount(w.word)));
    } else if (m === "sentence") {
      const words = readWordCount(w.en) + readWordCount(blankExample(w.example, w.word));
      t = Math.min(TIMER.sentence.max, Math.max(TIMER.sentence.min, TIMER.sentence.base + TIMER.sentence.perReadWord * words));
    } else if (m === "en2en") {
      const words = readWordCount(w.en) + readWordCount(blankExample(w.example, w.word));
      t = Math.max(TIMER.write.min, Math.ceil(TIMER.write.base + TIMER.write.perLetter * letterCount(w.word) + TIMER.write.perReadWord * words));
    } else {
      t = Math.min(TIMER.speak.max, Math.max(TIMER.speak.min, Math.ceil(TIMER.speak.base + TIMER.speak.perSyllable * hangulCount(w.ko))));
    }
    return Math.max(1, Math.ceil(t * speed));
  }

  const S = window.KEWStore;
  function loadUnit(unitId, mode) { return S.getCardUnit(unitId, mode); }
  function recOf(unitId, mode, word) { return S.getWord(unitId, mode, word); }

  function initIndex() {
    const unitBox = $("unitChecks");
    const modeBox = $("modeChecks");
    const units = ALL.filter(u => u.kind === "unit");
    const reviews = ALL.filter(u => u.kind !== "unit");

    // 단원을 10개 단위(21-30, 31-40 ...)로 묶습니다. 복습은 group 값이나 covers 값으로 묶음을 정합니다.
    function groupOf(u) {
      if (u.group) return String(u.group);
      const n = parseInt(u.kind === "unit" ? u.id : (u.covers || ""), 10);
      if (!n) return "기타";
      const start = Math.floor((n - 1) / 10) * 10 + 1;
      return start + "-" + (start + 9);
    }
    const groups = [];
    ALL.forEach(u => {
      const g = groupOf(u);
      let box = groups.find(x => x.name === g);
      if (!box) { box = { name: g, items: [] }; groups.push(box); }
      box.items.push(u);
    });
    let html = "";
    groups.forEach((g, gi) => {
      html += "<div class='unit-group' data-group='" + esc(g.name) + "'><div class='pick-head'><h3><button type='button' class='group-fold' aria-expanded='true' aria-controls='unit-group-" + gi + "'><span class='fold-arrow' aria-hidden='true'>▾</span><span>" + esc(g.name) + "</span><small class='group-count'></small></button></h3>" +
        "<button type='button' class='smallbtn ghost group-toggle' data-group='" + esc(g.name) + "'>이 묶음 전체 선택</button></div><div class='checks' id='unit-group-" + gi + "'>";
      g.items.forEach(u => {
        if (u.kind === "unit") {
          html += "<label class='check'><input type='checkbox' name='unit' data-group='" + esc(g.name) + "' value='" + esc(u.id) + "'><span>" + esc(u.label) + "<small>단어 " + (u.words || []).length + "개</small></span></label>";
        } else {
          html += "<label class='check review' data-review='" + esc(u.id) + "'><input type='checkbox' name='unit' data-group='" + esc(g.name) + "' value='" + esc(u.id) + "'><span>" + esc(u.label) + "<small>" + esc(u.note || "") + " · 책 문제에서만</small></span></label>";
        }
      });
      html += "</div></div>";
    });
    unitBox.innerHTML = html;
    Array.from(unitBox.querySelectorAll("label.check > span")).forEach(span => {
      const name = document.createElement("span");
      name.className = "unit-name";
      const first = span.firstChild;
      span.insertBefore(name, first);
      name.appendChild(first);
    });

    function passLabel(u) {
      const n = S.countPassed(u.id, (u.words || []).map(w => w.word));
      return "쓰기 가능 " + n + "/" + (u.words || []).length;
    }
    Array.from(unitBox.querySelectorAll("label.check")).forEach(lab => {
      const inp = lab.querySelector("input");
      const u = byId(inp.value);
      if (!u || u.kind !== "unit") return;
      const sm = lab.querySelector("small");
      if (sm) sm.textContent=""; const wc=document.createElement("span"); wc.className="word-count"; wc.textContent="단어 "+(u.words || []).length+"개"; sm.append(wc); const pc=document.createElement("span"); pc.className="pass-count"; pc.textContent=passLabel(u); sm.append(pc);
    });

    modeBox.innerHTML =
      "<label class='check mode-check'><input type='radio' name='stage' value='read'><span>읽기<small>소리 내어 말하고 스스로 확인해요</small></span></label>" +
      "<div class='subchecks' id='readDirs'>" +
      "<label class='check'><input type='checkbox' name='readDir' value='en2ko' checked><span>영어단어→한글뜻</span></label>" +
      "<label class='check'><input type='checkbox' name='readDir' value='ko2en' checked><span>한글뜻→영어단어</span></label>" +
      "</div>" +
      "<label class='check mode-check'><input type='radio' name='stage' value='sentence'><span>문장 적용<small>영어 뜻과 예문을 보고 영어 단어를 말해요</small></span></label>" +
      "<label class='check mode-check'><input type='radio' name='stage' value='write'><span>쓰기<small>종이에 영어 단어를 써요. 읽기를 통과한 단어만 나와요</small></span></label>" +
      "<div class='subchecks' id='writeDirs'>" +
      "<label class='check'><input type='checkbox' name='writeDir' value='ko2en' checked><span>한글뜻→영어단어</span></label>" +
      "<label class='check'><input type='checkbox' name='writeDir' value='en2en' checked><span>영어 뜻→영어단어</span></label>" +
      "</div>" +
      "<label class='check mode-check'><input type='radio' name='stage' value='book'><span>책 문제<small>책 연습 문제를 골라서 풀어요</small></span></label>";

    const unitInputs = () => Array.from(document.querySelectorAll("input[name=unit]"));
    const modeInputs = () => Array.from(document.querySelectorAll("input[name=stage]"));
    const currentStage = () => { const i = modeInputs().find(x => x.checked); return i ? i.value : null; };
    const checkedDirs = (name) => Array.from(document.querySelectorAll("input[name=" + name + "]:checked")).map(i => i.value);
    const currentModes = () => {
      const st = currentStage();
      if (st === "book") return ["book"];
      if (st === "read") return checkedDirs("readDir").map(d => d === "ko2en" ? "readKo2en" : "en2ko");
      if (st === "sentence") return ["sentence"];
      if (st === "write") return checkedDirs("writeDir");
      return [];
    };
    const currentMode = () => { const ms = currentModes(); return ms.length ? ms.join(",") : null; };

    function saveSel() {
      const sel = {
        units: unitInputs().filter(i => i.checked).map(i => i.value),
        mode: currentMode(),
        modes: currentModes(),
        stage: currentStage(),
        readDirs: checkedDirs("readDir"),
        writeDirs: checkedDirs("writeDir"),
        order: ($("orderSel") && $("orderSel").value) || "order"
      };
      S.setSelection(sel);
    }

    function refresh() {
      const modes = currentModes();
      const mode = currentMode();
      const stage = currentStage();
      const book = stage === "book";
      reviews.forEach(u => {
        const inp = document.querySelector("input[name=unit][value='" + u.id + "']");
        const lab = inp.closest("label");
        inp.disabled = !book;
        if (!book) inp.checked = false;
        lab.classList.toggle("disabled", !book);
        const sm = lab.querySelector("small");
        if (sm) sm.textContent = !book ? "책 문제에서만 선택돼요" : ((u.note || "") + " · 책 문제");
      });
      const selectable = unitInputs().filter(i => !i.disabled);
      const allOn = selectable.length > 0 && selectable.every(i => i.checked);
      $("allToggle").textContent = allOn ? "전체 해제" : "전체 선택";
      Array.from(document.querySelectorAll(".group-toggle")).forEach(btn => {
        const g = btn.getAttribute("data-group");
        const items = unitInputs().filter(i => i.getAttribute("data-group") === g && !i.disabled);
        btn.textContent = items.length && items.every(i => i.checked) ? "이 묶음 전체 해제" : "이 묶음 전체 선택";
        btn.disabled = items.length === 0;
      });
      Array.from(unitBox.querySelectorAll(".unit-group")).forEach(box => {
        const count = box.querySelectorAll("input[name=unit]:checked").length;
        box.querySelector(".group-count").textContent = count ? count + "개 선택" : "";
      });
      $("orderRow").classList.toggle("hidden", !book);
      const chosen = unitInputs().filter(i => i.checked).map(i => i.value);
      const wordUnits = chosen.filter(id => byId(id) && byId(id).kind === "unit");
      let msg = "";
      if (!chosen.length) msg = "단원을 하나 이상 골라 주세요.";
      else if (!stage) msg = "공부 방법을 하나 골라 주세요.";
      else if (stage === "read" && !checkedDirs("readDir").length) msg = "읽기 방향을 하나 이상 골라 주세요.";
      else if (stage === "write" && !checkedDirs("writeDir").length) msg = "쓰기 방향을 하나 이상 골라 주세요.";
      else if (stage !== "book" && !wordUnits.length) msg = "이 방법은 단어가 있는 단원을 골라야 해요.";
      else if (stage === "write" && wordUnits.length) {
        const passed = wordUnits.reduce((n, id) => {
          const u = byId(id);
          return n + S.countPassed(id, (u.words || []).map(w => w.word));
        }, 0);
        if (!passed) msg = "읽기에서 2번 연속 맞힌 단어가 아직 없어요";
      }
      $("startBtn").disabled = !!msg;
      Array.from(unitBox.querySelectorAll("input[name=unit]")).forEach(inp => {
        const u = byId(inp.value);
        if (!u || u.kind !== "unit") return;
        const sm = inp.closest("label").querySelector("small");
        if (sm) sm.textContent=""; const wc=document.createElement("span"); wc.className="word-count"; wc.textContent="단어 "+(u.words || []).length+"개"; sm.append(wc); const pc=document.createElement("span"); pc.className="pass-count"; pc.textContent=passLabel(u); sm.append(pc);
      });
      Array.from(modeBox.querySelectorAll(".mode-check")).forEach(lab => {
        lab.classList.toggle("selected", lab.querySelector("input").checked);
      });
      $("readDirs").classList.toggle("hidden", stage !== "read");
      $("writeDirs").classList.toggle("hidden", stage !== "write");
      const chosenLabel = stage === "book" || stage === "sentence" ? STAGES[stage] : (STAGES[stage] + " · " + modes.map(m => MODES[m]).join(", "));
      $("selMsg").textContent = msg || ("선택: " + chosen.map(id => byId(id).label).join(", ") + " · " + chosenLabel);
      saveSel();
    }

    function apply(sel) {
      if (!sel) return;
      const set = new Set((sel.units || []).map(String));
      unitInputs().forEach(i => { i.checked = set.has(i.value); });
      const savedModes = Array.isArray(sel.modes) ? sel.modes : String(sel.mode || "").split(",");
      let stage = sel.stage;
      if (!stage) {
        if (savedModes.indexOf("book") >= 0) stage = "book";
        else if (savedModes.indexOf("sentence") >= 0) stage = "sentence";
        else if (savedModes.indexOf("readKo2en") >= 0 || (savedModes.indexOf("en2ko") >= 0 && savedModes.indexOf("ko2en") < 0 && savedModes.indexOf("en2en") < 0)) stage = "read";
        else if (savedModes.some(m => m === "ko2en" || m === "en2en" || m === "en2ko")) stage = "write";
      }
      if (stage) modeInputs().forEach(i => { i.checked = i.value === stage; });
      if (Array.isArray(sel.readDirs) && sel.readDirs.length) {
        document.querySelectorAll("input[name=readDir]").forEach(i => { i.checked = sel.readDirs.indexOf(i.value) >= 0; });
      }
      if (Array.isArray(sel.writeDirs) && sel.writeDirs.length) {
        document.querySelectorAll("input[name=writeDir]").forEach(i => { i.checked = sel.writeDirs.indexOf(i.value) >= 0; });
      }
      if (sel.order && $("orderSel")) $("orderSel").value = sel.order === "shuffle" ? "shuffle" : "order";
    }

    let saved = null;
    saved = S.getSelection();
    apply(saved);

    const q = new URLSearchParams(location.search);
    if (q.get("units")) {
      const ids = q.get("units").split(",").map(s => s.trim()).filter(Boolean);
      const set = new Set(ids);
      unitInputs().forEach(i => { i.checked = set.has(i.value); });
      if (q.get("mode")) {
        const qm = q.get("mode").split(",").map(x => x.trim()).filter(x => MODES[x] || STAGES[x]);
        if (qm.length) {
          const st = qm.indexOf("book") >= 0 ? "book" :
            qm.indexOf("sentence") >= 0 ? "sentence" :
            (qm.indexOf("read") >= 0 || qm.indexOf("readKo2en") >= 0 || (qm.indexOf("en2ko") >= 0 && qm.indexOf("ko2en") < 0 && qm.indexOf("en2en") < 0) ? "read" : "write");
          modeInputs().forEach(i => { i.checked = i.value === st; });
        }
      }
      else if (ids.length && ids.every(id => byId(id) && byId(id).kind !== "unit")) modeInputs().forEach(i => { i.checked = i.value === "book"; });
    }

    const groupBoxes = Array.from(unitBox.querySelectorAll(".unit-group"));
    function setFold(box, open) {
      box.querySelector(".checks").classList.toggle("hidden", !open);
      box.querySelector(".group-fold").setAttribute("aria-expanded", open ? "true" : "false");
    }
    const anyChosen = unitInputs().some(i => i.checked);
    groupBoxes.forEach((box, gi) => {
      setFold(box, anyChosen ? !!box.querySelector("input[name=unit]:checked") : gi === 0);
      box.querySelector(".group-fold").onclick = () => {
        setFold(box, box.querySelector(".group-fold").getAttribute("aria-expanded") !== "true");
      };
    });

    unitInputs().forEach(i => { i.addEventListener("change", refresh); });
    modeInputs().forEach(i => { i.addEventListener("change", refresh); });
    Array.from(document.querySelectorAll("input[name=readDir], input[name=writeDir]")).forEach(i => i.addEventListener("change", refresh));
    if ($("orderSel")) $("orderSel").addEventListener("change", refresh);
    Array.from(document.querySelectorAll(".group-toggle")).forEach(btn => {
      btn.onclick = () => {
        const g = btn.getAttribute("data-group");
        const items = unitInputs().filter(i => i.getAttribute("data-group") === g && !i.disabled);
        const allOn = items.length > 0 && items.every(i => i.checked);
        items.forEach(i => { i.checked = !allOn; });
        refresh();
      };
    });
    $("allToggle").onclick = () => {
      const selectable = unitInputs().filter(i => !i.disabled);
      const allOn = selectable.every(i => i.checked);
      selectable.forEach(i => { i.checked = !allOn; });
      refresh();
    };
    $("startBtn").onclick = () => {
      const chosen = unitInputs().filter(i => i.checked).map(i => i.value);
      const modes = currentModes();
      const mode = currentMode();
      if (!chosen.length || !modes.length || $("startBtn").disabled) return;
      saveSel();
      let url = "study.html?units=" + chosen.map(encodeURIComponent).join(",") + "&mode=" + modes.map(encodeURIComponent).join(",") + "&stage=" + encodeURIComponent(currentStage() || "");
      if (modes.indexOf("book") >= 0 && $("orderSel") && $("orderSel").value === "shuffle") url += "&order=shuffle";
      location.href = url;
    };
    const tset = S.getSettings();
    const tbox = $("timerSettings");
    if (tbox) {
      tbox.innerHTML = "<div class='order-row'><span>속도</span>" +
        [["slow", "느리게 ×1.2"], ["normal", "보통 ×1"], ["fast", "빠르게 ×0.75"]].map(x =>
          "<label class='chip-toggle'><input type='radio' name='timerSpeed' value='" + x[0] + "'" + (tset.speed === x[0] ? " checked" : "") + "> " + x[1] + "</label>").join("") +
        "</div><p class='sub' style='font-size:16px'>단어카드에서는 타이머가 항상 켜져 있어요. 책 문제에는 타이머가 없어요.</p>";
      tbox.querySelectorAll("input[name=timerSpeed]").forEach(i => i.addEventListener("change", () => S.setSettings({ speed: i.value })));
    }

    document.addEventListener("kew-records-synced", refresh);
    refresh();
  }

  let selected = [];
  let mode = null;
  let cardModes = [];
  let WORDS = [];
  let mixed = false;
  let stage = "";

  function initStudy() {
    const q = new URLSearchParams(location.search);
    const ids = (q.get("units") || "").split(",").map(s => s.trim()).filter(Boolean);
    const requested = (q.get("mode") || "").split(",").map(x => x.trim()).filter(Boolean);
    const stageQ = q.get("stage") || "";
    cardModes = [];
    stage = stageQ;
    if (requested.indexOf("book") >= 0 || stageQ === "book") {
      stage = "book";
      mode = "book";
    } else {
      if (!stage) {
        if (requested.indexOf("sentence") >= 0) stage = "sentence";
        else if (requested.indexOf("readKo2en") >= 0) stage = "read";
        else if (requested.indexOf("en2ko") >= 0 && requested.indexOf("ko2en") < 0 && requested.indexOf("en2en") < 0) stage = "read";
        else stage = "write";
      }
      if (stage === "read") {
        if (requested.indexOf("en2ko") >= 0) cardModes.push("en2ko");
        if (requested.indexOf("readKo2en") >= 0 || requested.indexOf("ko2en") >= 0) cardModes.push("readKo2en");
        if (!cardModes.length) cardModes = ["en2ko", "readKo2en"];
      } else if (stage === "sentence") {
        cardModes = ["sentence"];
      } else {
        stage = "write";
        ["ko2en", "en2en"].forEach(m => { if (requested.indexOf(m) >= 0) cardModes.push(m); });
        if (!cardModes.length) cardModes = ["ko2en", "en2en"];
      }
      mode = cardModes[0];
    }
    selected = [];
    ids.forEach(id => { const u = byId(id); if (u && !selected.includes(u)) selected.push(u); });
    selected.sort((a, b) => ALL.indexOf(a) - ALL.indexOf(b));

    if (!mode && selected.length) {
      location.replace("index.html?units=" + selected.map(u => encodeURIComponent(u.id)).join(","));
      return;
    }
    if (!mode || !MODES[mode] || !selected.length || (mode !== "book" && !selected.some(u => u.kind === "unit"))) {
      $("badSel").classList.remove("hidden");
      return;
    }
    if (mode !== "book") selected = selected.filter(u => u.kind === "unit");
    mixed = selected.length > 1;
    $("studyTitle").textContent = selected.map(u => u.label).join(" + ");
    const modeLabel = mode === "book" ? MODES.book : mode === "sentence" ? STAGES.sentence : (STAGES[stage] + " · " + cardModes.map(m => MODES[m]).join(", "));
    $("studySub").textContent = modeLabel;
    document.title = selected.map(u => u.label).join(", ") + " · " + modeLabel + " · KEW 단어카드";

    if (mode === "book") {
      const order = q.get("order") === "shuffle" ? "shuffle" : "order";
      if (!restoreBook(order)) startBook(order);
    } else {
      WORDS = [];
      selected.forEach(u => (u.words || []).forEach(w => {
        if (stage === "write" && !S.getPass(u.id, w.word).passed) return;
        cardModes.forEach(cm => WORDS.push(Object.assign({ unit: u.id, label: u.label, cardMode: cm }, w)));
      }));
      if (stage === "write" && !WORDS.length) {
        $("badSel").classList.remove("hidden");
        $("badSel").querySelector(".prompt").textContent = "읽기에서 2번 연속 맞힌 단어가 아직 없어요";
        return;
      }
      startCards();
    }
  }

  function unitTag(label) {
    return mixed ? "<span class='unit-tag'>" + esc(label) + "</span>" : "";
  }

  let current = null;
  let session = { done: 0, correct: 0, wrong: 0, timeout: 0, unanswered: 0, missed: [] };

  function sessionKey() { return cardModes.join("+") || mode; }
  function cardKey(w) { return w.unit + ":" + w.word + ":" + w.cardMode; }
  function getLast() {
    const v = S.getLastCard(sessionKey());
    if (v) return v;
    if (selected.length === 1 && cardModes.length === 1) {
      const st = loadUnit(selected[0].id, cardModes[0]);
      if (st.last) return selected[0].id + ":" + st.last + ":" + cardModes[0];
    }
    return null;
  }
  function setLast(card) {
    const v = cardKey(card);
    S.setLastCard(sessionKey(), v);
    S.setUnitLast(card.unit, card.cardMode, card.word);
  }

  // ---------- 하이브리드 라운드 ----------
  // 카드 = 단원+단어+방법. 혼합 방법에서는 단어마다 라운드당 방법 하나를 고릅니다.
  let roundState = null;

  function roundKey() {
    return (stage || "") + "|" + selected.map(u => u.id).join(",") + "|" + cardModes.join("+");
  }
  function wordId(w) { return w.unit + ":" + w.word; }
  function weightOf(unit, mode, word) {
    const r = recOf(unit, mode, word);
    return r.weight == null ? 1 : r.weight;
  }
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function uniqueWords() {
    const seen = {};
    const out = [];
    WORDS.forEach(w => {
      const k = wordId(w);
      if (seen[k]) return;
      seen[k] = true;
      out.push({ unit: w.unit, word: w.word, label: w.label });
    });
    return out;
  }
  // 고른 방법 중 하나를 무작위로 고르되, 그 단어의 비중이 높은 방법을 더 자주 고릅니다.
  function chooseMode(unit, word) {
    if (cardModes.length === 1) return cardModes[0];
    const weights = cardModes.map(m => Math.max(0.1, weightOf(unit, m, word)));
    let total = 0;
    weights.forEach(x => { total += x; });
    let r = Math.random() * total;
    for (let i = 0; i < cardModes.length; i++) {
      r -= weights[i];
      if (r <= 0) return cardModes[i];
    }
    return cardModes[cardModes.length - 1];
  }
  function findCard(key) {
    return WORDS.find(w => cardKey(w) === key) || null;
  }
  function adjacentDup(deck) {
    for (let i = 1; i < deck.length; i++) if (deck[i] === deck[i - 1]) return true;
    return false;
  }
  function spacingOk(deck) {
    const pos = {};
    for (let i = 0; i < deck.length; i++) {
      if (pos[deck[i]] == null) pos[deck[i]] = i;
      else if (i - pos[deck[i]] < MIN_SPACING && deck.length >= MIN_SPACING + 1) return false;
    }
    return true;
  }
  function insertExtra(deck, key) {
    const first = deck.indexOf(key);
    if (first < 0) return;
    const options = [];
    for (let pos = 0; pos <= deck.length; pos++) {
      const newFirst = pos <= first ? first + 1 : first;
      const extraAt = pos;
      const dist = Math.abs(extraAt - newFirst);
      const after = extraAt > newFirst;
      const prev = pos > 0 ? deck[pos - 1] : null;
      const next = pos < deck.length ? deck[pos] : null;
      const adj = prev === key || next === key;
      options.push({ pos: pos, dist: dist, after: after, adj: adj });
    }
    let good = options.filter(o => o.after && o.dist >= MIN_SPACING && !o.adj);
    if (!good.length) {
      const pool = options.filter(o => !o.adj);
      if (!pool.length) return; // 붙여서라도 넣을 자리가 없으면 추가하지 않음
      let best = 0;
      pool.forEach(o => { if (o.dist > best) best = o.dist; });
      good = pool.filter(o => o.dist === best);
      const afters = good.filter(o => o.after);
      if (afters.length) good = afters;
    }
    const pickOne = good[Math.floor(Math.random() * good.length)];
    deck.splice(pickOne.pos, 0, key);
  }
  function placeCard(deck, key) {
    for (let pos = deck.length; pos >= 0; pos--) {
      const prev = pos > 0 ? deck[pos - 1] : null;
      const next = pos < deck.length ? deck[pos] : null;
      if (prev !== key && next !== key) {
        deck.splice(pos, 0, key);
        return;
      }
    }
    deck.push(key);
  }
  function avoidBoundary(deck, prevLast) {
    if (!prevLast || deck.length < 2 || deck[0] !== prevLast) return;
    for (let i = 1; i < deck.length; i++) {
      if (deck[i] === prevLast) continue;
      const copy = deck.slice();
      copy[0] = deck[i];
      copy[i] = deck[0];
      if (copy[0] === prevLast) continue;
      if (adjacentDup(copy)) continue;
      if (!spacingOk(copy)) continue;
      deck.splice(0, deck.length, ...copy);
      return;
    }
    // 바꿀 카드가 없으면 첫 카드를 뒤로 옮깁니다.
    const first = deck.shift();
    for (let pos = 1; pos <= deck.length; pos++) {
      const trial = deck.slice();
      trial.splice(pos, 0, first);
      if (trial[0] === prevLast) continue;
      if (adjacentDup(trial)) continue;
      deck.splice(0, deck.length, ...trial);
      return;
    }
    deck.unshift(first);
  }

  function buildRound(prev) {
    const n = (prev && prev.n ? prev.n : 0) + 1;
    const prevLast = prev && prev.queue && prev.queue.length ? prev.queue[prev.queue.length - 1] : (prev && prev.prevLast) || null;
    const chosen = uniqueWords().map(w => {
      const cm = chooseMode(w.unit, w.word);
      const rec = recOf(w.unit, cm, w.word);
      return {
        key: w.unit + ":" + w.word + ":" + cm,
        weight: rec.weight == null ? 1 : rec.weight,
        lastSeen: rec.lastSeenRound
      };
    });
    const included = [];
    const skipped = [];
    chosen.forEach(c => {
      if (c.weight <= KNOWN_WEIGHT && c.lastSeen != null) {
        const gap = n - c.lastSeen;
        if (gap < KNOWN_EVERY && gap < KNOWN_MAX_GAP) { skipped.push(c); return; }
      }
      included.push(c);
    });
    const deck = shuffle(included.map(c => c.key));
    const base = deck.slice();
    base.forEach(key => {
      const c = included.find(x => x.key === key);
      if (c && c.weight >= WEAK_WEIGHT) insertExtra(deck, key);
    });
    if (deck.length < MIN_ROUND && skipped.length) {
      skipped.sort((a, b) => a.weight - b.weight || Math.random() - 0.5);
      for (let i = 0; i < skipped.length && deck.length < MIN_ROUND; i++) placeCard(deck, skipped[i].key);
    }
    avoidBoundary(deck, prevLast);
    // 혹시 남은 연속 중복이 있으면 뒤쪽 카드를 옮깁니다.
    for (let i = 1; i < deck.length; i++) {
      if (deck[i] !== deck[i - 1]) continue;
      const key = deck[i];
      deck.splice(i, 1);
      let placed = false;
      for (let pos = i + 1; pos <= deck.length; pos++) {
        const trial = deck.slice();
        trial.splice(pos, 0, key);
        if (!adjacentDup(trial) && trial[0] !== prevLast) { deck.splice(0, deck.length, ...trial); placed = true; break; }
      }
      if (!placed) deck.splice(i, 0, key);
    }
    return { n: n, queue: deck, index: 0, prevLast: prevLast, knownWords: uniqueWords().map(w => wordId(w)) };
  }

  function saveRound() {
    if (!roundState) return;
    S.setRoundState(roundKey(), roundState);
  }

  function ensureRound() {
    const saved = S.getRoundState(roundKey());
    if (saved && saved.queue && saved.queue.length && saved.index < saved.queue.length && saved.queue.every(k => findCard(k))) {
      roundState = saved;
      // 쓰기를 이어갈 때, 그 사이 읽기를 새로 통과한 단어를 이번 라운드 끝에 추가합니다.
      if (stage === "write") {
        const known = saved.knownWords || saved.queue.map(k => k.split(":").slice(0, 2).join(":"));
        let added = false;
        uniqueWords().forEach(w => {
          const id = w.unit + ":" + w.word;
          if (known.indexOf(id) >= 0) return;
          const cm = chooseMode(w.unit, w.word);
          saved.queue.push(w.unit + ":" + w.word + ":" + cm);
          known.push(id);
          added = true;
        });
        saved.knownWords = known;
        if (added) saveRound();
      }
      return;
    }
    const prev = saved && saved.queue && saved.queue.length ? { n: saved.n, queue: saved.queue, prevLast: saved.queue[saved.queue.length - 1] } : saved;
    roundState = buildRound(prev);
    saveRound();
  }

  function showCurrent() {
    cardGraded = false;
    cardAnswerState = null;
    if (activeSessionId && mode !== "book" && activeRunning) saveCardProgress();
    const key = roundState.queue[roundState.index];
    current = findCard(key);
    if (!current) {
      roundState = buildRound(roundState);
      current = findCard(roundState.queue[0]);
    }
    setLast(current);
    const parts = key.split(":");
    S.markSeen(current.unit, current.cardMode, current.word, roundState.n);
    renderQuestion();
    renderStats();
  }

  // 표시용 집계. 틀림 = 오답 + 시간초과. 미응답은 별도입니다.
  function outcomeText(correct, wrong, timeout, unanswered) {
    correct = Number(correct) || 0;
    wrong = Number(wrong) || 0;
    timeout = Number(timeout) || 0;
    unanswered = Number(unanswered) || 0;
    return "맞음 " + correct + " · 틀림 " + (wrong + timeout) + " (오답 " + wrong + " · 시간초과 " + timeout + ") · 미응답 " + unanswered;
  }
  function testOutcome(t) {
    const correct = Number(t.correct != null ? t.correct : t.score) || 0;
    const wrong = Number(t.wrong) || 0;
    const timeout = Number(t.timeout) || 0;
    const unanswered = Number(t.unanswered) || 0;
    const total = correct + wrong + timeout;
    return {
      correct: correct, total: total,
      percent: total ? Math.round(correct / total * 100) : null,
      text: outcomeText(correct, wrong, timeout, unanswered)
    };
  }
  function outcomeDetail(r, cols) {
    const wrong = r.wrong || 0, timeout = r.timeout || 0, unanswered = r.unanswered || 0;
    if (!wrong && !timeout && !unanswered) return "";
    return "<tr class='outcome-detail" + (wrong ? " had-wrong" : "") + "'><td colspan='" + cols + "'>" +
      "<span>오답 " + Math.max(0, wrong - timeout) + "</span> · <span>시간초과 " + timeout + "</span> · <span>미응답 " + unanswered + "</span></td></tr>";
  }

  function renderStats() {
    let html = "<div class='stats'>이번 연습: " + session.done + "장 · " + outcomeText(session.correct, session.wrong, session.timeout, session.unanswered) + "</div>";
    const multiMode = cardModes.length > 1;
    const cols = 3 + (mixed ? 1 : 0) + (multiMode ? 1 : 0);
    html += "<details><summary>단어별 기록</summary><table class='wordstats'><tr>" + (mixed ? "<th>단원</th>" : "") + (multiMode ? "<th>방법</th>" : "") + "<th>단어</th><th>맞음</th><th>틀림</th></tr>";
    WORDS.forEach(w => {
      const r = recOf(w.unit, w.cardMode, w.word);
      html += "<tr" + ((r.wrong || r.unanswered) ? " class='has-detail'" : "") + ">" + (mixed ? "<td>" + esc(w.label) + "</td>" : "") + (multiMode ? "<td>" + esc(MODES[w.cardMode]) + "</td>" : "") + "<td>" + esc(w.word) + "</td><td>" + (r.correct || 0) + "</td><td>" + (r.wrong || 0) + "</td></tr>";
      html += outcomeDetail(r, cols);
    });
    html += "</table></details>";
    $("stats").innerHTML = html;
  }

  let cardGraded = false;
  function nextCard() {
    if (!roundState) ensureRound();
    showCurrent();
  }

  function advanceRound() {
    roundState.index += 1;
    if (roundState.index >= roundState.queue.length) {
      const finished = roundState;
      roundState = buildRound({ n: finished.n, queue: finished.queue });
    }
    saveRound();
    showCurrent();
  }

  function roundIndicator() {
    if (!roundState) return "";
    const k = Math.min(TEST_LENGTH, session.done + 1);
    return "<div class='round-ind'>테스트 " + k + "/" + TEST_LENGTH + " · 라운드 " + roundState.n + " · " + (roundState.index + 1) + "/" + roundState.queue.length + "</div>";
  }

  function renderQuestion() {
    const w = current;
    const cm = w.cardMode;
    let html = roundIndicator() + "<div class='section'>" + unitTag(w.label) + esc(MODES[cm]) + "</div>";
    if (cm === "ko2en") {
      html += "<div class='pos'>" + esc(w.pos) + "</div>";
      html += "<div class='prompt'>" + esc(w.ko) + "</div>";
      html += "<div class='blanks' id='blanks'>" + esc(underline(w.word)) + "</div>";
    } else if (cm === "readKo2en") {
      html += "<div class='pos'>" + esc(w.pos) + "</div>";
      html += "<div class='prompt'>" + esc(w.ko) + "</div>";
    } else if (cm === "en2en" || cm === "sentence") {
      html += "<div class='pos'>" + esc(w.pos) + "</div>";
      html += "<div class='prompt'>" + esc(w.en) + "</div>";
      html += "<div class='example'>" + esc(blankExample(w.example, w.word)) + "</div>";
      html += "<div class='blanks'>" + esc(underline(w.word)) + "</div>";
    } else {
      html += "<div class='pos'>" + esc(w.pos) + "</div>";
      html += "<div class='answer-word'>" + esc(w.word) + "</div>";
    }
    html += "<div class='row'><button class='big primary' id='reveal'>정답 확인</button></div>";
    html = "<div class='timer' id='timerBox'><div class='timer-bar'><div class='timer-fill' id='timerFill'></div></div><div class='timer-sec' id='timerSec'></div></div>" + html;
    $("card").innerHTML = html;
    $("reveal").onclick = () => { stopTimer(); renderAnswer(false); };
    startTimer();
  }

  let timerId = null;
  let timedOut = false;
  function stopTimer() {
    if (timerId) { clearInterval(timerId); timerId = null; }
  }
  function startTimer() {
    stopTimer();
    timedOut = false;
    if (!$("timerBox")) return;
    const total = timerSeconds(current.cardMode, current);
    const end = Date.now() + total * 1000;
    const tick = () => {
      const left = Math.max(0, (end - Date.now()) / 1000);
      if ($("timerSec")) $("timerSec").textContent = Math.ceil(left) + "초";
      if ($("timerFill")) {
        $("timerFill").style.width = (left / total * 100) + "%";
        $("timerBox").classList.toggle("low", left <= 3);
      }
      if (left <= 0) {
        stopTimer();
        renderAnswer(true);
      }
    };
    tick();
    timerId = setInterval(tick, 100);
  }

  function renderAnswer(timeout) {
    stopTimer();
    if (leavingSession) return;
    timedOut = !!timeout;
    cardAnswerState = { key: roundState.queue[roundState.index], timeout: !!timeout };
    saveCardProgress();
    const w = current;
    let html = roundIndicator() + "<div class='section'>" + unitTag(w.label) + "정답</div>";
    if (timedOut) html += "<div class='timeout-msg'>시간 초과</div><div class='timeout-note'>시간이 지나서 이 카드는 틀린 것으로 기록돼요.</div>";
    html += "<div class='answer-word'>" + esc(w.word) + "</div>";
    html += "<div class='ko'>" + esc(w.ko) + "</div>";
    html += "<p><span class='pos'>" + esc(w.pos) + "</span></p>";
    html += "<div class='prompt' style='font-size:24px'>" + esc(w.en) + "</div>";
    html += "<div class='example'>" + esc(w.example) + "</div>";
    html += "<div class='row'><button class='big ghost' id='speakA'>🔊 듣기</button></div>";
    html += "<div class='row'><button class='big ok' id='got'>맞았어요</button><button class='big bad' id='miss'>틀렸어요</button></div>";
    html = "<div class='timer answer-timer' id='answerTimerBox'><div class='timer-bar'><div class='timer-fill' id='answerTimerFill'></div></div><div class='timer-sec' id='answerTimerSec'></div></div>" + html;
    $("card").innerHTML = html;
    $("speakA").onclick = () => speak(w.word + ". " + w.example);
    $("got").onclick = () => grade(true);
    $("miss").onclick = () => grade(false);
    speak(w.word);
    startAnswerTimer();
  }

  let answerTimerId = null;
  let answerLeftMs = 0;
  let answerEnd = 0;
  let answerRunning = false;

  function stopAnswerTimer() {
    if (answerTimerId) { clearInterval(answerTimerId); answerTimerId = null; }
    answerRunning = false;
  }
  function paintAnswerTimer() {
    const left = Math.max(0, (answerEnd - Date.now()) / 1000);
    if ($("answerTimerSec")) $("answerTimerSec").textContent = Math.ceil(left) + "초";
    if ($("answerTimerFill")) $("answerTimerFill").style.width = (left / ANSWER_SCREEN_SECONDS * 100) + "%";
    if (left <= 0) {
      stopAnswerTimer();
      grade(false, true);
    }
  }
  function runAnswerTimer() {
    if (answerTimerId) clearInterval(answerTimerId);
    answerEnd = Date.now() + answerLeftMs;
    answerRunning = true;
    answerTimerId = setInterval(() => {
      answerLeftMs = Math.max(0, answerEnd - Date.now());
      paintAnswerTimer();
    }, 100);
    paintAnswerTimer();
  }
  function startAnswerTimer() {
    stopAnswerTimer();
    answerLeftMs = ANSWER_SCREEN_SECONDS * 1000;
    if (document.hidden) {
      answerRunning = true;
      if ($("answerTimerSec")) $("answerTimerSec").textContent = ANSWER_SCREEN_SECONDS + "초";
      return;
    }
    runAnswerTimer();
  }
  document.addEventListener("visibilitychange", () => {
    if (!answerRunning || !$("answerTimerBox")) return;
    if (document.hidden) {
      if (answerTimerId) {
        answerLeftMs = Math.max(0, answerEnd - Date.now());
        clearInterval(answerTimerId);
        answerTimerId = null;
      }
    } else if (!answerTimerId) {
      runAnswerTimer();
    }
  });

  function grade(ok, unanswered) {
    if (leavingSession || cardGraded) return;
    cardGraded = true;
    stopAnswerTimer();
    const rec = Object.assign({}, recOf(current.unit, current.cardMode, current.word));
    if (timedOut) {
      // 시간 초과한 카드는 맞았어요를 눌러도 틀린 것으로 비중을 계산합니다.
      rec.timeout = (rec.timeout || 0) + 1;
      rec.wrong = (rec.wrong || 0) + 1;
      rec.weight = Math.min(2, Math.max(1, (rec.weight || 1) * 2));
      session.timeout = (session.timeout || 0) + 1;
    } else if (ok) {
      rec.correct = (rec.correct || 0) + 1;
      rec.weight = Math.max(0.1, (rec.weight || 1) / 2);
      session.correct += 1;
    } else if (unanswered) {
      // 미응답은 맞음/틀림이 아니며 비중과 읽기 연속 횟수를 바꾸지 않습니다.
      rec.unanswered = (rec.unanswered || 0) + 1;
      session.unanswered = (session.unanswered || 0) + 1;
    } else {
      rec.wrong = (rec.wrong || 0) + 1;
      rec.weight = Math.min(2, Math.max(1, (rec.weight || 1) * 2));
      session.wrong += 1;
    }
    S.saveWord(current.unit, current.cardMode, current.word, rec);
    if (stage === "read" && (timedOut || !unanswered)) {
      const ps = S.getPass(current.unit, current.word);
      if (timedOut || !ok) {
        if (!ps.passed) S.setPass(current.unit, current.word, { passed: false, streak: 0 });
      } else {
        const streak = (ps.streak || 0) + 1;
        S.setPass(current.unit, current.word, { passed: ps.passed || streak >= READ_PASS_STREAK, streak: streak });
      }
    }
    session.done += 1;
    if (timedOut || (!ok && !unanswered)) {
      session.missed.push({ unit: current.unit, label: current.label, word: current.word, ko: current.ko, mode: current.cardMode });
    }
    if (session.done >= TEST_LENGTH) {
      clearActive();
      finishTest();
      return;
    }
    advanceRound();
  }

  function advancePosition() {
    roundState.index += 1;
    if (roundState.index >= roundState.queue.length) {
      const finished = roundState;
      roundState = buildRound({ n: finished.n, queue: finished.queue });
    }
    saveRound();
  }

  function finishTest() {
    stopAnswerTimer();
    stopTimer();
    advancePosition();
    const correct = session.correct;
    const timeout = session.timeout || 0;
    const unanswered = session.unanswered || 0;
    const missedOnly = session.wrong || 0;
    const total = TEST_LENGTH;
    const answered = correct + missedOnly + timeout;
    const percent = answered ? Math.round(correct / answered * 100) : null;
    const result = {
      id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8),
      at: new Date().toISOString(),
      units: selected.map(u => u.id),
      unitLabels: selected.map(u => u.label),
      modes: cardModes.slice(),
      stage: stage,
      stageLabel: STAGES[stage] || "",
      score: correct,
      total: total,
      percent: percent,
      correct: correct,
      wrong: missedOnly,
      timeout: timeout,
      unanswered: unanswered,
      missed: session.missed.slice()
    };
    S.addTest(result);
    renderResult(result);
  }

  let resultTimerId = null;
  let resultLeftMs = 0;
  let resultEnd = 0;
  let resultRunning = false;

  function stopResultTimer() {
    if (resultTimerId) { clearInterval(resultTimerId); resultTimerId = null; }
    resultRunning = false;
  }
  function paintResultTimer() {
    const left = Math.max(0, (resultEnd - Date.now()) / 1000);
    if ($("resultTimerSec")) $("resultTimerSec").textContent = Math.ceil(left) + "초";
    if ($("resultTimerFill")) $("resultTimerFill").style.width = (left / RESULT_SCREEN_SECONDS * 100) + "%";
    if (left <= 0) {
      stopResultTimer();
      location.href = "index.html";
    }
  }
  function runResultTimer() {
    if (resultTimerId) clearInterval(resultTimerId);
    resultEnd = Date.now() + resultLeftMs;
    resultRunning = true;
    resultTimerId = setInterval(() => {
      resultLeftMs = Math.max(0, resultEnd - Date.now());
      paintResultTimer();
    }, 100);
    paintResultTimer();
  }
  function startResultTimer() {
    stopResultTimer();
    resultLeftMs = RESULT_SCREEN_SECONDS * 1000;
    if (document.hidden) {
      resultRunning = true;
      if ($("resultTimerSec")) $("resultTimerSec").textContent = RESULT_SCREEN_SECONDS + "초";
      return;
    }
    runResultTimer();
  }
  document.addEventListener("visibilitychange", () => {
    if (!resultRunning || !$("resultTimerBox")) return;
    if (document.hidden) {
      if (resultTimerId) {
        resultLeftMs = Math.max(0, resultEnd - Date.now());
        clearInterval(resultTimerId);
        resultTimerId = null;
      }
    } else if (!resultTimerId) {
      runResultTimer();
    }
  });

  function renderResult(result) {
    let html = "<div class='timer result-timer' id='resultTimerBox'><div class='timer-bar'><div class='timer-fill' id='resultTimerFill'></div></div><div class='timer-sec' id='resultTimerSec'></div></div>";
    html += "<div class='section'>테스트 결과</div>";
    const score = testOutcome(result);
    html += "<div class='result-score'>" + score.correct + "/" + score.total + " <span>" + (score.percent == null ? "—" : score.percent + "%") + "</span></div>";
    html += "<div class='result-counts'>" + score.text + "</div>";
    html += "<div class='missed-title'>틀린 단어</div>";
    if (!result.missed.length) html += "<p class='missed-empty'>틀린 단어가 없어요.</p>";
    else {
      html += "<ul class='missed-list'>";
      result.missed.forEach(m => {
        html += "<li>" + (mixed ? "<span class='unit-tag'>" + esc(m.label) + "</span> " : "") + "<b>" + esc(m.word) + "</b> <span>" + esc(m.ko) + "</span></li>";
      });
      html += "</ul>";
    }
    $("card").innerHTML = html;
    $("card").classList.add("result-card");
    const stats = $("stats");
    if (stats) stats.innerHTML = "";
    const quiz = $("quiz");
    if (quiz) quiz.classList.add("showing-result");
    startResultTimer();
  }

  function startCards() {
    $("quiz").classList.remove("hidden");
    session = { done: 0, correct: 0, wrong: 0, timeout: 0, unanswered: 0, missed: [] };
    activeSessionId = sessionIdentity("");
    const saved = readActive();
    let restoredAnswer = null;
    if (saved && saved.type === "cards" && saved.session && Number.isInteger(saved.session.done) &&
        saved.session.done >= 0 && saved.session.done < TEST_LENGTH && Array.isArray(saved.session.missed)) {
      session = Object.assign(session, saved.session);
      restoredAnswer = saved.answer;
    }
    nextCard();
    if (restoredAnswer && current && restoredAnswer.key === roundState.queue[roundState.index]) {
      renderAnswer(!!restoredAnswer.timeout);
    } else {
      saveCardProgress();
    }
    window.KEWRound = {
      constants: { WEAK_WEIGHT: WEAK_WEIGHT, KNOWN_WEIGHT: KNOWN_WEIGHT, KNOWN_EVERY: KNOWN_EVERY, KNOWN_MAX_GAP: KNOWN_MAX_GAP, MIN_SPACING: MIN_SPACING, MIN_ROUND: MIN_ROUND },
      buildRound: function (prev) { return buildRound(prev); },
      state: function () { return roundState; }
    };
  }

  // ===== 진행 중인 공부: 새로고침해도 이 기기에서 이어가기 =====
  const ACTIVE_KEY = "kew-cards-active-sessions-v1";
  let activeSessionId = null;
  let activeRunning = false;
  let leavingSession = false;
  let savedBookAnswers = {};
  let cardAnswerState = null;

  function activeSessions() {
    try {
      const v = JSON.parse(localStorage.getItem(ACTIVE_KEY) || "{}");
      return v && typeof v === "object" && !Array.isArray(v) ? v : {};
    } catch (e) { return {}; }
  }
  function writeActiveSessions(all) {
    try {
      if (Object.keys(all).length) localStorage.setItem(ACTIVE_KEY, JSON.stringify(all));
      else localStorage.removeItem(ACTIVE_KEY);
    } catch (e) {}
  }
  function sessionLearner() {
    try { return localStorage.getItem("kew-cards-learner") || "세연"; } catch (e) { return "세연"; }
  }
  function sessionIdentity(order) {
    return JSON.stringify([sessionLearner(), stage, selected.map(u => u.id), mode === "book" ? ["book"] : cardModes, mode === "book" ? order : ""]);
  }
  function saveActive(data) {
    if (!activeSessionId || leavingSession) return;
    const all = activeSessions();
    all[activeSessionId] = Object.assign({ version: 1, units: selected.map(u => u.id), savedAt: Date.now() }, data);
    writeActiveSessions(all);
    activeRunning = true;
  }
  function clearActive() {
    if (activeSessionId) {
      const all = activeSessions();
      delete all[activeSessionId];
      writeActiveSessions(all);
    }
    activeRunning = false;
  }
  function readActive() {
    if (!activeSessionId) return null;
    const v = activeSessions()[activeSessionId];
    return v && v.version === 1 ? v : null;
  }
  function saveBookProgress() {
    saveActive({
      type: "book",
      order: bOrder,
      questions: EXQ.map(q => q.qid),
      index: bIndex,
      answers: savedBookAnswers,
      score: bScore,
      wrong: bWrong.slice(),
      retryWrong: !!bSubset
    });
  }
  function restoreBook(order) {
    activeSessionId = sessionIdentity(order);
    const v = readActive();
    if (!v) return false;
    try {
      const lookup = {};
      buildQuestions("order").forEach(q => { lookup[q.qid] = q; });
      if (v.type !== "book" || v.order !== order || !Array.isArray(v.questions) || !v.questions.length ||
          !v.questions.every(k => lookup[k]) || new Set(v.questions).size !== v.questions.length ||
          !Number.isInteger(v.index) || v.index < 0 || v.index >= v.questions.length ||
          !v.answers || typeof v.answers !== "object" || !Array.isArray(v.wrong)) throw new Error("invalid");
      for (const [idx, choice] of Object.entries(v.answers)) {
        const n = Number(idx);
        if (!Number.isInteger(n) || n < 0 || n > v.index || !Number.isInteger(choice) || choice < 0 || choice >= lookup[v.questions[n]].options.length) throw new Error("invalid answer");
      }
      if (!v.wrong.every(i => Number.isInteger(i) && i >= 0 && i <= v.index)) throw new Error("invalid wrong");
      bOrder = order;
      EXQ = v.questions.map(k => lookup[k]);
      bSubset = v.retryWrong ? EXQ.slice() : null;
      bScored = false;
      bIndex = v.index;
      savedBookAnswers = Object.assign({}, v.answers);
      bScore = EXQ.reduce((n, q, i) => n + (savedBookAnswers[i] === q.answer ? 1 : 0), 0);
      bWrong = v.wrong.slice();
      bAnswered = false;
      $("book").classList.remove("hidden");
      renderBook();
      return true;
    } catch (e) {
      clearActive();
      return false;
    }
  }
  function saveCardProgress() {
    if (session.done >= TEST_LENGTH) { clearActive(); return; }
    saveActive({ type: "cards", session: session, answer: cardAnswerState });
  }

  let EXQ = [];
  let bIndex = 0;
  let bScore = 0;
  let bAnswered = false;
  let bWrong = [];
  let bOrder = "order";

  function buildQuestions(order) {
    const qs = [];
    selected.forEach(u => (u.exercises || []).forEach((q, qi) => qs.push(Object.assign({ unit: u.id, label: u.label, qid: u.id + ":" + qi }, q))));
    if (order === "shuffle") {
      for (let i = qs.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [qs[i], qs[j]] = [qs[j], qs[i]];
      }
    }
    return qs;
  }

  let bSubset = null;     // 틀린 문제만 다시 풀 때 쓰는 문제 목록
  let bScored = false;

  function startBook(order, subset) {
    if (order) bOrder = order;
    bSubset = subset || null;
    EXQ = bSubset ? bSubset.slice() : buildQuestions(bOrder);
    bScored = false;
    bIndex = 0; bScore = 0; bAnswered = false; bWrong = [];
    savedBookAnswers = {};
    activeSessionId = sessionIdentity(bOrder);
    saveBookProgress();
    $("book").classList.remove("hidden");
    renderBook();
  }

  function renderBook() {
    const qs = EXQ;
    if (bIndex >= qs.length) {
      clearActive();
      if (!bScored) {
        bScored = true;
        if (!bSubset) {
          selected.forEach(u => {
            const total = qs.filter(q => q.unit === u.id).length;
            if (!total) return;
            const wrong = bWrong.filter(i => qs[i].unit === u.id).length;
            S.recordScore(u.id, total - wrong, total);
          });
        }
      }
      let html = "<div class='section'>끝!" + (bSubset ? " (틀린 문제만 다시)" : "") + "</div>";
      html += "<div class='answer-word'>" + bScore + " / " + qs.length + "</div>";
      html += "<div class='history'><b>책 문제 기록</b><ul class='perscore'>";
      selected.forEach(u => {
        const h = S.getBook(u.id);
        const fmt = (x) => x ? x.score + " / " + x.total : "아직 없음";
        html += "<li>" + esc(u.label) + ": 최고 " + fmt(h.best) + " · 최근 " + fmt(h.last) + (h.attempts ? " · " + h.attempts + "번 풂" : "") + "</li>";
      });
      html += "</ul></div>";
      if (selected.length > 1) {
        html += "<ul class='perscore'>";
        selected.forEach(u => {
          const total = qs.filter(q => q.unit === u.id).length;
          const wrong = bWrong.filter(i => qs[i].unit === u.id).length;
          html += "<li>" + esc(u.label) + ": " + (total - wrong) + " / " + total + "</li>";
        });
        html += "</ul>";
      }
      if (bWrong.length) {
        html += "<p>틀린 문제</p><ul>";
        bWrong.forEach(i => {
          const q = qs[i];
          html += "<li>" + (mixed ? "<b>" + esc(q.label) + "</b> · " : "") + esc(q.section) + " — " + esc(q.prompt) + "<br>정답: " + esc(q.options[q.answer]) + "</li>";
        });
        html += "</ul>";
      } else {
        html += "<p>모두 맞았어요!</p>";
      }
      html += "<div class='row'>";
      if (bWrong.length) html += "<button class='big bad' id='retryWrong'>틀린 문제만 다시</button>";
      html += "<button class='big primary' id='retry'>다시 풀기</button><a class='big ghost btnlink' href='index.html'>처음으로</a></div>";
      $("bookcard").innerHTML = html;
      $("retry").onclick = () => startBook(null, null);
      if ($("retryWrong")) {
        const missed = bWrong.map(i => qs[i]);
        $("retryWrong").onclick = () => startBook(null, missed);
      }
      return;
    }
    const q = qs[bIndex];
    let html = "<div class='section'>" + unitTag(q.label) + esc(q.section) + " · " + (bIndex + 1) + " / " + qs.length + "</div>";
    if (q.passage) html += "<div class='passage'>" + esc(q.passage) + "</div>";
    html += "<div class='prompt'>" + esc(q.prompt) + "</div>";
    html += "<div class='opts'>";
    q.options.forEach((o, i) => {
      html += "<button class='opt' data-i='" + i + "'>" + esc(o) + "</button>";
    });
    html += "</div><div class='feedback' id='fb'></div>";
    html += "<div class='row hidden' id='nextrow'><button class='big primary' id='bnext'>" + (bIndex + 1 >= qs.length ? "결과 보기" : "다음") + "</button></div>";
    $("bookcard").innerHTML = html;
    bAnswered = false;
    function showBookAnswer(i) {
      const ok = i === q.answer;
      Array.from(document.querySelectorAll("#bookcard .opt")).forEach(b => {
        b.disabled = true;
        const bi = Number(b.getAttribute("data-i"));
        if (bi === q.answer) b.classList.add("correct");
        else if (bi === i) b.classList.add("wrong");
      });
      $("fb").textContent = ok ? "맞았어요!" : "틀렸어요. 정답: " + q.options[q.answer];
      $("fb").style.color = ok ? "#1f9d55" : "#d64545";
      $("nextrow").classList.remove("hidden");
    }
    Array.from(document.querySelectorAll("#bookcard .opt")).forEach(btn => {
      btn.onclick = () => {
        if (bAnswered || leavingSession) return;
        bAnswered = true;
        const i = Number(btn.getAttribute("data-i"));
        const ok = i === q.answer;
        if (ok) bScore += 1; else bWrong.push(bIndex);
        savedBookAnswers[bIndex] = i;
        S.recordAnswer(q.unit, q.qid, ok);
        saveBookProgress();
        showBookAnswer(i);
      };
    });
    if (Object.prototype.hasOwnProperty.call(savedBookAnswers, bIndex)) {
      bAnswered = true;
      showBookAnswer(savedBookAnswers[bIndex]);
    }
    $("bnext").onclick = () => {
      if (!bAnswered || leavingSession) return;
      bIndex += 1;
      if (bIndex >= qs.length) clearActive();
      else saveBookProgress();
      renderBook();
    };
  }


  // ================= records page =================
  function initRecords() {
    const root = $("recordsRoot");
    let sortWrong = true;
    const cardModes = ["en2ko", "readKo2en", "sentence", "ko2en", "en2en"];

    function fmtScore(x) { return x ? x.score + " / " + x.total : "-"; }
    function fmtTime(t) {
      if (!t) return "";
      const d = new Date(t);
      if (isNaN(d)) return "";
      const p = (n) => String(n).padStart(2, "0");
      return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
    }

    const openRecords = new Set(["group-0"]);
    function compactRecords() {
      function fold(key, title, mini, cls) {
        const d = document.createElement("details");
        d.className = cls;
        d.setAttribute("data-rec", key);
        d.open = openRecords.has(key);
        const sm = document.createElement("summary");
        const t = document.createElement("span");
        t.className = "rec-title"; t.textContent = title;
        const m = document.createElement("span");
        m.className = "rec-mini"; m.textContent = mini;
        sm.append(t, m); d.append(sm);
        d.addEventListener("toggle", () => {
          if (!d.isConnected) return;
          if (d.open) openRecords.add(key); else openRecords.delete(key);
        });
        return d;
      }
      const recent = $("recentTests");
      if (recent) {
        const h = recent.querySelector("h2");
        const n = recent.querySelectorAll(".test-list li").length;
        const d = fold("recent", "최근 테스트", n + "개", "rec-detail");
        h.remove();
        while (recent.firstChild) d.appendChild(recent.firstChild);
        recent.appendChild(d);
      }
      const groups = new Map();
      Array.from(root.querySelectorAll("section.rec-unit")).forEach(sec => {
        const u = byId(sec.getAttribute("data-unit"));
        if (!u) return;
        let name = "기타";
        if (u.group) name = String(u.group);
        else {
          const n = parseInt(u.kind === "unit" ? u.id : (u.covers || ""), 10);
          if (n) { const start = Math.floor((n - 1) / 10) * 10 + 1; name = start + "-" + (start + 9); }
        }
        if (!groups.has(name)) {
          const g = fold("group-" + groups.size, "Unit " + name, "", "card rec-group");
          g.setAttribute("data-group", name);
          groups.set(name, g);
          root.appendChild(g);
        }
        const head = sec.querySelector(".pick-head");
        const h2 = head.querySelector("h2");
        h2.remove();
        head.classList.add("rec-reset");
        let mini = "책 문제";
        if (u.kind === "unit") {
          mini = "쓰기 가능 " + S.countPassed(u.id, (u.words || []).map(w => w.word)) + "/" + (u.words || []).length;
          const p = Array.from(sec.children).find(e => e.tagName === "P" && e.textContent.indexOf("쓰기 가능") === 0);
          if (p) p.remove();
        }
        const d = fold("unit:" + u.id, u.label, mini, "rec-detail");
        while (sec.firstChild) d.appendChild(sec.firstChild);
        sec.classList.remove("card");
        sec.appendChild(d);
        groups.get(name).appendChild(sec);
      });
    }

    function render() {
      const blob = S.getBlob();
      let html = "<p class='sub'>이름: " + esc(blob.learner || "세연") + (blob.updatedAt ? " · 마지막 기록 " + esc(fmtTime(blob.updatedAt)) : "") + "</p>";
      html += "<div class='row'><button class='big ghost' id='sortBtn'>정렬: " + (sortWrong ? "많이 틀린 순" : "책 순서") + "</button><button class='big bad' id='resetAll'>전체 기록 초기화</button></div>";
      const tests = (blob.tests || []).slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 20);
      html += "<section class='card' id='recentTests'><h2>최근 테스트</h2>";
      if (!tests.length) html += "<p class='sub'>아직 끝난 테스트가 없어요.</p>";
      else {
        html += "<ul class='test-list'>";
        tests.forEach(t => {
          const units = (t.unitLabels || t.units || []).join(", ");
          const inferred = t.stageLabel || ((t.modes || []).indexOf("sentence") >= 0 ? "문장 적용" : (t.modes || []).indexOf("readKo2en") >= 0 || ((t.modes || []).indexOf("en2ko") >= 0 && (t.modes || []).indexOf("ko2en") < 0 && (t.modes || []).indexOf("en2en") < 0) ? "읽기" : "쓰기");
          const modes = (t.stage === "sentence" || (t.modes || []).indexOf("sentence") >= 0) ? "문장 적용" : inferred + " · " + (t.modes || []).map(m => MODES[m] || m).join(", ");
          const missed = (t.missed || []).map(m => m.word + " " + m.ko).join(", ");
          html += "<li><div><b>" + esc(fmtTime(t.at)) + "</b> · " + esc(units) + " · " + esc(modes) + "</div>";
          const score = testOutcome(t);
          html += "<div class='test-counts'><b>" + score.correct + "/" + score.total + " (" + (score.percent == null ? "—" : score.percent + "%") + ")</b><br>" + score.text + "</div>";
          html += "<div class='test-missed'>틀린 단어: " + (missed ? esc(missed) : "없음") + "</div></li>";
        });
        html += "</ul>";
      }
      html += "</section>";

      ALL.forEach(u => {
        html += "<section class='card rec-unit' data-unit='" + esc(u.id) + "'>";
        html += "<div class='pick-head'><h2>" + esc(u.label) + "</h2><button class='smallbtn ghost reset-unit' data-unit='" + esc(u.id) + "'>이 단원 기록 초기화</button></div>";

        if (u.kind === "unit") {
          const passedN = S.countPassed(u.id, (u.words || []).map(w => w.word));
          html += "<p class='sub'>쓰기 가능 " + passedN + "/" + (u.words || []).length + "</p>";
          [["읽기", ["en2ko", "readKo2en"]], ["문장 적용", ["sentence"]], ["쓰기", ["ko2en", "en2en"]]].forEach(group => {
            html += "<h3 class='stage-head'>" + group[0] + "</h3>";
            group[1].forEach(m => {
              const st = S.getCardUnit(u.id, m);
              let rows = (u.words || []).map(w => {
                const r = st.words[w.word] || { weight: 1, correct: 0, wrong: 0 };
                return { word: w.word, correct: r.correct || 0, wrong: r.wrong || 0, timeout: r.timeout || 0, unanswered: r.unanswered || 0, weight: r.weight == null ? 1 : r.weight, passed: !!S.getPass(u.id, w.word).passed };
              });
              const tc = rows.reduce((a, r) => a + r.correct, 0);
              const tw = rows.reduce((a, r) => a + r.wrong, 0);
              const tt = rows.reduce((a, r) => a + r.timeout, 0);
              const tu = rows.reduce((a, r) => a + r.unanswered, 0);
              if (sortWrong) rows = rows.map((r, i) => [r, i]).sort((a, b) => (b[0].wrong - a[0].wrong) || (a[1] - b[1])).map(x => x[0]);
              html += "<details class='rec-mode'" + (tc + tw + tu ? " open" : "") + "><summary><span class='mode-summary-name'>" + esc(MODES[m]) + "</span><span class='outcome-summary'>" + outcomeText(tc, Math.max(0, tw - tt), tt, tu) + "</span></summary>";
              html += "<table class='wordstats outcome-table records-outcomes'><colgroup><col class='col-pass'><col class='col-word'><col class='col-count'><col class='col-count'><col class='col-weight'></colgroup><tr><th>통과</th><th>단어</th><th>맞음</th><th>틀림</th><th>비중</th></tr>";
              rows.forEach(r => {
                const detail = outcomeDetail(r, 5);
                html += "<tr class='" + (r.wrong ? "had-wrong " : "") + (detail ? "has-detail" : "") + "'><td>" + (r.passed ? "✓" : "") + "</td><td>" + esc(r.word) + "</td><td>" + r.correct + "</td><td>" + r.wrong + "</td><td>" + (Math.round(r.weight * 100) / 100) + "</td></tr>";
                html += detail;
              });
              html += "</table><div class='row'><button class='smallbtn ghost reset-um' data-unit='" + esc(u.id) + "' data-mode='" + m + "'>이 방법 기록 초기화</button></div></details>";
            });
          });
        }

        const bk = S.getBook(u.id);
        const qs = u.exercises || [];
        let answered = 0;
        qs.forEach((q, i) => { if (bk.questions && bk.questions[u.id + ":" + i]) answered++; });
        let bookCorrect = 0, bookWrong = 0;
        qs.forEach((q, i) => {
          const r = bk.questions && bk.questions[u.id + ":" + i];
          if (r) { bookCorrect += r.correct || 0; bookWrong += r.wrong || 0; }
        });
        html += "<details class='rec-mode'" + (bk.attempts || answered ? " open" : "") + "><summary>책 문제 · 맞음 " + bookCorrect + " · 틀림 " + bookWrong + " · 최고 " + fmtScore(bk.best) + " · 최근 " + fmtScore(bk.last) + " · " + (bk.attempts || 0) + "번 풂</summary>";
        html += "<table class='wordstats'><tr><th>문제</th><th>맞음</th><th>틀림</th><th>마지막</th></tr>";
        let list = qs.map((q, i) => {
          const r = (bk.questions && bk.questions[u.id + ":" + i]) || { correct: 0, wrong: 0, last: null };
          return { i: i, q: q, r: r };
        });
        if (sortWrong) list = list.slice().sort((a, b) => ((b.r.wrong || 0) - (a.r.wrong || 0)) || (a.i - b.i));
        list.forEach(x => {
          const last = x.r.last === "correct" ? "⭕ 맞음" : x.r.last === "wrong" ? "❌ 틀림" : "-";
          html += "<tr" + (x.r.wrong ? " class='had-wrong'" : "") + "><td><small>" + esc(x.q.section) + "</small><br>" + esc(x.q.prompt) + "</td><td>" + (x.r.correct || 0) + "</td><td>" + (x.r.wrong || 0) + "</td><td>" + last + "</td></tr>";
        });
        html += "</table><div class='row'><button class='smallbtn ghost reset-um' data-unit='" + esc(u.id) + "' data-mode='book'>책 문제 기록 초기화</button></div></details>";
        html += "</section>";
      });
      root.innerHTML = html;
      compactRecords();

      $("sortBtn").onclick = () => { sortWrong = !sortWrong; render(); };
      $("resetAll").onclick = () => {
        if (confirm("모든 단원의 단어카드와 책 문제 기록을 모두 지울까요?")) { S.reset({ type: "all" }); render(); }
      };
      Array.from(root.querySelectorAll(".reset-unit")).forEach(b => {
        b.onclick = () => {
          const id = b.getAttribute("data-unit");
          if (confirm(byId(id).label + "의 기록을 모두 지울까요?")) { S.reset({ type: "unit", unit: id }); render(); }
        };
      });
      Array.from(root.querySelectorAll(".reset-um")).forEach(b => {
        b.onclick = () => {
          const id = b.getAttribute("data-unit");
          const m = b.getAttribute("data-mode");
          if (confirm(byId(id).label + "의 '" + MODES[m] + "' 기록을 지울까요?")) { S.reset({ type: "unitMode", unit: id, mode: m }); render(); }
        };
      });
    }
    render();
    document.addEventListener("kew-records-synced", render);
  }

  document.addEventListener("click", e => {
    if (document.body.getAttribute("data-page") !== "study") return;
    const link = e.target.closest && e.target.closest("a[href]");
    if (!link) return;
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = new URL(link.getAttribute("href"), location.href);
    const here = new URL(location.href);
    const base = here.pathname.replace(/[^/]*$/, "");
    if (target.origin === here.origin && [base, base + "index.html", base + "index"].indexOf(target.pathname) >= 0) {
      clearActive();
      leavingSession = true;
      stopTimer();
      stopAnswerTimer();
    }
  });
  window.addEventListener("pageshow", e => {
    if (e.persisted && leavingSession) location.reload();
  });
  document.addEventListener("DOMContentLoaded", () => {
  const page = document.body.getAttribute("data-page");
    if (page === "index") initIndex();
    else if (page === "study") initStudy();
    else if (page === "records") initRecords();
  });
})();
