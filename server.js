"use strict";

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const crypto = require("node:crypto");
const { rateLimit } = require("express-rate-limit");
const admin = require("firebase-admin");
const { FieldValue, Timestamp } = require("firebase-admin/firestore");

const PORT = Number(process.env.PORT) || 10000;
const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "topis-exam-portal-2026";
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ||
  "https://topis-exam-portal.onrender.com,https://topis-exam-portal-2026.web.app")
  .split(",").map((value) => value.trim()).filter(Boolean);

function initialiseFirebaseAdmin() {
  if (admin.apps.length) return;

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) {
    throw new Error("Missing FIREBASE_SERVICE_ACCOUNT_JSON environment variable.");
  }

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(raw);
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON.");
  }

  if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) {
    throw new Error("The Firebase service account JSON is missing required fields.");
  }

  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: serviceAccount.project_id || PROJECT_ID,
      clientEmail: serviceAccount.client_email,
      privateKey: serviceAccount.private_key.replace(/\\n/g, "\n")
    }),
    projectId: serviceAccount.project_id || PROJECT_ID
  });
}

initialiseFirebaseAdmin();
const db = admin.firestore();
const auth = admin.auth();

const app = express();
app.disable("x-powered-by");
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({
  origin(origin, callback) {
    // Allow non-browser tools/health checks with no Origin header.
    if (!origin || ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
    return callback(new Error("This website is not allowed to access the TOPIS API."));
  },
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  maxAge: 86400
}));
app.use(express.json({ limit: "2mb" }));

const ALLOWED_CLASSES = [
  "Pry 4", "Pry 5", "Pry 6", "JSS1", "JSS2", "JSS3", "SSS1", "SSS2", "SSS3"
];
const ALLOWED_TERMS = ["First Term", "Second Term", "Third Term", "Mock Examination", "Other"];
const LETTERS = ["A", "B", "C", "D"];

class ApiError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function matchesHash(value, salt, hex) {
  if (typeof salt !== "string" || typeof hex !== "string") return false;
  const calculated = crypto.scryptSync(value, salt, 64);
  const stored = Buffer.from(hex, "hex");
  return stored.length === calculated.length && crypto.timingSafeEqual(calculated, stored);
}

function validateQuestions(questions) {
  return Array.isArray(questions) && questions.length === 60 && questions.every((q) =>
    q && q.type === "mcq" && typeof q.question === "string" && q.question.trim() &&
    q.options && LETTERS.every((letter) =>
      typeof q.options[letter] === "string" && q.options[letter].trim()
    ) && LETTERS.includes(q.correctAnswer)
  );
}

async function requireBearer(req, res, next) {
  try {
    const header = req.get("authorization") || "";
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) throw new ApiError(401, "Please sign in again.", "unauthenticated");
    req.user = await auth.verifyIdToken(match[1], true);
    return next();
  } catch (error) {
    if (error instanceof ApiError) return next(error);
    return next(new ApiError(401, "Your sign-in session is invalid or expired. Please sign in again.", "unauthenticated"));
  }
}

async function requireActiveAdmin(req, res, next) {
  try {
    const snapshot = await db.collection("admins").doc(req.user.uid).get();
    if (!snapshot.exists || snapshot.data().active !== true) {
      throw new ApiError(403, "Active administrator access required.", "permission-denied");
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

function sendOk(res, data) {
  return res.json({ success: true, data });
}

app.get("/health", (req, res) => {
  res.json({ ok: true, service: "TOPIS API", project: PROJECT_ID });
});

// Limit repeated student credential attempts per client IP.
const studentLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 12,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, error: { code: "rate-limited", message: "Too many login attempts. Wait a while and try again." } }
});

// ADMIN: save an examination. The browser must send a Firebase ID token.
app.post("/api/admin/save-examination", requireBearer, requireActiveAdmin, async (req, res, next) => {
  try {
    const {
      title, className, subject, term, academicYear, duration,
      instructions, questions, status, subjectCode
    } = req.body || {};

    if (typeof title !== "string" || !title.trim() ||
        !ALLOWED_CLASSES.includes(className) ||
        typeof subject !== "string" || !subject.trim() ||
        typeof subjectCode !== "string" || subjectCode.trim().length < 4 || subjectCode.trim().length > 40 ||
        !ALLOWED_TERMS.includes(term) ||
        typeof academicYear !== "string" || !academicYear.trim() ||
        !Number.isFinite(Number(duration)) || Number(duration) < 1 ||
        !["draft", "published"].includes(status)) {
      throw new ApiError(400, "Please provide valid examination details.", "invalid-argument");
    }
    if (!validateQuestions(questions)) {
      throw new ApiError(400, "All 60 questions must have four options and a correct answer.", "invalid-argument");
    }

    const salt = crypto.randomBytes(16).toString("hex");
    const subjectCodeHash = crypto.scryptSync(subjectCode.trim().toUpperCase(), salt, 64).toString("hex");
    const examRef = await db.collection("examinations").add({
      title: title.trim(),
      class: className,
      subject: subject.trim(),
      term,
      academicYear: academicYear.trim(),
      duration: Number(duration),
      instructions: String(instructions || "").trim(),
      questions,
      questionCount: questions.length,
      subjectCodeSalt: salt,
      subjectCodeHash,
      status,
      uploadedBy: req.user.uid,
      uploadedByEmail: req.user.email || "",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
    return sendOk(res, { examId: examRef.id });
  } catch (error) { next(error); }
});

// ADMIN: register a student and return the one-time temporary PIN.
app.post("/api/admin/register-student", requireBearer, requireActiveAdmin, async (req, res, next) => {
  try {
    const { admissionNumber, studentName, className, feeStatus } = req.body || {};
    if (typeof admissionNumber !== "string" || !admissionNumber.trim() || admissionNumber.trim().length > 30 ||
        typeof studentName !== "string" || !studentName.trim() || studentName.trim().length > 100 ||
        !ALLOWED_CLASSES.includes(className) || !["paid", "unpaid"].includes(feeStatus)) {
      throw new ApiError(400, "Enter a valid admission number, name, class and fee status.", "invalid-argument");
    }

    const cleanAdmission = admissionNumber.trim();
    const normalizedAdmissionNumber = cleanAdmission.toUpperCase().replace(/\s+/g, "");
    const displayName = studentName.trim().replace(/\s+/g, " ");
    const pin = String(crypto.randomInt(100000, 1000000));
    const pinSalt = crypto.randomBytes(16).toString("hex");
    const pinHash = crypto.scryptSync(pin, pinSalt, 64).toString("hex");
    const studentRef = db.collection("students").doc();
    const credentialRef = db.collection("studentCredentials").doc(studentRef.id);

    await db.runTransaction(async (tx) => {
      const existing = await tx.get(db.collection("students").where("normalizedAdmissionNumber", "==", normalizedAdmissionNumber));
      if (!existing.empty) throw new ApiError(409, "This admission number is already registered.", "already-exists");
      tx.create(studentRef, {
        admissionNumber: cleanAdmission,
        normalizedAdmissionNumber,
        displayName,
        normalizedName: displayName.toLowerCase(),
        className,
        feeStatus,
        active: true,
        createdAt: FieldValue.serverTimestamp(),
        createdBy: req.user.uid
      });
      tx.create(credentialRef, { pinSalt, pinHash, updatedAt: FieldValue.serverTimestamp() });
    });

    return sendOk(res, {
      studentId: studentRef.id,
      admissionNumber: cleanAdmission,
      displayName,
      className,
      feeStatus,
      pin
    });
  } catch (error) { next(error); }
});

// ADMIN: reset a student's PIN.
app.post("/api/admin/reset-student-pin", requireBearer, requireActiveAdmin, async (req, res, next) => {
  try {
    const studentId = req.body?.studentId;
    if (typeof studentId !== "string" || !studentId.trim()) throw new ApiError(400, "A valid student ID is required.", "invalid-argument");
    const studentSnap = await db.collection("students").doc(studentId).get();
    if (!studentSnap.exists) throw new ApiError(404, "Student not found.", "not-found");

    const pin = String(crypto.randomInt(100000, 1000000));
    const pinSalt = crypto.randomBytes(16).toString("hex");
    const pinHash = crypto.scryptSync(pin, pinSalt, 64).toString("hex");
    await db.collection("studentCredentials").doc(studentId).set({ pinSalt, pinHash, updatedAt: FieldValue.serverTimestamp() });
    return sendOk(res, { studentId, admissionNumber: studentSnap.data().admissionNumber, pin });
  } catch (error) { next(error); }
});

// ADMIN: update a student's editable details (for a future UI/API switch).
app.post("/api/admin/update-student", requireBearer, requireActiveAdmin, async (req, res, next) => {
  try {
    const { studentId, studentName, className, feeStatus } = req.body || {};
    if (typeof studentId !== "string" || !studentId.trim() || typeof studentName !== "string" || !studentName.trim() || studentName.trim().length > 100 || !ALLOWED_CLASSES.includes(className) || !["paid", "unpaid"].includes(feeStatus)) {
      throw new ApiError(400, "Provide a valid student ID, name, class and fee status.", "invalid-argument");
    }
    const ref = db.collection("students").doc(studentId);
    const snap = await ref.get();
    if (!snap.exists) throw new ApiError(404, "Student not found.", "not-found");
    const displayName = studentName.trim().replace(/\s+/g, " ");
    await ref.update({ displayName, normalizedName: displayName.toLowerCase(), className, feeStatus, updatedAt: FieldValue.serverTimestamp(), updatedBy: req.user.uid });
    return sendOk(res, { studentId, displayName, className, feeStatus });
  } catch (error) { next(error); }
});

// ADMIN: delete student and credential together.
app.post("/api/admin/delete-student", requireBearer, requireActiveAdmin, async (req, res, next) => {
  try {
    const studentId = req.body?.studentId;
    if (typeof studentId !== "string" || !studentId.trim()) throw new ApiError(400, "A valid student ID is required.", "invalid-argument");
    const studentRef = db.collection("students").doc(studentId);
    const credentialRef = db.collection("studentCredentials").doc(studentId);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(studentRef);
      if (!snap.exists) throw new ApiError(404, "Student not found.", "not-found");
      tx.delete(credentialRef);
      tx.delete(studentRef);
    });
    return sendOk(res, { studentId });
  } catch (error) { next(error); }
});

// STUDENT: verify admission number, PIN and examination code; create one attempt.
app.post("/api/student/login", studentLoginLimiter, async (req, res, next) => {
  try {
    const { admissionNumber, pin, subjectCode } = req.body || {};
    if (typeof admissionNumber !== "string" || typeof pin !== "string" || typeof subjectCode !== "string" ||
        !admissionNumber.trim() || !pin.trim() || !subjectCode.trim() ||
        admissionNumber.length > 30 || pin.length > 32 || subjectCode.length > 40) {
      throw new ApiError(400, "Enter your admission number, PIN and subject code.", "invalid-argument");
    }

    const normalizedAdmissionNumber = admissionNumber.trim().toUpperCase().replace(/\s+/g, "");
    const found = await db.collection("students").where("normalizedAdmissionNumber", "==", normalizedAdmissionNumber).limit(2).get();
    if (found.size !== 1) throw new ApiError(403, "The login details could not be verified.", "permission-denied");

    const studentDoc = found.docs[0];
    const student = studentDoc.data();
    const credentialSnap = await db.collection("studentCredentials").doc(studentDoc.id).get();
    if (!credentialSnap.exists) throw new ApiError(403, "The login details could not be verified.", "permission-denied");
    const credentials = credentialSnap.data();

    if (student.active !== true || student.feeStatus !== "paid" || !credentials.pinSalt || !credentials.pinHash || !matchesHash(pin, credentials.pinSalt, credentials.pinHash)) {
      throw new ApiError(403, "The login details could not be verified.", "permission-denied");
    }

    const published = await db.collection("examinations").where("status", "==", "published").get();
    const examDoc = published.docs.find((doc) => {
      const exam = doc.data();
      return exam.subjectCodeSalt && exam.subjectCodeHash && matchesHash(subjectCode.trim().toUpperCase(), exam.subjectCodeSalt, exam.subjectCodeHash);
    });
    if (!examDoc) throw new ApiError(403, "The login details could not be verified.", "permission-denied");

    const exam = examDoc.data();
    const now = Date.now();
    const opensAt = exam.opensAt?.toMillis?.() ?? null;
    const closesAt = exam.closesAt?.toMillis?.() ?? null;
    if (opensAt && now < opensAt) throw new ApiError(412, "This examination has not opened yet.", "failed-precondition");
    if (closesAt && now > closesAt) throw new ApiError(412, "This examination has closed.", "failed-precondition");

    const questions = exam.questions || [];
    if (questions.length !== 60) throw new ApiError(412, "This examination paper is not ready.", "failed-precondition");

    const attemptRef = db.collection("examAttempts").doc(`${studentDoc.id}_${examDoc.id}`);
    const durationMinutes = Number(exam.duration) || 60;
    const proposedDeadline = now + durationMinutes * 60 * 1000;
    const finalDeadline = closesAt ? Math.min(proposedDeadline, closesAt) : proposedDeadline;

    await db.runTransaction(async (tx) => {
      const existing = await tx.get(attemptRef);
      if (existing.exists) throw new ApiError(409, "An attempt has already been recorded for this subject.", "already-exists");
      tx.create(attemptRef, {
        studentId: studentDoc.id,
        admissionNumber: student.admissionNumber,
        studentName: student.displayName,
        examId: examDoc.id,
        subjectName: exam.subject || "Examination",
        status: "inProgress",
        startedAt: Timestamp.fromMillis(now),
        deadlineAt: Timestamp.fromMillis(finalDeadline),
        durationMinutes,
        totalQuestions: questions.length
      });
    });

    const customToken = await auth.createCustomToken(studentDoc.id, { role: "student", subjectId: examDoc.id });
    return sendOk(res, {
      customToken,
      displayName: student.displayName,
      admissionNumber: student.admissionNumber,
      subjectName: exam.subject || "Examination",
      durationMinutes,
      questions: questions.map((q, i) => ({ id: `q_${i}`, text: q.question, options: q.options }))
    });
  } catch (error) { next(error); }
});

// STUDENT: submit answers. Only the server reads the answer key and marks the paper.
app.post("/api/student/submit-exam", requireBearer, async (req, res, next) => {
  try {
    if (req.user.role !== "student" || !req.user.subjectId) throw new ApiError(403, "Student examination access required.", "permission-denied");
    const answers = req.body?.answers;
    if (!answers || typeof answers !== "object" || Array.isArray(answers)) throw new ApiError(400, "Answers are missing or invalid.", "invalid-argument");

    const studentId = req.user.uid;
    const examId = req.user.subjectId;
    const attemptRef = db.collection("examAttempts").doc(`${studentId}_${examId}`);
    const examRef = db.collection("examinations").doc(examId);

    const result = await db.runTransaction(async (tx) => {
      const attemptSnap = await tx.get(attemptRef);
      const examSnap = await tx.get(examRef);
      if (!attemptSnap.exists) throw new ApiError(412, "No examination attempt was found.", "failed-precondition");
      if (!examSnap.exists) throw new ApiError(404, "Examination not found.", "not-found");
      const attempt = attemptSnap.data();
      const exam = examSnap.data();
      if (attempt.status !== "inProgress") throw new ApiError(409, "This examination has already been submitted.", "already-exists");
      const now = Date.now();
      const deadline = attempt.deadlineAt?.toMillis?.();
      if (deadline && now > deadline) throw new ApiError( deadline + 5 * 60 * 1000 < now ? 403 : 408, "The examination time has expired.", "deadline-exceeded");
      const questions = exam.questions || [];
      if (questions.length !== attempt.totalQuestions) throw new ApiError(412, "The examination paper has changed. Contact the school.", "failed-precondition");
      const validIds = new Set(questions.map((_, i) => `q_${i}`));
      const submittedAnswers = {};
      for (const [questionId, rawAnswer] of Object.entries(answers)) {
        if (!validIds.has(questionId)) throw new ApiError(400, "An invalid question was submitted.", "invalid-argument");
        if (rawAnswer === null || rawAnswer === "" || rawAnswer === undefined) continue;
        const answer = String(rawAnswer).toUpperCase();
        if (!LETTERS.includes(answer)) throw new ApiError(400, "An invalid answer choice was submitted.", "invalid-argument");
        submittedAnswers[questionId] = answer;
      }
      let score = 0;
      questions.forEach((q, i) => { if (submittedAnswers[`q_${i}`] && submittedAnswers[`q_${i}`] === String(q.correctAnswer || "").toUpperCase()) score++; });
      const totalQuestions = questions.length;
      const percentage = totalQuestions ? Math.round((score / totalQuestions) * 10000) / 100 : 0;
      tx.update(attemptRef, {
        status: "submitted",
        answers: submittedAnswers,
        score,
        totalQuestions,
        percentage,
        submittedAt: Timestamp.fromMillis(now),
        markedAutomatically: true
      });
      return { score, totalQuestions, percentage, submitted: true };
    });
    return sendOk(res, result);
  } catch (error) { next(error); }
});

app.use((req, res) => {
  res.status(404).json({ success: false, error: { code: "not-found", message: "API route not found." } });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = Number(error.status) || (error.message?.includes("not allowed") ? 403 : 500);
  const code = error.code || (status === 500 ? "internal" : "request-failed");
  if (status >= 500) console.error("TOPIS API error:", error);
  return res.status(status).json({
    success: false,
    error: {
      code,
      message: status >= 500 ? "The server could not complete this request. Check the Render service logs." : error.message
    }
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`TOPIS API listening on port ${PORT}`);
});
