let currentCategory = "";
let currentSubCategory = "";
let pdfText = "";
let currentQuestion = null;
let questionCount = 0;
let askedQuestions = []; // 출제된 문제 전체 저장
let wrongCount = 0;
let codeEditor = null;
let prevScreen = "category-screen";
let selectedChoice = null;
let editTarget = null; // {type, index}

function showScreen(id) {
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
  document.getElementById(id).classList.add("active");
  prevScreen = id;
}

function switchTab(tab, btn) {
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
  document.querySelectorAll(".tab-content").forEach(c => c.style.display = "none");
  document.getElementById(`tab-${tab}`).style.display = "block";
  if (btn) btn.classList.add("active");
}

// ─── 비밀번호 ───
async function verifyPassword() {
  const pw = document.getElementById("password-input").value;
  try {
    const res = await fetch("/verify-password", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({password: pw})
    });
    if (res.ok) { showScreen("category-screen"); loadCategories(); }
    else document.getElementById("pw-error").textContent = "❌ 비밀번호가 틀렸습니다";
  } catch { document.getElementById("pw-error").textContent = "❌ 오류 발생"; }
}

// ─── 카테고리 ───
async function loadCategories() {
  const res = await fetch("/categories");
  const data = await res.json();
  const list = document.getElementById("category-list");
  const entries = Object.entries(data);
  if (entries.length === 0) {
    list.innerHTML = "<p class='empty'>카테고리가 없습니다. 추가해주세요!</p>";
    return;
  }
  list.innerHTML = entries.map(([name, info]) => {
    const pdfC = (info.pdfs||[]).length;
    const linkC = (info.links||[]).length;
    const textC = (info.texts||[]).length;
    const subC = Object.keys(info.sub_categories||{}).length;
    const parts = [
      pdfC > 0 ? `PDF ${pdfC}` : "",
      linkC > 0 ? `링크 ${linkC}` : "",
      textC > 0 ? `텍스트 ${textC}` : "",
      subC > 0 ? `세부 ${subC}개` : ""
    ].filter(Boolean).join(" · ");
    return `
    <div class="category-card" onclick="openCategory('${name}')">
      <div class="category-info">
        <span class="category-name">📁 ${name}</span>
        <span class="category-count">${parts || "자료 없음"}</span>
      </div>
      <button onclick="event.stopPropagation();deleteCategory('${name}')" class="small secondary del-btn">🗑</button>
    </div>`;
  }).join("");
}

async function createCategory() {
  const input = document.getElementById("new-category-input");
  const name = input.value.trim();
  if (!name) return;
  const res = await fetch("/categories", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({name})
  });
  const data = await res.json();
  if (data.success) { input.value = ""; loadCategories(); }
  else alert(data.message);
}

async function deleteCategory(name) {
  if (!confirm(`"${name}" 삭제?`)) return;
  await fetch(`/categories/${encodeURIComponent(name)}`, {method: "DELETE"});
  loadCategories();
}

// ─── 세부 카테고리 ───
async function openCategory(name) {
  currentCategory = name;
  currentSubCategory = "";
  document.getElementById("current-category-title").textContent = name;
  showScreen("pdf-screen");
  renderSubTabs();
  loadAllMaterials();
}

async function renderSubTabs() {
  const res = await fetch("/categories");
  const data = await res.json();
  const cat = data[currentCategory];
  if (!cat) return;

  const subs = Object.keys(cat.sub_categories || {});
  const tabsEl = document.getElementById("sub-category-tabs");
  const mergeBtn = document.getElementById("merge-btn");
  mergeBtn.style.display = subs.length >= 2 ? "inline-block" : "none";

  let html = `<button class="sub-tab-btn ${currentSubCategory===''?'active':''}"
    onclick="selectSubCat('')">전체</button>`;
  html += subs.map(s => `
    <button class="sub-tab-btn ${currentSubCategory===s?'active':''}"
      onclick="selectSubCat('${s}')">
      ${s}
      <span onclick="event.stopPropagation();deleteSubCat('${s}')" class="sub-del">×</span>
    </button>`).join("");
  tabsEl.innerHTML = html;
}

function selectSubCat(name) {
  currentSubCategory = name;
  renderSubTabs();
  loadAllMaterials();
}

function showAddSubCategory() {
  const row = document.getElementById("sub-category-input-row");
  row.style.display = row.style.display === "none" ? "flex" : "none";
}

async function createSubCategory() {
  const input = document.getElementById("new-sub-input");
  const name = input.value.trim();
  if (!name) return;
  const res = await fetch("/categories", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({name, parent: currentCategory})
  });
  const data = await res.json();
  if (data.success) {
    input.value = "";
    document.getElementById("sub-category-input-row").style.display = "none";
    renderSubTabs();
  } else alert(data.message);
}

async function deleteSubCat(name) {
  if (!confirm(`"${name}" 세부 카테고리 삭제?`)) return;
  await fetch(`/categories/${encodeURIComponent(currentCategory)}/sub/${encodeURIComponent(name)}`, {method: "DELETE"});
  if (currentSubCategory === name) currentSubCategory = "";
  renderSubTabs();
  loadAllMaterials();
}

// ─── 합치기 모달 ───
async function showMergeModal() {
  const res = await fetch("/categories");
  const data = await res.json();
  const subs = Object.keys(data[currentCategory]?.sub_categories || {});
  document.getElementById("merge-checkbox-list").innerHTML = subs.map(s => `
    <label style="display:block;margin:6px 0">
      <input type="checkbox" value="${s}"> ${s}
    </label>`).join("");
  document.getElementById("merge-modal").style.display = "flex";
}

async function doMerge() {
  const checked = [...document.querySelectorAll("#merge-checkbox-list input:checked")].map(c => c.value);
  const target = document.getElementById("merge-target-name").value.trim();
  if (checked.length < 2 || !target) { alert("2개 이상 선택하고 새 이름을 입력하세요"); return; }
  await fetch(`/categories/${encodeURIComponent(currentCategory)}/merge`, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({sources: checked, target})
  });
  document.getElementById("merge-modal").style.display = "none";
  currentSubCategory = target;
  renderSubTabs();
  loadAllMaterials();
}

// ─── 자료 목록 ───
async function loadAllMaterials() {
  const res = await fetch("/categories");
  const data = await res.json();
  const cat = data[currentCategory];
  if (!cat) return;

  const target = currentSubCategory
    ? (cat.sub_categories || {})[currentSubCategory] || {pdfs:[],links:[],texts:[]}
    : cat;

  const total = (target.pdfs||[]).length + (target.links||[]).length + (target.texts||[]).length;
  document.getElementById("start-quiz-btn").disabled = total === 0;

  // PDF
  document.getElementById("pdf-list").innerHTML = (target.pdfs||[]).length === 0
    ? "<p class='empty'>PDF가 없습니다</p>"
    : (target.pdfs||[]).map(pdf => `
        <div class="material-item">
          <span>📄 ${pdf.filename}</span>
          <button onclick="deletePDF('${pdf.filename}')" class="small secondary del-btn">🗑</button>
        </div>`).join("");

  // 링크
  document.getElementById("link-list").innerHTML = (target.links||[]).length === 0
    ? "<p class='empty'>링크가 없습니다</p>"
    : (target.links||[]).map((link, i) => `
        <div class="material-item">
          <span class="link-url">🔗 ${link.url}</span>
          <div style="display:flex;gap:4px">
            <button onclick="openEditLink(${i},'${link.url}')" class="small secondary">✏️</button>
            <button onclick="deleteLink(${i})" class="small secondary del-btn">🗑</button>
          </div>
        </div>`).join("");

  // 텍스트
  document.getElementById("text-list").innerHTML = (target.texts||[]).length === 0
    ? "<p class='empty'>텍스트가 없습니다</p>"
    : (target.texts||[]).map((t, i) => `
        <div class="material-item">
          <div style="flex:1">
            <span>✏️ ${t.title}</span>
            <p class="text-preview">${t.content.substring(0,80)}...</p>
          </div>
          <div style="display:flex;gap:4px">
            <button onclick="openEditText(${i},'${encodeURIComponent(t.title)}','${encodeURIComponent(t.content)}')" class="small secondary">✏️</button>
            <button onclick="deleteText(${i})" class="small secondary del-btn">🗑</button>
          </div>
        </div>`).join("");
}

// ─── PDF ───
async function uploadPDFs(files) {
  if (!files.length) return;
  const status = document.getElementById("upload-status");
  status.textContent = `📤 ${files.length}개 업로드 중...`;
  const formData = new FormData();
  formData.append("category", currentCategory);
  if (currentSubCategory) formData.append("sub_category", currentSubCategory);
  for (const file of files) formData.append("files", file);
  const res = await fetch("/upload-pdfs", {method: "POST", body: formData});
  const data = await res.json();
  status.textContent = `✅ ${data.uploaded.length}개 완료!`;
  loadAllMaterials();
  setTimeout(() => status.textContent = "", 2000);
}

function handleDrop(e) { e.preventDefault(); uploadPDFs(e.dataTransfer.files); }

async function deletePDF(filename) {
  await fetch(`/categories/${encodeURIComponent(currentCategory)}/pdfs/${encodeURIComponent(filename)}`, {method: "DELETE"});
  loadAllMaterials();
}

// ─── 링크 ───
async function addLink() {
  const input = document.getElementById("link-input");
  const url = input.value.trim();
  if (!url) return;
  const btn = document.getElementById("add-link-btn");
  const status = document.getElementById("link-status");
  btn.disabled = true; btn.textContent = "읽는 중...";
  status.textContent = "🔄 링크 내용 읽는 중...";
  const res = await fetch(`/categories/${encodeURIComponent(currentCategory)}/links`, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({url, sub: currentSubCategory || null})
  });
  const data = await res.json();
  btn.disabled = false; btn.textContent = "+ 추가";
  if (data.success) { input.value = ""; status.textContent = "✅ 완료!"; loadAllMaterials(); }
  else status.textContent = `❌ ${data.message}`;
  setTimeout(() => status.textContent = "", 2000);
}

function openEditLink(index, url) {
  editTarget = {type: "link", index};
  document.getElementById("edit-modal-title").textContent = "🔗 링크 수정";
  document.getElementById("edit-title-input").style.display = "none";
  document.getElementById("edit-content-input").value = url;
  document.getElementById("edit-modal").style.display = "flex";
}

async function deleteLink(index) {
  await fetch(`/categories/${encodeURIComponent(currentCategory)}/links/${index}`, {method: "DELETE"});
  loadAllMaterials();
}

// ─── 텍스트 ───
async function addText() {
  const title = document.getElementById("text-title-input").value.trim();
  const content = document.getElementById("text-content-input").value.trim();
  if (!content) { alert("내용을 입력해주세요!"); return; }
  const res = await fetch(`/categories/${encodeURIComponent(currentCategory)}/texts`, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({title, content, sub: currentSubCategory || null})
  });
  if ((await res.json()).success) {
    document.getElementById("text-title-input").value = "";
    document.getElementById("text-content-input").value = "";
    loadAllMaterials();
  }
}

function openEditText(index, encodedTitle, encodedContent) {
  editTarget = {type: "text", index};
  document.getElementById("edit-modal-title").textContent = "✏️ 텍스트 수정";
  document.getElementById("edit-title-input").style.display = "block";
  document.getElementById("edit-title-input").value = decodeURIComponent(encodedTitle);
  document.getElementById("edit-content-input").value = decodeURIComponent(encodedContent);
  document.getElementById("edit-modal").style.display = "flex";
}

async function saveEdit() {
  if (!editTarget) return;
  const title = document.getElementById("edit-title-input").value.trim();
  const content = document.getElementById("edit-content-input").value.trim();

  if (editTarget.type === "text") {
    await fetch(`/categories/${encodeURIComponent(currentCategory)}/texts/${editTarget.index}`, {
      method: "PUT",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({title, content, sub: currentSubCategory || null})
    });
  } else if (editTarget.type === "link") {
    await fetch(`/categories/${encodeURIComponent(currentCategory)}/links/${editTarget.index}`, {
      method: "PUT",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({url: content, sub: currentSubCategory || null})
    });
  }
  document.getElementById("edit-modal").style.display = "none";
  loadAllMaterials();
}

async function deleteText(index) {
  await fetch(`/categories/${encodeURIComponent(currentCategory)}/texts/${index}`, {method: "DELETE"});
  loadAllMaterials();
}

// ─── 퀴즈 ───
async function startQuiz() {
  const url = currentSubCategory
    ? `/categories/${encodeURIComponent(currentCategory)}/text?sub=${encodeURIComponent(currentSubCategory)}`
    : `/categories/${encodeURIComponent(currentCategory)}/text`;
  const res = await fetch(url);
  pdfText = (await res.json()).text;
  askedQuestions = [];
  questionCount = 0;
  showScreen("quiz-screen");
  generateQuestion();
}

async function generateQuestion() {
  document.getElementById("loading").style.display = "flex";
  document.getElementById("question-card").style.display = "none";
  wrongCount = 0;
  selectedChoice = null;

  const res = await fetch("/generate-question", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({
      pdf_text: pdfText,
      asked_questions: askedQuestions,
      category: currentCategory
    })
  });
  currentQuestion = await res.json();
  askedQuestions.push(currentQuestion.question);
  questionCount++;

  document.getElementById("loading").style.display = "none";
  document.getElementById("question-card").style.display = "block";
  renderQuestion();
}

function renderQuestion() {
  const q = currentQuestion;
  document.getElementById("hint-box").style.display = "none";
  document.getElementById("result-box").style.display = "none";
  document.getElementById("answer-box").style.display = "none";
  document.getElementById("submit-btn").disabled = false;
  document.getElementById("save-btn").textContent = "⭐ 보관";
  document.getElementById("save-btn").disabled = false;
  document.getElementById("question-count").textContent = `문제 ${questionCount}`;

  const labels = {"multiple_choice":"🔢 객관식","short_answer":"✏️ 서술형","coding":"💻 코딩"};
  const badge = document.getElementById("question-type-badge");
  badge.textContent = labels[q.type] || "";
  badge.className = `badge ${q.type}`;
  document.getElementById("question-text").textContent = q.question;

  document.getElementById("choices-area").style.display = "none";
  document.getElementById("short-answer").style.display = "none";
  document.getElementById("coding-area").style.display = "none";

  if (q.type === "multiple_choice" && q.choices) {
    const area = document.getElementById("choices-area");
    area.style.display = "block";
    area.innerHTML = q.choices.map(c =>
      `<button class="choice-btn" onclick="selectChoice(this,'${c.replace(/'/g,"\\'")}')">${c}</button>`
    ).join("");
  } else if (q.type === "short_answer") {
    const ta = document.getElementById("short-answer");
    ta.style.display = "block"; ta.value = "";
  } else if (q.type === "coding") {
    document.getElementById("coding-area").style.display = "block";
    if (codeEditor) { codeEditor.toTextArea(); codeEditor = null; }
    const ta = document.createElement("textarea");
    const container = document.getElementById("code-editor");
    container.innerHTML = "";
    container.appendChild(ta);
    codeEditor = CodeMirror.fromTextArea(ta, {
      lineNumbers: true, mode: q.language || "python",
      theme: "default", indentUnit: 4
    });
    codeEditor.setSize("100%", "200px");
  }
}

function selectChoice(btn, value) {
  document.querySelectorAll(".choice-btn").forEach(b => b.classList.remove("selected"));
  btn.classList.add("selected");
  selectedChoice = value;
}

async function submitAnswer() {
  const q = currentQuestion;
  let userAnswer = "";
  if (q.type === "multiple_choice") {
    if (!selectedChoice) { alert("선택지를 골라주세요!"); return; }
    userAnswer = selectedChoice;
  } else if (q.type === "short_answer") {
    userAnswer = document.getElementById("short-answer").value.trim();
    if (!userAnswer) { alert("답을 입력해주세요!"); return; }
  } else if (q.type === "coding") {
    userAnswer = codeEditor.getValue().trim();
    if (!userAnswer) { alert("코드를 작성해주세요!"); return; }
  }

  document.getElementById("submit-btn").disabled = true;
  const res = await fetch("/check-answer", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({
      question: q.question, correct_answer: q.answer,
      user_answer: userAnswer, type: q.type
    })
  });
  const result = await res.json();
  showResult(result.correct);
  if (!result.correct) {
    // 틀린 문제 자동 보관
    autoSaveWrong();
    document.getElementById("submit-btn").disabled = false;
  }
}

// 틀린 문제 자동 보관
async function autoSaveWrong() {
  const q = {...currentQuestion, auto_saved: true};
  await fetch("/save-question", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify(q)
  });
}

function showResult(correct) {
  const resultBox = document.getElementById("result-box");
  const badge = document.getElementById("result-badge");
  resultBox.style.display = "block";

  if (correct) {
    badge.textContent = "🎉 정답입니다!";
    badge.className = "result-badge correct";
    document.getElementById("submit-btn").disabled = true;
  } else {
    wrongCount++;
    if (wrongCount === 1) {
      badge.textContent = "❌ 틀렸습니다. 힌트를 확인하세요!";
      badge.className = "result-badge wrong";
      showHint();
    } else {
      badge.textContent = "❌ 틀렸습니다. 정답을 확인하세요.";
      badge.className = "result-badge wrong";
      document.getElementById("correct-answer-text").textContent = currentQuestion.answer;
      document.getElementById("explanation-text").textContent = currentQuestion.explanation;
      document.getElementById("answer-box").style.display = "block";
      document.getElementById("submit-btn").disabled = true;
    }
  }
}

function showHint() {
  const box = document.getElementById("hint-box");
  box.textContent = "💡 " + currentQuestion.hint;
  box.style.display = "block";
}

function nextQuestion() { selectedChoice = null; generateQuestion(); }

async function saveQuestion() {
  const res = await fetch("/save-question", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify(currentQuestion)
  });
  const data = await res.json();
  const btn = document.getElementById("save-btn");
  btn.textContent = data.success ? "⭐ 보관됨!" : "이미 보관됨";
  btn.disabled = true;
}

// ─── 보관함 ───
async function showSaved() {
  prevScreen = document.querySelector(".screen.active")?.id || "category-screen";
  const res = await fetch("/saved-questions");
  const saved = await res.json();
  const list = document.getElementById("saved-list");
  list.innerHTML = saved.length === 0
    ? "<p class='empty'>보관된 문제가 없습니다</p>"
    : saved.map((q, i) => `
        <div class="saved-card ${q.auto_saved ? 'auto-saved' : ''}">
          ${q.auto_saved ? '<span class="auto-badge">❌ 오답</span>' : ''}
          <span class="badge ${q.type}">
            ${q.type==='multiple_choice'?'🔢 객관식':q.type==='coding'?'💻 코딩':'✏️ 서술형'}
          </span>
          <p>${q.question}</p>
          <div class="btn-row">
            <button onclick="practiceFromSaved(${i})">🔁 다시 풀기</button>
            <button onclick="deleteSaved(${i})" class="secondary small">🗑 삭제</button>
          </div>
        </div>`).join("");
  showScreen("saved-screen");
}

async function practiceFromSaved(index) {
  const res = await fetch("/saved-questions");
  const saved = await res.json();
  currentQuestion = saved[index];
  questionCount++;
  wrongCount = 0;
  selectedChoice = null;
  showScreen("quiz-screen");
  document.getElementById("loading").style.display = "none";
  document.getElementById("question-card").style.display = "block";
  renderQuestion();
}

async function deleteSaved(index) {
  if (!confirm("삭제하시겠습니까?")) return;
  await fetch(`/saved-questions/${index}`, {method: "DELETE"});
  showSaved();
}

// ─── 히스토리 ───
async function showHistory() {
  prevScreen = document.querySelector(".screen.active")?.id || "category-screen";
  const res = await fetch("/history");
  const history = await res.json();
  const list = document.getElementById("history-list");

  if (history.length === 0) {
    list.innerHTML = "<p class='empty'>문제 히스토리가 없습니다</p>";
  } else {
    // 최신순 정렬
    const sorted = [...history].reverse();
    list.innerHTML = sorted.map((h, i) => `
      <div class="history-card">
        <div class="history-meta">
          <span class="badge ${h.type}">
            ${h.type==='multiple_choice'?'🔢 객관식':h.type==='coding'?'💻 코딩':'✏️ 서술형'}
          </span>
          <span class="history-cat">📁 ${h.category || "미분류"}</span>
          <span class="history-date">${new Date(h.asked_at).toLocaleString('ko-KR')}</span>
        </div>
        <p class="history-question">${h.question}</p>
        <p class="history-answer">정답: ${h.answer}</p>
      </div>`).join("");
  }
  showScreen("history-screen");
}

async function clearHistory() {
  if (!confirm("히스토리를 전부 삭제하시겠습니까?")) return;
  await fetch("/history", {method: "DELETE"});
  showHistory();
}

function goBack() {
  const back = ["saved-screen","history-screen"].includes(prevScreen)
    ? "category-screen" : prevScreen;
  showScreen(back);
}
