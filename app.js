import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInWithCustomToken } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyC6IAd0G0gNjWlgrbiMphWpCzTAGfQExCxk",
  authDomain: "topis-exam-portal-2026.firebaseapp.com",
  projectId: "topis-exam-portal-2026",
  appId: "1:92059949588:web:4ad82a3495d8bcd000e501"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

// Set this to the URL Render assigns to the new TOPIS Web Service.
const TOPIS_API_BASE = "https://YOUR-RENDER-BACKEND.onrender.com";

async function apiPost(path, payload, requireSignIn = false) {
  const headers = { "Content-Type": "application/json" };
  if (requireSignIn) {
    if (!auth.currentUser) throw new Error("Student session expired. Please contact the school.");
    headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
  }
  const response = await fetch(`${TOPIS_API_BASE}${path}`, {
    method: "POST", headers, body: JSON.stringify(payload)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.success !== true) {
    const error = new Error(result.error?.message || `API request failed (${response.status}).`);
    error.code = result.error?.code || "api/error";
    throw error;
  }
  return result.data || {};
}

const $ = id => document.getElementById(id);

let questions = [];
let answers = {};
let index = 0;
let timerId = null;
let remaining = 0;
let submissionInProgress = false;


// RANDOMIZE QUESTION ORDER
function shuffleQuestions(arr) {
  const shuffled = [...arr];

  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));

    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  return shuffled;
}


// TOGGLE PIN VISIBILITY
$("togglePin").onclick = () => {
  const x = $("studentPin");

  x.type = x.type === "password" ? "text" : "password";

  $("togglePin").textContent =
    x.type === "password" ? "Show" : "Hide";
};


// STATUS MESSAGE
function status(t, ok = false) {
  $("status").textContent = t;
  $("status").className = "status" + (ok ? " ok" : "");
}


// STUDENT LOGIN
$("loginForm").addEventListener("submit", async e => {
  e.preventDefault();

  const b = $("loginButton");
  b.disabled = true;

  status("Verifying your examination access…");

  try {
    const loginData = await apiPost("/api/student/login", {
      admissionNumber: $("admissionNumber").value.trim(),
      pin: $("studentPin").value.trim(),
      subjectCode: $("subjectCode").value.trim()
    });

    if (!loginData.customToken) {
      throw Error("Login service response is incomplete.");
    }

    await signInWithCustomToken(auth, loginData.customToken);

    $("student-login").classList.add("hidden");
    $("examShell").classList.remove("hidden");

    $("examSubject").textContent =
      loginData.subjectName || "Examination";

    $("candidateLabel").textContent =
      loginData.displayName || "";

    // RANDOMIZE QUESTIONS
    questions = shuffleQuestions(loginData.questions || []);

    if (questions.length !== 60) {
      $("questionText").textContent =
        "The examination paper is not yet published. Contact the school administrator.";

      return;
    }

    draw();

    startTimer(Number(loginData.durationMinutes) || 60);

  } catch (err) {
    status(err.message || "Unable to sign in. Contact the school.");
  } finally {
    b.disabled = false;
    b.innerHTML = 'Login <span>→</span>';
  }
});


// DISPLAY QUESTION
function draw() {
  const q = questions[index];

  $("questionCount").textContent =
    `Question ${index + 1} of 60`;

  $("questionNumber").textContent =
    `QUESTION ${index + 1}`;

  $("questionText").textContent = q.text;

  $("options").replaceChildren();

  ["A", "B", "C", "D"].forEach(k => {
    const l = document.createElement("label");

    l.className = "option";

    const i = document.createElement("input");

    i.type = "radio";
    i.name = "answer";
    i.checked = answers[index] === k;

    i.onchange = () => {
      answers[index] = k;
      progress();
    };

    const s = document.createElement("span");

    s.textContent = `${k}. ${q.options[k] || ""}`;

    l.append(i, s);

    $("options").append(l);
  });

  $("previousButton").disabled = index === 0;
  $("nextButton").disabled = index === 59;

  grid();
  progress();
}


// QUESTION NAVIGATION GRID
function grid() {
  $("questionGrid").replaceChildren();

  questions.forEach((_, n) => {
    const b = document.createElement("button");

    b.textContent = n + 1;

    b.className =
      (answers[n] ? "answered " : "") +
      (n === index ? "current" : "");

    b.onclick = () => {
      index = n;
      draw();
    };

    $("questionGrid").append(b);
  });
}


// PROGRESS
function progress() {
  const n = Object.keys(answers).length;

  $("progressText").textContent =
    `Answered: ${n} | Unanswered: ${60 - n}`;

  $("progressBar").style.width =
    `${n / 60 * 100}%`;

  grid();
}


// NEXT QUESTION
$("nextButton").onclick = () => {
  if (index < 59) {
    index++;
    draw();
  }
};


// PREVIOUS QUESTION
$("previousButton").onclick = () => {
  if (index > 0) {
    index--;
    draw();
  }
};


// SUBMIT BUTTON
$("submitButton").onclick = confirmSubmit;


// KEYBOARD SHORTCUTS
document.addEventListener("keydown", e => {
  if (
    $("examShell").classList.contains("hidden") ||
    ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)
  ) return;

  const k = e.key.toLowerCase();

  if (k === "n") $("nextButton").click();

  if (k === "p") $("previousButton").click();

  if (k === "s") confirmSubmit();
});


// EXAM TIMER
function startTimer(min) {
  remaining = min * 60;

  clearInterval(timerId);

  const tick = () => {
    const m = Math.floor(remaining / 60);
    const s = remaining % 60;

    $("timer").textContent =
      `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;

    if (remaining <= 0) {
      clearInterval(timerId);
      submitExam(true);
      return;
    }

    remaining--;
  };

  tick();

  timerId = setInterval(tick, 1000);
}


// CONFIRM SUBMISSION
function confirmSubmit() {
  if (submissionInProgress) return;

  const n = Object.keys(answers).length;

  if (confirm(
    `Submit your examination?\n\nAnswered: ${n}\nUnanswered: ${60 - n}\n\nThis action cannot be undone.`
  )) {
    submitExam(false);
  }
}


// SUBMIT EXAM TO FIREBASE
async function submitExam(auto) {
  if (submissionInProgress) return;

  submissionInProgress = true;

  clearInterval(timerId);

  // MAP ANSWERS TO ORIGINAL QUESTION IDS
  const submittedAnswers = {};

  questions.forEach((q, i) => {
    if (answers[i] && q.id) {
      submittedAnswers[q.id] = answers[i];
    }
  });

  $("submitButton").disabled = true;

  $("submitButton").textContent = "Submitting...";

  try {
    const data = await apiPost("/api/student/submit-exam", {
      answers: submittedAnswers
    }, true);

    alert(
      "Examination submitted successfully!\n\n" +
      "Score: " + data.score + "/" + data.totalQuestions +
      "\nPercentage: " + data.percentage + "%"
    );

    $("submitButton").textContent = "Submitted";

    $("submitButton").disabled = true;

  } catch (err) {
    submissionInProgress = false;

    $("submitButton").disabled = false;

    $("submitButton").textContent = "Submit Examination";

    alert(
      (auto ? "Time is up, but submission failed.\n\n" : "Submission failed.\n\n") +
      (err.message || "Please contact the school administrator.")
    );
  }
}