import { VOCABULARY_DATA } from "./data/vocabulary.js";

const STORAGE_KEYS = {
  STARS: "wq_total_stars_v1",
  MISTAKES: "wq_mistake_bank_v1"
};

// Flatten all words for quick lookup
const ALL_WORDS = VOCABULARY_DATA.levels.flatMap((lvl) =>
  lvl.units.flatMap((u) => u.words.map((w) => ({ ...w, unitId: u.id, unitTitle: u.title })))
);

const state = {
  selectedLevelId: "od1",
  selectedUnitIds: ["od1-u15-16"], // Default to Units 15–16
  wordLimit: 0, // 0 = All, or 5, 10, 15, 20, 25, 30
  stars: loadStars(),
  mistakeIds: loadMistakes(),
  view: "home", // home | study | dictation | paper-dictation | paper-results | quiz | meaning | games | summary
  session: null
};

const mainEl = document.getElementById("main-content");
const starsEl = document.getElementById("total-stars");
const backHomeBtn = document.getElementById("btn-back-home");
const brandHomeBtn = document.getElementById("brand-home-btn");

// --- Persistence ---
function loadStars() {
  try {
    return Number(localStorage.getItem(STORAGE_KEYS.STARS) || 0);
  } catch {
    return 0;
  }
}

function addStars(amount) {
  state.stars += amount;
  starsEl.textContent = state.stars;
  try {
    localStorage.setItem(STORAGE_KEYS.STARS, String(state.stars));
  } catch {}
}

function loadMistakes() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.MISTAKES);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveMistakes() {
  try {
    localStorage.setItem(STORAGE_KEYS.MISTAKES, JSON.stringify(state.mistakeIds));
  } catch {}
}

function recordMistake(wordId) {
  if (!state.mistakeIds.includes(wordId)) {
    state.mistakeIds.push(wordId);
    saveMistakes();
  }
}

function clearMistake(wordId) {
  if (state.mistakeIds.includes(wordId)) {
    state.mistakeIds = state.mistakeIds.filter((id) => id !== wordId);
    saveMistakes();
  }
}

// --- Audio Engine (Synchronous Local MP3 -> Web Speech API fallback) ---
let preferredVoice = null;
let activeAudio = null;

// Map every word, sentence, and definition to its pre-generated MP3 path
const AUDIO_MAP = new Map();
ALL_WORDS.forEach((w) => {
  AUDIO_MAP.set(w.word.toLowerCase().trim(), `audio/${w.id}.mp3`);
  AUDIO_MAP.set(w.sentence.toLowerCase().trim(), `audio/${w.id}-s.mp3`);
  AUDIO_MAP.set(w.definition.toLowerCase().trim(), `audio/${w.id}-d.mp3`);
});

function pickEnglishVoice() {
  if (!("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  return (
    voices.find((v) => v.lang === "en-US" && /natural|google|samantha|aria/i.test(v.name)) ||
    voices.find((v) => v.lang.startsWith("en-US")) ||
    voices.find((v) => v.lang.startsWith("en")) ||
    null
  );
}

if ("speechSynthesis" in window) {
  window.speechSynthesis.onvoiceschanged = () => {
    preferredVoice = pickEnglishVoice();
  };
}

const preloadedPaths = new Set();
function preloadWordAudio(w) {
  if (!w) return;
  [`audio/${w.id}.mp3`, `audio/${w.id}-s.mp3`].forEach((path) => {
    if (preloadedPaths.has(path)) return;
    preloadedPaths.add(path);
    const a = new Audio();
    a.preload = "auto";
    a.src = path;
  });
}

function playTtsFallback(clean, rate, btnEl) {
  if (!("speechSynthesis" in window)) return;
  if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
    window.speechSynthesis.cancel();
  }
  const utter = new SpeechSynthesisUtterance(clean);
  utter.lang = "en-US";
  utter.rate = rate;
  if (!preferredVoice) preferredVoice = pickEnglishVoice();
  if (preferredVoice) utter.voice = preferredVoice;

  if (btnEl) {
    btnEl.classList.add("speaking");
    utter.onend = () => btnEl.classList.remove("speaking");
    utter.onerror = () => btnEl.classList.remove("speaking");
  }
  window.speechSynthesis.speak(utter);
}

function speak(text, rate = 0.95, btnEl = null) {
  const clean = String(text || "").trim();
  if (!clean) return;

  if (activeAudio) {
    activeAudio.pause();
    activeAudio = null;
  }
  if ("speechSynthesis" in window && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) {
    window.speechSynthesis.cancel();
  }

  const mp3Path = AUDIO_MAP.get(clean.toLowerCase());
  if (mp3Path) {
    const audio = new Audio(mp3Path);
    audio.playbackRate = rate < 0.8 ? 0.72 : 1.0;
    activeAudio = audio;
    if (btnEl) btnEl.classList.add("speaking");

    audio.onended = () => {
      if (btnEl) btnEl.classList.remove("speaking");
      if (activeAudio === audio) activeAudio = null;
    };
    audio.onerror = () => {
      if (btnEl) btnEl.classList.remove("speaking");
      if (activeAudio === audio) activeAudio = null;
      playTtsFallback(clean, rate, btnEl);
    };

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        if (btnEl) btnEl.classList.remove("speaking");
        playTtsFallback(clean, rate, btnEl);
      });
    }
    return;
  }

  playTtsFallback(clean, rate, btnEl);
}

// --- Helpers ---
function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function getSelectedWords() {
  const level = VOCABULARY_DATA.levels.find((l) => l.id === state.selectedLevelId);
  if (!level) return [];
  return level.units
    .filter((u) => state.selectedUnitIds.includes(u.id))
    .flatMap((u) => u.words);
}

function getMistakeWords() {
  return ALL_WORDS.filter((w) => state.mistakeIds.includes(w.id));
}

function maskSentence(sentence, word) {
  const regex = new RegExp(`\\b${word}\\b`, "gi");
  return sentence.replace(regex, "______");
}

// --- Navigation ---
function goHome() {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  state.view = "home";
  state.session = null;
  backHomeBtn.classList.add("hidden");
  render();
}

backHomeBtn.addEventListener("click", goHome);
brandHomeBtn.addEventListener("click", goHome);

// --- Start Sessions ---
function startSession(mode, customWords = null) {
  const pool = customWords || getSelectedWords();
  if (!pool.length) return;

  let words = mode === "study" ? [...pool] : shuffle(pool);
  if (mode !== "study" && !customWords && state.wordLimit > 0) {
    words = words.slice(0, state.wordLimit);
  }

  // For mixed Quiz/Test, assign each word a random question type
  const quizTypes = ["typing", "meaning", "cloze"];
  const quizPlan =
    mode === "quiz"
      ? words.map((_, idx) => quizTypes[idx % quizTypes.length])
      : null;
  if (quizPlan) shuffleInPlace(quizPlan);

  state.view = mode;
  state.session = {
    mode,
    words,
    quizPlan,
    paperMarks: {}, // { [wordId]: "right" | "wrong" }
    index: 0,
    correctCount: 0,
    starsEarned: 0,
    mistakesInRound: [],
    answered: false,
    lastResult: null,
    hintUsed: false,
    miniGameType: "listen-tap" // listen-tap | cloze
  };
  backHomeBtn.classList.remove("hidden");
  render();

  if (
    mode === "dictation" ||
    mode === "paper-dictation" ||
    mode === "games" ||
    (mode === "quiz" && quizPlan[0] === "typing")
  ) {
    setTimeout(() => speak(words[0].word, 0.95), 250);
  }
}

function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

// --- Render Router ---
function render() {
  starsEl.textContent = state.stars;
  switch (state.view) {
    case "home":
      renderHome();
      break;
    case "study":
      renderStudy();
      break;
    case "dictation":
      renderDictation();
      break;
    case "paper-dictation":
      renderPaperDictation();
      break;
    case "paper-results":
      renderPaperResults();
      break;
    case "quiz":
      renderQuiz();
      break;
    case "meaning":
      renderMeaningMatch();
      break;
    case "games":
      renderMiniGames();
      break;
    case "summary":
      renderSummary();
      break;
  }
}

// --- Home View ---
function renderHome() {
  const level = VOCABULARY_DATA.levels.find((l) => l.id === state.selectedLevelId);
  const selectedWords = getSelectedWords();
  const mistakeWords = getMistakeWords();
  const allUnitIds = level.units.map((u) => u.id);
  const isAllSelected = allUnitIds.every((id) => state.selectedUnitIds.includes(id));

  mainEl.innerHTML = `
    <div class="home-stack">
      <section class="card">
        <div class="level-row">
          <span class="level-badge">📘 ${escapeHtml(level.name)}</span>
          <span class="word-count-badge">${selectedWords.length} words selected</span>
        </div>

        <h2 class="section-title">1. Choose Units to Practice</h2>
        <div class="unit-chips">
          ${level.units
            .map((u) => {
              const active = state.selectedUnitIds.includes(u.id);
              const chipLabel = u.label || `Unit ${u.number}`;
              return `
                <button type="button" class="unit-chip ${active ? "active" : ""}" data-unit-id="${u.id}">
                  ${escapeHtml(chipLabel)} (${u.words.length})
                </button>
              `;
            })
            .join("")}
        </div>

        <div class="quick-mix-row">
          <button type="button" id="btn-mix-all" class="chip-small ${isAllSelected ? "active" : ""}">
            Mix All Units (${ALL_WORDS.length} words)
          </button>
          ${
            state.selectedUnitIds.length > 1
              ? `<button type="button" id="btn-reset-units" class="chip-small">Reset to 1 Unit</button>`
              : ""
          }
        </div>

        <div class="count-picker-row">
          <span class="count-picker-label">Word Limit:</span>
          ${[0, 5, 10, 15, 20, 25, 30]
            .map(
              (cnt) => `
            <button type="button" class="chip-small ${state.wordLimit === cnt ? "active" : ""}" data-word-limit="${cnt}">
              ${cnt === 0 ? "All" : cnt}
            </button>
          `
            )
            .join("")}
        </div>
      </section>

      <section class="mistake-banner ${mistakeWords.length === 0 ? "empty" : ""}">
        <div class="mistake-info">
          <h3>${mistakeWords.length > 0 ? `🎯 My Mistake Bank (${mistakeWords.length} words)` : "✅ Mistake Bank is Clear!"}</h3>
          <p>${
            mistakeWords.length > 0
              ? "Words you missed are saved here on your device until you spell them right."
              : "Great job! Any words you miss in quizzes will appear here for extra practice."
          }</p>
        </div>
        ${
          mistakeWords.length > 0
            ? `<button type="button" id="btn-practice-mistakes" class="btn-primary">Review Now</button>`
            : ""
        }
      </section>

      <section>
        <h2 class="section-title">2. Choose an Activity</h2>
        <div class="activity-grid">
          <button type="button" class="activity-card" data-mode="study">
            <span class="activity-icon">🃏</span>
            <span class="activity-title">Word Cards</span>
            <span class="activity-desc">Listen, check syllables, meanings, and example sentences.</span>
            <span class="activity-tag">Study First</span>
          </button>

          <button type="button" class="activity-card" data-mode="dictation">
            <span class="activity-icon">⌨️</span>
            <span class="activity-title">Typing Dictation</span>
            <span class="activity-desc">Listen carefully and type the exact spelling!</span>
            <span class="activity-tag">Keyboard Challenge</span>
          </button>

          <button type="button" class="activity-card" data-mode="paper-dictation">
            <span class="activity-icon">📝</span>
            <span class="activity-title">Paper Dictation</span>
            <span class="activity-desc">Audio only! Write on your paper, then check the numbered answer key.</span>
            <span class="activity-tag">Audio + Paper</span>
          </button>

          <button type="button" class="activity-card" data-mode="quiz">
            <span class="activity-icon">🏆</span>
            <span class="activity-title">Quiz / Test</span>
            <span class="activity-desc">Randomly test spelling, meanings, and sentences with a word limit.</span>
            <span class="activity-tag">Mixed Test</span>
          </button>

          <button type="button" class="activity-card" data-mode="meaning">
            <span class="activity-icon">💡</span>
            <span class="activity-title">Meaning Match</span>
            <span class="activity-desc">Read simple English definitions and pick the right match.</span>
            <span class="activity-tag">Comprehension</span>
          </button>

          <button type="button" class="activity-card" data-mode="games">
            <span class="activity-icon">🎮</span>
            <span class="activity-title">Mini Games</span>
            <span class="activity-desc">Play Listen &amp; Tap and Fill in the Blank!</span>
            <span class="activity-tag">Fun Review</span>
          </button>
        </div>
      </section>
    </div>
  `;

  // Unit multi-select toggle
  mainEl.querySelectorAll("[data-unit-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.unitId;
      if (state.selectedUnitIds.includes(id)) {
        if (state.selectedUnitIds.length > 1) {
          state.selectedUnitIds = state.selectedUnitIds.filter((x) => x !== id);
        }
      } else {
        state.selectedUnitIds = [...state.selectedUnitIds, id];
      }
      render();
    });
  });

  const resetUnitsBtn = document.getElementById("btn-reset-units");
  if (resetUnitsBtn) {
    resetUnitsBtn.addEventListener("click", () => {
      state.selectedUnitIds = [state.selectedUnitIds[0] || level.units[0].id];
      render();
    });
  }

  document.getElementById("btn-mix-all").addEventListener("click", () => {
    state.selectedUnitIds = [...allUnitIds];
    render();
  });

  mainEl.querySelectorAll("[data-word-limit]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.wordLimit = Number(btn.dataset.wordLimit);
      render();
    });
  });

  const mistakeBtn = document.getElementById("btn-practice-mistakes");
  if (mistakeBtn) {
    mistakeBtn.addEventListener("click", () => {
      startSession("dictation", getMistakeWords());
    });
  }

  mainEl.querySelectorAll("[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      startSession(btn.dataset.mode);
    });
  });
}

// --- Progress Header Helper ---
function renderProgressHtml(session) {
  const pct = Math.round(((session.index + 1) / session.words.length) * 100);
  return `
    <div class="progress-wrap">
      <div class="progress-track">
        <div class="progress-fill" style="width: ${pct}%"></div>
      </div>
      <span class="progress-label">${session.index + 1} / ${session.words.length}</span>
    </div>
  `;
}

// --- Mode 1: Word Cards (Study) ---
function renderStudy() {
  const s = state.session;
  const w = s.words[s.index];

  mainEl.innerHTML = `
    ${renderProgressHtml(s)}
    <div class="card word-card-main">
      <div class="word-emoji">${w.emoji}</div>
      <span class="word-pos">${escapeHtml(w.pos)}</span>
      <h1 class="word-display">${escapeHtml(w.word)}</h1>

      <div class="syllables-box" aria-label="Syllables">
        ${w.syllables.map((syl) => `<span class="syllable-pill">${escapeHtml(syl)}</span>`).join("")}
      </div>

      <div class="audio-controls">
        <button type="button" id="btn-speak-normal" class="btn-audio">🔊 Listen</button>
        <button type="button" id="btn-speak-slow" class="btn-audio slow">🐢 Slow</button>
      </div>

      <div class="info-box">
        <div class="info-label">Meaning</div>
        <p class="info-text">${escapeHtml(w.definition)}</p>
      </div>

      <div class="info-box">
        <div class="info-label">Example Sentence</div>
        <div class="sentence-row">
          <p class="info-text">${escapeHtml(w.sentence)}</p>
          <button type="button" id="btn-speak-sentence" class="btn-ghost" aria-label="Listen to sentence">🔊</button>
        </div>
      </div>
    </div>

    <div class="nav-row">
      <button type="button" id="btn-prev" class="btn-secondary" ${s.index === 0 ? "disabled" : ""}>← Previous</button>
      <button type="button" id="btn-next" class="btn-primary">
        ${s.index === s.words.length - 1 ? "Done! Back Home" : "Next Word →"}
      </button>
    </div>
  `;

  document.getElementById("btn-speak-normal").addEventListener("click", (e) => speak(w.word, 0.95, e.currentTarget));
  document.getElementById("btn-speak-slow").addEventListener("click", (e) => speak(w.word, 0.6, e.currentTarget));
  document.getElementById("btn-speak-sentence").addEventListener("click", (e) =>
    speak(w.sentence, 0.92, e.currentTarget)
  );

  // Preload current word and sentence audio for faster playback
  preloadWordAudio(w);

  document.getElementById("btn-prev").addEventListener("click", () => {
    if (s.index > 0) {
      s.index--;
      render();
    }
  });

  document.getElementById("btn-next").addEventListener("click", () => {
    if (s.index < s.words.length - 1) {
      s.index++;
      render();
    } else {
      addStars(5);
      goHome();
    }
  });
}

// --- Mode 2: Dictation (Typing Challenge) ---
function buildDiffHtml(typed, target) {
  const maxLen = Math.max(typed.length, target.length);
  const chars = [];
  for (let i = 0; i < maxLen; i++) {
    const tChar = typed[i] || "";
    const gChar = target[i] || "";
    if (tChar && tChar === gChar) {
      chars.push(`<span class="diff-char ok">${escapeHtml(tChar)}</span>`);
    } else if (tChar) {
      chars.push(`<span class="diff-char err">${escapeHtml(tChar)}</span>`);
    }
  }
  return chars.join("");
}

function renderDictation() {
  const s = state.session;
  const w = s.words[s.index];
  const isPhrase = w.word.includes(" ");

  mainEl.innerHTML = `
    ${renderProgressHtml(s)}
    <div class="card dictation-box">
      <div class="word-emoji">${s.answered ? w.emoji : "🎧"}</div>
      <h2 style="margin:0; font-size:1.3rem;">${isPhrase ? "Listen and type the phrase" : "Listen and type the word"}</h2>
      ${
        isPhrase
          ? `<span class="word-pos">Phrase · ${w.word.split(" ").length} words (include spaces)</span>`
          : ""
      }

      <div class="audio-controls">
        <button type="button" id="btn-dict-play" class="btn-audio">🔊 Replay Word</button>
        <button type="button" id="btn-dict-slow" class="btn-audio slow">🐢 Slow</button>
        <button type="button" id="btn-dict-sentence" class="btn-ghost">💬 Hear Sentence</button>
      </div>

      ${
        !s.answered
          ? `
        <form id="dictation-form" style="width:100%; display:flex; flex-direction:column; align-items:center; gap:12px;">
          <input
            id="dictation-input"
            class="dictation-input"
            type="text"
            placeholder="Type spelling here..."
            autocapitalize="off"
            autocorrect="off"
            autocomplete="off"
            spellcheck="false"
            autofocus
          />

          <div class="hint-row">
            <button type="button" id="btn-hint" class="btn-ghost">💡 Hint (First Letter + Meaning)</button>
          </div>

          ${
            s.hintUsed
              ? `<div class="hint-box">Starts with <strong>"${escapeHtml(w.word[0].toUpperCase())}"</strong> (${w.word.length} letters) — ${escapeHtml(w.definition)}</div>`
              : ""
          }

          <button type="submit" class="btn-primary" style="width:100%; max-width:320px;">Check Spelling</button>
        </form>
      `
          : renderDictationFeedback(s, w)
      }
    </div>
  `;

  document.getElementById("btn-dict-play").addEventListener("click", (e) => speak(w.word, 0.95, e.currentTarget));
  document.getElementById("btn-dict-slow").addEventListener("click", (e) => speak(w.word, 0.6, e.currentTarget));
  document.getElementById("btn-dict-sentence").addEventListener("click", (e) =>
    speak(w.sentence, 0.92, e.currentTarget)
  );

  if (!s.answered) {
    const form = document.getElementById("dictation-form");
    const input = document.getElementById("dictation-input");
    input.focus();

    document.getElementById("btn-hint").addEventListener("click", () => {
      s.hintUsed = true;
      render();
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const raw = input.value.trim().toLowerCase();
      if (!raw) return;

      const isCorrect = raw === w.word.toLowerCase();
      s.answered = true;
      s.lastResult = { isCorrect, typed: raw };

      if (isCorrect) {
        s.correctCount++;
        const earned = s.hintUsed ? 5 : 10;
        s.starsEarned += earned;
        addStars(earned);
        clearMistake(w.id);
      } else {
        s.mistakesInRound.push(w);
        recordMistake(w.id);
        speak(w.word, 0.8);
      }
      render();
    });
  } else {
    document.getElementById("btn-dict-next").addEventListener("click", advanceSession);
  }
}

function renderDictationFeedback(s, w) {
  const { isCorrect, typed } = s.lastResult;
  if (isCorrect) {
    return `
      <div class="feedback-card correct">
        <p class="feedback-title">🎉 Awesome! "${escapeHtml(w.word)}" is correct!</p>
        <p style="margin:4px 0 0; font-weight:600;">${escapeHtml(w.syllables.join(" · "))} — ${escapeHtml(w.definition)}</p>
      </div>
      <button type="button" id="btn-dict-next" class="btn-primary" style="width:100%; max-width:320px;">
        ${s.index === s.words.length - 1 ? "See Results →" : "Next Word →"}
      </button>
    `;
  }

  return `
    <div class="feedback-card wrong">
      <p class="feedback-title">Almost! Let's check the spelling:</p>
      <div style="font-size:0.85rem; font-weight:700; margin-top:6px;">You typed:</div>
      <div class="diff-letters">${buildDiffHtml(typed, w.word.toLowerCase())}</div>
      <div style="font-size:0.9rem; font-weight:700; margin-top:8px;">Correct spelling:</div>
      <div style="font-size:1.6rem; font-weight:900; letter-spacing:0.04em; color:#14532d; margin:4px 0;">
        ${escapeHtml(w.word)}
      </div>
      <div style="font-size:0.88rem; font-weight:700; color:#475569;">
        Syllables: ${escapeHtml(w.syllables.join(" · "))}
      </div>
    </div>
    <button type="button" id="btn-dict-next" class="btn-primary" style="width:100%; max-width:320px;">
      ${s.index === s.words.length - 1 ? "See Results →" : "Got It, Next →"}
    </button>
  `;
}

// --- Mode 3: Meaning Match (English-to-English) ---
function buildOptionsForWord(targetWord, count = 4) {
  const distractors = shuffle(ALL_WORDS.filter((x) => x.id !== targetWord.id)).slice(0, count - 1);
  return shuffle([targetWord, ...distractors]);
}

function renderMeaningMatch() {
  const s = state.session;
  const w = s.words[s.index];
  if (!s.currentOptions) {
    s.currentOptions = buildOptionsForWord(w, 4);
  }

  mainEl.innerHTML = `
    ${renderProgressHtml(s)}
    <div class="card dictation-box">
      <div class="word-emoji">${w.emoji}</div>
      <h1 class="word-display">${escapeHtml(w.word)}</h1>
      <button type="button" id="btn-meaning-speak" class="btn-audio">🔊 Listen</button>
      <p style="margin:4px 0 0; font-weight:700; color:var(--text-muted);">Choose the best English meaning:</p>

      <div class="options-list">
        ${s.currentOptions
          .map((opt) => {
            let cls = "option-btn";
            if (s.answered) {
              if (opt.id === w.id) cls += " correct";
              else if (s.selectedOptionId === opt.id) cls += " wrong";
            }
            return `
              <button type="button" class="${cls}" data-opt-id="${opt.id}" ${s.answered ? "disabled" : ""}>
                ${escapeHtml(opt.definition)}
              </button>
            `;
          })
          .join("")}
      </div>

      ${
        s.answered
          ? `
        <button type="button" id="btn-meaning-next" class="btn-primary" style="width:100%; max-width:320px; margin-top:8px;">
          ${s.index === s.words.length - 1 ? "See Results →" : "Next Word →"}
        </button>
      `
          : ""
      }
    </div>
  `;

  document.getElementById("btn-meaning-speak").addEventListener("click", (e) => speak(w.word, 0.95, e.currentTarget));

  if (!s.answered) {
    mainEl.querySelectorAll("[data-opt-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        s.answered = true;
        s.selectedOptionId = btn.dataset.optId;
        if (s.selectedOptionId === w.id) {
          s.correctCount++;
          s.starsEarned += 5;
          addStars(5);
        } else {
          s.mistakesInRound.push(w);
          recordMistake(w.id);
        }
        render();
      });
    });
  } else {
    document.getElementById("btn-meaning-next").addEventListener("click", advanceSession);
  }
}

// --- Mode 4: Mini Games (Listen & Tap / Fill in the Blank) ---
function renderMiniGames() {
  const s = state.session;
  const w = s.words[s.index];
  if (!s.currentOptions) {
    s.currentOptions = buildOptionsForWord(w, 4);
  }

  const isCloze = s.miniGameType === "cloze";

  mainEl.innerHTML = `
    <div class="mode-tabs">
      <button type="button" id="tab-listen-tap" class="mode-tab ${!isCloze ? "active" : ""}">🎧 Listen &amp; Tap</button>
      <button type="button" id="tab-cloze" class="mode-tab ${isCloze ? "active" : ""}">✏️ Fill in the Blank</button>
    </div>

    ${renderProgressHtml(s)}

    <div class="card dictation-box">
      ${
        !isCloze
          ? `
        <div class="word-emoji">🎧</div>
        <h2 style="margin:0;">Tap the word you hear!</h2>
        <div class="audio-controls">
          <button type="button" id="btn-game-play" class="btn-audio">🔊 Listen</button>
          <button type="button" id="btn-game-slow" class="btn-audio slow">🐢 Slow</button>
        </div>
      `
          : `
        <div class="word-emoji">${w.emoji}</div>
        <h2 style="margin:0;">Complete the sentence:</h2>
        <div class="info-box" style="text-align:center;">
          <p class="info-text" style="font-size:1.18rem;">"${escapeHtml(maskSentence(w.sentence, w.word))}"</p>
        </div>
        <button type="button" id="btn-game-sentence" class="btn-ghost">🔊 Hear Definition Clue</button>
      `
      }

      <div class="options-grid-2">
        ${s.currentOptions
          .map((opt) => {
            let cls = "option-btn center";
            if (s.answered) {
              if (opt.id === w.id) cls += " correct";
              else if (s.selectedOptionId === opt.id) cls += " wrong";
            }
            return `
              <button type="button" class="${cls}" data-opt-id="${opt.id}" ${s.answered ? "disabled" : ""}>
                ${escapeHtml(opt.word)}
              </button>
            `;
          })
          .join("")}
      </div>

      ${
        s.answered
          ? `
        <button type="button" id="btn-game-next" class="btn-primary" style="width:100%; max-width:320px;">
          ${s.index === s.words.length - 1 ? "See Results →" : "Next →"}
        </button>
      `
          : ""
      }
    </div>
  `;

  document.getElementById("tab-listen-tap").addEventListener("click", () => {
    if (s.miniGameType !== "listen-tap") {
      s.miniGameType = "listen-tap";
      render();
      speak(w.word, 0.95);
    }
  });

  document.getElementById("tab-cloze").addEventListener("click", () => {
    if (s.miniGameType !== "cloze") {
      s.miniGameType = "cloze";
      render();
    }
  });

  const playBtn = document.getElementById("btn-game-play");
  if (playBtn) playBtn.addEventListener("click", (e) => speak(w.word, 0.95, e.currentTarget));

  const slowBtn = document.getElementById("btn-game-slow");
  if (slowBtn) slowBtn.addEventListener("click", (e) => speak(w.word, 0.6, e.currentTarget));

  const clueBtn = document.getElementById("btn-game-sentence");
  if (clueBtn) clueBtn.addEventListener("click", (e) => speak(w.definition, 0.9, e.currentTarget));

  if (!s.answered) {
    mainEl.querySelectorAll("[data-opt-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        s.answered = true;
        s.selectedOptionId = btn.dataset.optId;
        if (s.selectedOptionId === w.id) {
          s.correctCount++;
          s.starsEarned += 5;
          addStars(5);
        } else {
          s.mistakesInRound.push(w);
          recordMistake(w.id);
          speak(w.word, 0.9);
        }
        render();
      });
    });
  } else {
    document.getElementById("btn-game-next").addEventListener("click", advanceSession);
  }
}

// --- Mode 5: Paper Dictation (Audio Only -> Numbered Answer Key) ---
function renderPaperDictation() {
  const s = state.session;
  const w = s.words[s.index];
  const isLast = s.index === s.words.length - 1;

  mainEl.innerHTML = `
    ${renderProgressHtml(s)}
    <div class="card dictation-box">
      <div class="paper-number-badge">Word #${s.index + 1} of ${s.words.length}</div>
      <div class="word-emoji" style="font-size:3.2rem;">📝</div>
      <h2 style="margin:0; font-size:1.3rem;">Listen and write #${s.index + 1} on your paper</h2>
      <p style="margin:0; color:var(--text-muted); font-weight:600; font-size:0.92rem;">
        Write the spelling in your notebook, then tap Next when you are ready.
      </p>

      <div class="audio-controls">
        <button type="button" id="btn-paper-play" class="btn-audio">🔊 Play Word</button>
        <button type="button" id="btn-paper-slow" class="btn-audio slow">🐢 Slow</button>
        <button type="button" id="btn-paper-sentence" class="btn-ghost">💬 Hear Sentence</button>
      </div>
    </div>

    <div class="nav-row">
      <button type="button" id="btn-paper-prev" class="btn-secondary" ${s.index === 0 ? "disabled" : ""}>← Previous</button>
      <button type="button" id="btn-paper-next" class="btn-primary">
        ${isLast ? "Finish &amp; Check Answers →" : `Next (#${s.index + 2}) →`}
      </button>
    </div>
  `;

  document.getElementById("btn-paper-play").addEventListener("click", (e) => speak(w.word, 0.95, e.currentTarget));
  document.getElementById("btn-paper-slow").addEventListener("click", (e) => speak(w.word, 0.6, e.currentTarget));
  document.getElementById("btn-paper-sentence").addEventListener("click", (e) =>
    speak(w.sentence, 0.92, e.currentTarget)
  );

  document.getElementById("btn-paper-prev").addEventListener("click", () => {
    if (s.index > 0) {
      s.index--;
      render();
      setTimeout(() => speak(s.words[s.index].word, 0.95), 200);
    }
  });

  document.getElementById("btn-paper-next").addEventListener("click", () => {
    if (!isLast) {
      s.index++;
      render();
      setTimeout(() => speak(s.words[s.index].word, 0.95), 200);
    } else {
      addStars(10);
      state.view = "paper-results";
      render();
    }
  });
}

function renderPaperResults() {
  const s = state.session;
  const markedWrongWords = s.words.filter((w) => s.paperMarks[w.id] === "wrong");

  mainEl.innerHTML = `
    <div class="card summary-card">
      <div style="font-size:3rem; line-height:1;">📋</div>
      <h1 style="margin:0; font-size:1.55rem;">Dictation Answer Key</h1>
      <p style="margin:0; color:var(--text-muted); font-weight:600; font-size:0.92rem;">
        Check your notebook against the numbered list below. Tap ✗ on any word you missed to save it for review!
      </p>

      <div class="answer-key-list">
        ${s.words
          .map((w, idx) => {
            const mark = s.paperMarks[w.id];
            const rowCls =
              mark === "wrong" ? "marked-wrong" : mark === "right" ? "marked-right" : "";
            return `
              <div class="answer-key-row ${rowCls}">
                <div class="answer-key-left">
                  <span class="answer-num">#${idx + 1}</span>
                  <div>
                    <div class="answer-word-main">${w.emoji} ${escapeHtml(w.word)}</div>
                    <div class="answer-word-sub">${escapeHtml(w.syllables.join(" · "))}</div>
                    <div class="answer-word-sub" style="color:var(--text); margin-top:2px;">"${escapeHtml(w.sentence)}"</div>
                  </div>
                </div>
                <div class="answer-key-actions">
                  <button type="button" class="btn-ghost" data-play-word="${escapeHtml(w.word)}" aria-label="Listen to word" title="Listen to word">🔊</button>
                  <button type="button" class="btn-ghost" data-play-sentence="${escapeHtml(w.sentence)}" aria-label="Listen to sentence" title="Listen to sentence">💬</button>
                  <button type="button" class="btn-mark ${mark === "right" ? "active-ok" : ""}" data-mark-ok="${w.id}" title="Correct">✓</button>
                  <button type="button" class="btn-mark ${mark === "wrong" ? "active-err" : ""}" data-mark-err="${w.id}" title="Missed">✗</button>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>

      ${
        markedWrongWords.length > 0
          ? `
        <button type="button" id="btn-paper-practice-missed" class="btn-primary" style="width:100%;">
          🎯 Practice ${markedWrongWords.length} Missed Word${markedWrongWords.length > 1 ? "s" : ""} Now
        </button>
      `
          : ""
      }

      <button type="button" id="btn-paper-home" class="btn-secondary" style="width:100%;">
        ← Back to Home
      </button>
    </div>
  `;

  mainEl.querySelectorAll("[data-play-word]").forEach((btn) => {
    btn.addEventListener("click", (e) => speak(btn.dataset.playWord, 0.95, e.currentTarget));
  });

  mainEl.querySelectorAll("[data-play-sentence]").forEach((btn) => {
    btn.addEventListener("click", (e) => speak(btn.dataset.playSentence, 0.92, e.currentTarget));
  });

  mainEl.querySelectorAll("[data-mark-ok]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.markOk;
      s.paperMarks[id] = s.paperMarks[id] === "right" ? undefined : "right";
      clearMistake(id);
      render();
    });
  });

  mainEl.querySelectorAll("[data-mark-err]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.markErr;
      if (s.paperMarks[id] === "wrong") {
        s.paperMarks[id] = undefined;
        clearMistake(id);
      } else {
        s.paperMarks[id] = "wrong";
        recordMistake(id);
      }
      render();
    });
  });

  const practiceMissedBtn = document.getElementById("btn-paper-practice-missed");
  if (practiceMissedBtn) {
    practiceMissedBtn.addEventListener("click", () => {
      startSession("dictation", markedWrongWords);
    });
  }

  document.getElementById("btn-paper-home").addEventListener("click", goHome);
}

// --- Mode 6: Quiz / Test (Mixed Assessment) ---
function renderQuiz() {
  const s = state.session;
  const w = s.words[s.index];
  const qType = s.quizPlan[s.index];

  if (qType === "typing") {
    mainEl.innerHTML = `
      ${renderProgressHtml(s)}
      <div class="card dictation-box">
        <span class="quiz-type-badge">Spelling Test</span>
        <div class="word-emoji">${s.answered ? w.emoji : "🎧"}</div>
        <h2 style="margin:0; font-size:1.3rem;">Listen and type the word</h2>
        <div class="audio-controls">
          <button type="button" id="btn-quiz-play" class="btn-audio">🔊 Replay</button>
          <button type="button" id="btn-quiz-slow" class="btn-audio slow">🐢 Slow</button>
          <button type="button" id="btn-quiz-sentence" class="btn-ghost">💬 Sentence</button>
        </div>
        ${
          !s.answered
            ? `
          <form id="quiz-typing-form" style="width:100%; display:flex; flex-direction:column; align-items:center; gap:12px;">
            <input
              id="quiz-typing-input"
              class="dictation-input"
              type="text"
              placeholder="Type spelling here..."
              autocapitalize="off"
              autocorrect="off"
              autocomplete="off"
              spellcheck="false"
              autofocus
            />
            <button type="submit" class="btn-primary" style="width:100%; max-width:320px;">Submit Answer</button>
          </form>
        `
            : renderDictationFeedback(s, w).replace('id="btn-dict-next"', 'id="btn-quiz-next"')
        }
      </div>
    `;

    document.getElementById("btn-quiz-play").addEventListener("click", (e) => speak(w.word, 0.95, e.currentTarget));
    document.getElementById("btn-quiz-slow").addEventListener("click", (e) => speak(w.word, 0.6, e.currentTarget));
    document.getElementById("btn-quiz-sentence").addEventListener("click", (e) =>
      speak(w.sentence, 0.92, e.currentTarget)
    );

    if (!s.answered) {
      const input = document.getElementById("quiz-typing-input");
      input.focus();
      document.getElementById("quiz-typing-form").addEventListener("submit", (e) => {
        e.preventDefault();
        const raw = input.value.trim().toLowerCase();
        if (!raw) return;
        const isCorrect = raw === w.word.toLowerCase();
        s.answered = true;
        s.lastResult = { isCorrect, typed: raw };
        if (isCorrect) {
          s.correctCount++;
          s.starsEarned += 10;
          addStars(10);
          clearMistake(w.id);
        } else {
          s.mistakesInRound.push(w);
          recordMistake(w.id);
          speak(w.word, 0.8);
        }
        render();
      });
    } else {
      document.getElementById("btn-quiz-next").addEventListener("click", advanceSession);
    }
    return;
  }

  // Multiple choice: meaning or cloze
  if (!s.currentOptions) {
    s.currentOptions = buildOptionsForWord(w, 4);
  }

  const isCloze = qType === "cloze";
  mainEl.innerHTML = `
    ${renderProgressHtml(s)}
    <div class="card dictation-box">
      <span class="quiz-type-badge">${isCloze ? "Sentence Cloze" : "Meaning Test"}</span>
      ${
        isCloze
          ? `
        <div class="word-emoji">${w.emoji}</div>
        <h2 style="margin:0;">Choose the missing word:</h2>
        <div class="info-box" style="text-align:center;">
          <p class="info-text" style="font-size:1.15rem;">"${escapeHtml(maskSentence(w.sentence, w.word))}"</p>
        </div>
      `
          : `
        <div class="word-emoji">${w.emoji}</div>
        <h1 class="word-display">${escapeHtml(w.word)}</h1>
        <p style="margin:0; font-weight:700; color:var(--text-muted);">Choose the correct English meaning:</p>
      `
      }

      <div class="${isCloze ? "options-grid-2" : "options-list"}">
        ${s.currentOptions
          .map((opt) => {
            let cls = isCloze ? "option-btn center" : "option-btn";
            if (s.answered) {
              if (opt.id === w.id) cls += " correct";
              else if (s.selectedOptionId === opt.id) cls += " wrong";
            }
            return `
              <button type="button" class="${cls}" data-opt-id="${opt.id}" ${s.answered ? "disabled" : ""}>
                ${escapeHtml(isCloze ? opt.word : opt.definition)}
              </button>
            `;
          })
          .join("")}
      </div>

      ${
        s.answered
          ? `
        <button type="button" id="btn-quiz-next" class="btn-primary" style="width:100%; max-width:320px;">
          ${s.index === s.words.length - 1 ? "See Test Results →" : "Next Question →"}
        </button>
      `
          : ""
      }
    </div>
  `;

  if (!s.answered) {
    mainEl.querySelectorAll("[data-opt-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        s.answered = true;
        s.selectedOptionId = btn.dataset.optId;
        if (s.selectedOptionId === w.id) {
          s.correctCount++;
          s.starsEarned += 8;
          addStars(8);
        } else {
          s.mistakesInRound.push(w);
          recordMistake(w.id);
          speak(w.word, 0.9);
        }
        render();
      });
    });
  } else {
    document.getElementById("btn-quiz-next").addEventListener("click", advanceSession);
  }
}

// --- Advance & Summary ---
function advanceSession() {
  const s = state.session;
  s.answered = false;
  s.lastResult = null;
  s.hintUsed = false;
  s.currentOptions = null;
  s.selectedOptionId = null;

  if (s.index < s.words.length - 1) {
    s.index++;
    render();
    if (
      s.mode === "dictation" ||
      (s.mode === "games" && s.miniGameType === "listen-tap") ||
      (s.mode === "quiz" && s.quizPlan[s.index] === "typing")
    ) {
      setTimeout(() => speak(s.words[s.index].word, 0.95), 250);
    }
  } else {
    state.view = "summary";
    render();
  }
}

function renderSummary() {
  const s = state.session;
  const total = s.words.length;
  const accuracy = Math.round((s.correctCount / total) * 100);
  // Deduplicate mistakes in round
  const uniqueMistakes = Array.from(new Map(s.mistakesInRound.map((w) => [w.id, w])).values());

  mainEl.innerHTML = `
    <div class="card summary-card">
      <div style="font-size:3.5rem; line-height:1;">${accuracy >= 80 ? "🏆" : "🌟"}</div>
      <h1 style="margin:0; font-size:1.7rem;">
        ${accuracy === 100 ? "Perfect Score!" : accuracy >= 80 ? "Great Job!" : "Good Effort!"}
      </h1>
      <p style="margin:0; color:var(--text-muted); font-weight:600;">
        Screenshot this card to share your progress with your teacher!
      </p>

      <div class="summary-stats">
        <div class="summary-stat">
          <div class="summary-stat-val">${accuracy}%</div>
          <div class="summary-stat-lbl">Accuracy</div>
        </div>
        <div class="summary-stat">
          <div class="summary-stat-val">${s.correctCount}/${total}</div>
          <div class="summary-stat-lbl">Correct</div>
        </div>
        <div class="summary-stat">
          <div class="summary-stat-val">+${s.starsEarned} ⭐</div>
          <div class="summary-stat-lbl">Stars Earned</div>
        </div>
      </div>

      ${
        uniqueMistakes.length > 0
          ? `
        <div style="width:100%; text-align:left;">
          <h3 class="section-title" style="margin-top:8px;">Words to Review (${uniqueMistakes.length})</h3>
          <div class="mistake-review-list">
            ${uniqueMistakes
              .map(
                (w) => `
              <div class="mistake-item">
                <span>${w.emoji} ${escapeHtml(w.word)}</span>
                <span style="font-size:0.85rem; color:#7f1d1d;">${escapeHtml(w.syllables.join(" · "))}</span>
              </div>
            `
              )
              .join("")}
          </div>
        </div>
        <button type="button" id="btn-retry-mistakes" class="btn-primary" style="width:100%;">
          🎯 Practice These ${uniqueMistakes.length} Words Now
        </button>
      `
          : ""
      }

      <button type="button" id="btn-summary-home" class="btn-secondary" style="width:100%;">
        ← Back to Home
      </button>
    </div>
  `;

  const retryBtn = document.getElementById("btn-retry-mistakes");
  if (retryBtn) {
    retryBtn.addEventListener("click", () => {
      startSession(s.mode === "meaning" ? "meaning" : "dictation", uniqueMistakes);
    });
  }

  document.getElementById("btn-summary-home").addEventListener("click", goHome);
}

// Initial render
render();
