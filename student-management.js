
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";

import {
  getAuth,
  onAuthStateChanged,
  browserLocalPersistence,
  setPersistence,
  connectAuthEmulator
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

import {
  getFirestore,
  collection,
  getDocs,
  doc,
  getDoc,
  updateDoc,
  serverTimestamp,
  connectFirestoreEmulator
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// ======================================================
// TOPIS STUDENT MANAGEMENT
// Firebase Authentication + Firestore + Render API
// ======================================================

// FIREBASE CONFIGURATION
const firebaseConfig = {
  apiKey: "AIzaSyC6IAd0G0gNjWlgrbiMphWpCzTAGfQExCxk",
  authDomain: "topis-exam-portal-2026.firebaseapp.com",
  projectId: "topis-exam-portal-2026",
  storageBucket: "topis-exam-portal-2026.firebasestorage.app",
  messagingSenderId: "92059949588",
  appId: "1:92059949588:web:cda8691388e0e33f00e501"
};

// INITIALISE FIREBASE
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// RENDER BACKEND URL
const TOPIS_API_BASE = "https://backend-1-1jj2.onrender.com";

// ALLOWED CLASSES
const ALLOWED_CLASSES = [
  "Pry 4",
  "Pry 5",
  "Pry 6",
  "JSS1",
  "JSS2",
  "JSS3",
  "SSS1",
  "SSS2",
  "SSS3"
];

// ======================================================
// LOCAL FIREBASE EMULATORS
// ONLY USED ON YOUR OWN COMPUTER
// ======================================================

const isLocal =
  location.hostname === "localhost" ||
  location.hostname === "127.0.0.1";

if (isLocal) {
  try {
    connectAuthEmulator(
      auth,
      "http://127.0.0.1:9099",
      { disableWarnings: true }
    );

    connectFirestoreEmulator(
      db,
      "127.0.0.1",
      8080
    );

    console.info("TOPIS: Local Firebase emulators connected.");

  } catch (error) {
    console.warn("TOPIS emulator connection:", error);
  }
}

// ======================================================
// PAGE ELEMENTS
// ======================================================

const form = document.getElementById("studentForm");
const studentList = document.getElementById("studentList");

const formMessage = document.getElementById("formMessage");
const listMessage = document.getElementById("listMessage");

const searchInput = document.getElementById("searchStudent");
const saveButton = document.getElementById("saveStudent");

let currentStudents = [];
let currentUser = null;

// ======================================================
// MESSAGE HANDLING
// ======================================================

function showMessage(element, message, isError = false) {
  if (!element) return;

  element.textContent = message;
  element.style.color = isError ? "#b42318" : "#16803c";
}

function errorText(error) {
  const code = error?.code || "unknown";
  const message = error?.message || "No additional error message was provided.";

  const friendly = {
    "unauthenticated":
      "Your administrator session has expired. Sign in again.",

    "permission-denied":
      "Access denied. Check that your account is an active administrator and that Firestore rules allow this operation.",

    "already-exists":
      "This admission number is already registered.",

    "invalid-argument":
      "Some information is invalid. Check the admission number, name, class and fee status.",

    "not-found":
      "The requested student record could not be found.",

    "network-error":
      "The browser could not reach the TOPIS Render backend. Check the connection, backend status and CORS settings.",

    "unavailable":
      "The service is temporarily unavailable. Please try again.",

    "internal":
      "The server encountered an internal error. Check the Render backend logs.",

    "failed-precondition":
      "This operation cannot be completed in the current configuration."
  };

  if (code === "permission-denied" ||
      code === "unauthenticated" ||
      code === "already-exists" ||
      code === "invalid-argument" ||
      code === "not-found" ||
      code === "network-error" ||
      code === "unavailable" ||
      code === "internal" ||
      code === "failed-precondition") {
    return `${friendly[code]} [${code}]`;
  }

  if (message.toLowerCase().includes("failed to fetch")) {
    return "Could not connect to the Render backend. Check the backend URL, CORS settings and Render service.";
  }

  return `${message} [${code}]`;
}

// ======================================================
// SECURE RENDER API CONNECTION
// ======================================================

async function apiPost(path, payload) {
  if (!currentUser) {
    throw new Error("Administrator session not found. Sign in again.");
  }

  // Obtain a fresh Firebase authentication token.
  const idToken = await currentUser.getIdToken();

  let response;

  try {
    response = await fetch(`${TOPIS_API_BASE}${path}`, {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${idToken}`
      },

      body: JSON.stringify(payload)
    });

  } catch (error) {
    const connectionError = new Error(
      "Could not reach the TOPIS Render backend. Check the backend connection and CORS settings."
    );

    connectionError.code = "network-error";
    throw connectionError;
  }

  const result = await response.json().catch(() => ({}));

  if (!response.ok || result.success !== true) {
    const error = new Error(
      result.error?.message ||
      `API request failed with status ${response.status}.`
    );

    error.code =
      result.error?.code ||
      (response.status >= 500 ? "internal" : "request-failed");

    throw error;
  }

  // The backend returns { success: true, data: {...} }.
  // Return the contents of data directly.
  return result.data || {};
}

// ======================================================
// TABLE HELPERS
// ======================================================

function setBusyRow(message) {
  if (!studentList) return;

  studentList.innerHTML = "";

  const row = document.createElement("tr");
  const cell = document.createElement("td");

  cell.colSpan = 6;
  cell.textContent = message;

  row.appendChild(cell);
  studentList.appendChild(row);
}

function normalizeName(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function makeCell(value) {
  const cell = document.createElement("td");

  cell.textContent =
    value == null || value === ""
      ? "—"
      : String(value);

  return cell;
}

// ======================================================
// LOAD STUDENTS FROM FIRESTORE
// ======================================================

async function loadStudents() {
  setBusyRow("Loading registered students...");

  showMessage(listMessage, "");

  try {
    const snapshot = await getDocs(
      collection(db, "students")
    );

    currentStudents = snapshot.docs.map(item => ({
      id: item.id,
      ...item.data()
    }));

    renderStudents();

    showMessage(
      listMessage,
      `${currentStudents.length} student(s) loaded.`
    );

  } catch (error) {
    console.error("TOPIS STUDENT LOAD ERROR:", error);

    setBusyRow("Students could not be loaded.");

    showMessage(
      listMessage,
      errorText(error),
      true
    );
  }
}

// ======================================================
// DISPLAY AND SEARCH STUDENTS
// ======================================================

function renderStudents() {
  if (!studentList) return;

  const search = (
    searchInput?.value || ""
  ).trim().toLowerCase();

  const filtered = currentStudents.filter(student => {
    return [
      student.admissionNumber,
      student.displayName,
      student.className,
      student.feeStatus,
      student.active === true ? "active" : "inactive"
    ].some(value =>
      String(value || "")
        .toLowerCase()
        .includes(search)
    );
  });

  studentList.innerHTML = "";

  if (!filtered.length) {
    setBusyRow(
      search
        ? "No matching students found."
        : "No students have been registered yet."
    );

    return;
  }

  for (const student of filtered) {
    const row = document.createElement("tr");

    row.append(
      makeCell(student.admissionNumber || "Not assigned"),
      makeCell(student.displayName || "Unnamed"),
      makeCell(student.className),
      makeCell(student.feeStatus || "unpaid"),
      makeCell(student.active === true ? "Active" : "Inactive")
    );

    const actions = document.createElement("td");

    // EDIT BUTTON
    const editButton = document.createElement("button");

    editButton.type = "button";
    editButton.className = "action-btn edit-btn";
    editButton.textContent = "Edit";

    editButton.addEventListener("click", () => {
      editStudent(student);
    });

    // FEE BUTTON
    const feeButton = document.createElement("button");

    feeButton.type = "button";
    feeButton.className = "action-btn status-btn";

    feeButton.textContent =
      student.feeStatus === "paid"
        ? "Mark Unpaid"
        : "Mark Paid";

    feeButton.addEventListener("click", () => {
      changeFeeStatus(student);
    });

    // ACTIVATE BUTTON
    const activeButton = document.createElement("button");

    activeButton.type = "button";
    activeButton.className = "action-btn";

    activeButton.textContent =
      student.active === true
        ? "Deactivate"
        : "Activate";

    activeButton.addEventListener("click", () => {
      toggleStudent(student);
    });

    // RESET PIN BUTTON
    const pinButton = document.createElement("button");

    pinButton.type = "button";
    pinButton.className = "action-btn";
    pinButton.textContent = "Reset PIN";

    pinButton.addEventListener("click", () => {
      resetStudentPin(student);
    });

    actions.append(
      editButton,
      feeButton,
      activeButton,
      pinButton
    );

    row.appendChild(actions);
    studentList.appendChild(row);
  }
}

// ======================================================
// REGISTER STUDENT THROUGH RENDER BACKEND
// ======================================================

if (form) {
  form.addEventListener("submit", async event => {
    event.preventDefault();

    if (!currentUser) {
      showMessage(
        formMessage,
        "Admin session not verified. Sign in again.",
        true
      );

      return;
    }

    const admissionNumber =
      document.getElementById("admissionNumber")?.value.trim();

    const studentName =
      document.getElementById("studentName")?.value.trim();

    const className =
      document.getElementById("className")?.value;

    const feeStatus =
      document.getElementById("feeStatus")?.value;

    if (
      !admissionNumber ||
      !studentName ||
      !className ||
      !feeStatus
    ) {
      showMessage(
        formMessage,
        "Complete all required fields.",
        true
      );

      return;
    }

    if (!ALLOWED_CLASSES.includes(className)) {
      showMessage(
        formMessage,
        "Please select a valid student class.",
        true
      );

      return;
    }

    if (!["paid", "unpaid"].includes(feeStatus)) {
      showMessage(
        formMessage,
        "Please select a valid fee status.",
        true
      );

      return;
    }

    if (saveButton) {
      saveButton.disabled = true;
      saveButton.textContent = "Registering...";
    }

    showMessage(
      formMessage,
      "Registering student securely..."
    );

    try {
      const data = await apiPost(
        "/api/admin/register-student",
        {
          admissionNumber,
          studentName,
          className,
          feeStatus
        }
      );

      // The Render API returns the PIN directly inside data.
      if (!data.pin || !data.admissionNumber) {
        throw new Error(
          "The backend did not return the required student registration information."
        );
      }

      form.reset();

      await loadStudents();

      showMessage(
        formMessage,
        `Student registered successfully. Admission Number: ${data.admissionNumber}. Temporary PIN: ${data.pin}. Copy it now.`
      );

      // Display the one-time PIN to the administrator.
      alert(
        `STUDENT REGISTERED SUCCESSFULLY\n\n` +
        `Name: ${data.displayName}\n` +
        `Admission Number: ${data.admissionNumber}\n` +
        `Class: ${data.className}\n` +
        `Fee Status: ${data.feeStatus}\n` +
        `Temporary PIN: ${data.pin}\n\n` +
        `IMPORTANT: Save this PIN now. It will not be displayed again.`
      );

    } catch (error) {
      console.error(
        "TOPIS STUDENT REGISTRATION ERROR:",
        error
      );

      showMessage(
        formMessage,
        errorText(error),
        true
      );

    } finally {
      if (saveButton) {
        saveButton.disabled = false;
        saveButton.textContent = "Register Student";
      }
    }
  });
}

// ======================================================
// EDIT STUDENT DETAILS THROUGH RENDER BACKEND
// ======================================================

async function editStudent(student) {
  if (!currentUser) {
    alert("Administrator session not found. Sign in again.");
    return;
  }

  const enteredName = prompt(
    "Enter the student's full name:",
    student.displayName || ""
  );

  if (enteredName === null) return;

  const cleanName = enteredName
    .trim()
    .replace(/\s+/g, " ");

  if (!cleanName) {
    alert("Student name cannot be empty.");
    return;
  }

  const enteredClass = prompt(
    `Enter the student's class exactly as shown:\n${ALLOWED_CLASSES.join(", ")}`,
    student.className || ""
  );

  if (enteredClass === null) return;

  const cleanClass = enteredClass.trim();

  if (!ALLOWED_CLASSES.includes(cleanClass)) {
    alert("Invalid class. Use one of the listed class values.");
    return;
  }

  try {
    await apiPost(
      "/api/admin/update-student",
      {
        studentId: student.id,
        studentName: cleanName,
        className: cleanClass,
        feeStatus:
          student.feeStatus === "paid"
            ? "paid"
            : "unpaid"
      }
    );

    await loadStudents();

    showMessage(
      listMessage,
      "Student details updated successfully."
    );

  } catch (error) {
    console.error("TOPIS EDIT STUDENT ERROR:", error);

    showMessage(
      listMessage,
      errorText(error),
      true
    );
  }
}

// ======================================================
// CHANGE STUDENT FEE STATUS THROUGH RENDER BACKEND
// ======================================================

async function changeFeeStatus(student) {
  if (!currentUser) {
    alert("Administrator session not found. Sign in again.");
    return;
  }

  const newStatus =
    student.feeStatus === "paid"
      ? "unpaid"
      : "paid";

  if (!confirm(
    `Change ${student.displayName}'s fee status to ${newStatus}?`
  )) {
    return;
  }

  try {
    await apiPost(
      "/api/admin/update-student",
      {
        studentId: student.id,
        studentName: student.displayName,
        className: student.className,
        feeStatus: newStatus
      }
    );

    await loadStudents();

    showMessage(
      listMessage,
      "Student fee status updated successfully."
    );

  } catch (error) {
    console.error("TOPIS FEE UPDATE ERROR:", error);

    showMessage(
      listMessage,
      errorText(error),
      true
    );
  }
}

// ======================================================
// ACTIVATE OR DEACTIVATE STUDENT
// Uses existing Firestore student record.
// ======================================================

async function toggleStudent(student) {
  if (!currentUser) {
    alert("Administrator session not found. Sign in again.");
    return;
  }

  const newStatus = student.active !== true;

  if (!confirm(
    `${newStatus ? "Activate" : "Deactivate"} ${student.displayName}?`
  )) {
    return;
  }

  try {
    await updateDoc(
      doc(db, "students", student.id),
      {
        active: newStatus,
        updatedAt: serverTimestamp()
      }
    );

    await loadStudents();

    showMessage(
      listMessage,
      `Student ${newStatus ? "activated" : "deactivated"} successfully.`
    );

  } catch (error) {
    console.error("TOPIS STUDENT STATUS ERROR:", error);

    showMessage(
      listMessage,
      errorText(error),
      true
    );
  }
}

// ======================================================
// RESET STUDENT PIN THROUGH RENDER BACKEND
// ======================================================

async function resetStudentPin(student) {
  if (!currentUser) {
    alert("Administrator session not found. Sign in again.");
    return;
  }

  if (!confirm(
    `Generate a new PIN for ${student.displayName} (${student.admissionNumber})?`
  )) {
    return;
  }

  try {
    const data = await apiPost(
      "/api/admin/reset-student-pin",
      {
        studentId: student.id
      }
    );

    if (!data.pin) {
      throw new Error(
        "The backend did not return a new student PIN."
      );
    }

    alert(
      `NEW STUDENT PIN\n\n` +
      `Name: ${student.displayName}\n` +
      `Admission Number: ${data.admissionNumber}\n` +
      `New PIN: ${data.pin}\n\n` +
      `Give this PIN securely to the student.`
    );

    showMessage(
      listMessage,
      `A new PIN was generated for ${student.displayName}.`
    );

  } catch (error) {
    console.error("TOPIS RESET PIN ERROR:", error);

    showMessage(
      listMessage,
      errorText(error),
      true
    );
  }
}

// ======================================================
// STUDENT SEARCH
// ======================================================

if (searchInput) {
  searchInput.addEventListener(
    "input",
    renderStudents
  );
}

// ======================================================
// VERIFY ACTIVE ADMINISTRATOR
// ======================================================

async function verifyAdmin(user) {
  currentUser = user;

  try {
    const adminSnapshot = await getDoc(
      doc(db, "admins", user.uid)
    );

    if (
      !adminSnapshot.exists() ||
      adminSnapshot.data()?.active !== true
    ) {
      currentUser = null;

      setBusyRow(
        "This account is not authorised as an active administrator."
      );

      showMessage(
        listMessage,
        "Admin access denied. Check admins/{your UID} and ensure active is true.",
        true
      );

      return;
    }

    showMessage(
      listMessage,
      "Administrator verified. Loading student records..."
    );

    await loadStudents();

  } catch (error) {
    currentUser = null;

    console.error(
      "TOPIS ADMIN VERIFICATION ERROR:",
      error
    );

    setBusyRow("Admin verification failed.");

    showMessage(
      listMessage,
      errorText(error),
      true
    );
  }
}

// ======================================================
// FIREBASE AUTHENTICATION
// ======================================================

setBusyRow("Checking administrator session...");

setPersistence(
  auth,
  browserLocalPersistence
)
  .then(() => {
    onAuthStateChanged(auth, user => {

      if (!user) {
        currentUser = null;

        setBusyRow(
          "Please sign in through the admin page, then return here."
        );

        showMessage(
          listMessage,
          "No signed-in administrator session was found.",
          true
        );

        return;
      }

      verifyAdmin(user);
    });
  })
  .catch(error => {
    currentUser = null;

    console.error(
      "TOPIS AUTH INITIALISATION ERROR:",
      error
    );

    showMessage(
      listMessage,
      errorText(error),
      true
    );

    setBusyRow(
      "Could not initialise administrator authentication."
    );
  });

// ======================================================
// END OF TOPIS STUDENT MANAGEMENT
// ======================================================
