import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";

import {
  getAuth,
  onAuthStateChanged,
  browserLocalPersistence,
  setPersistence
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

import {
  getFirestore,
  collection,
  getDocs,
  doc,
  getDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

import {
  getFunctions,
  httpsCallable
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";

// ======================================================
// FIREBASE CONFIGURATION
// ======================================================

const firebaseConfig = {
  apiKey: "AIzaSyC6IAd0GgNjWlgrbiMphWpCzTAGfQExCxk",
  authDomain: "topis-exam-portal-2026.firebaseapp.com",
  projectId: "topis-exam-portal-2026",
  storageBucket: "topis-exam-portal-2026.firebasestorage.app",
  messagingSenderId: "92059949588",
  appId: "1:92059949588:web:cda8691388e0e33f00e501"
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app, "europe-west1");

// Hosted version: no local emulator connections.

// ======================================================
// BACKEND CALLABLE FUNCTIONS
// ======================================================

const registerStudentCall = httpsCallable(functions, "registerStudent");
const updateStudentCall = httpsCallable(functions, "updateStudent");
const deleteStudentCall = httpsCallable(functions, "deleteStudent");
const resetStudentPinCall = httpsCallable(functions, "resetStudentPin");

// ======================================================
// PAGE ELEMENTS
// ======================================================

const form = document.getElementById("studentForm");
const studentList = document.getElementById("studentList");
const formMessage = document.getElementById("formMessage");
const listMessage = document.getElementById("listMessage");
const searchInput = document.getElementById("searchStudent");
const saveButton = document.getElementById("saveStudent");

const admissionInput = document.getElementById("admissionNumber");
const nameInput = document.getElementById("studentName");
const classInput = document.getElementById("className");
const feeInput = document.getElementById("feeStatus");

let currentStudents = [];
let currentUser = null;
let busy = false;

// ======================================================
// HELPERS
// ======================================================

function showMessage(element, message, isError = false) {
  if (!element) return;

  element.textContent = message;
  element.style.color = isError ? "#b42318" : "#16803c";
}

function normalizeName(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function normalizeAdmissionNumber(value) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

// The HTML uses Pry4/Pry5/Pry6.
// The backend stores Pry 4/Pry 5/Pry 6.

function canonicalClass(value) {
  const raw = String(value || "").trim();

  const map = {
    "Pry4": "Pry 4",
    "Pry 4": "Pry 4",
    "Pry5": "Pry 5",
    "Pry 5": "Pry 5",
    "Pry6": "Pry 6",
    "Pry 6": "Pry 6",

    "JSS1": "JSS1",
    "JSS2": "JSS2",
    "JSS3": "JSS3",

    "SSS1": "SSS1",
    "SSS2": "SSS2",
    "SSS3": "SSS3"
  };

  return map[raw] || raw;
}

function setBusy(isBusy) {
  busy = isBusy;

  if (saveButton) {
    saveButton.disabled = isBusy;
    saveButton.textContent = isBusy
      ? "Please wait..."
      : "Register Student";
  }
}

function setPageBusy(message) {
  if (!studentList) return;

  studentList.replaceChildren();

  const row = document.createElement("tr");
  const cell = document.createElement("td");

  cell.colSpan = 6;
  cell.textContent = message;

  row.appendChild(cell);
  studentList.appendChild(row);
}

function getCallableError(error) {
  const code = error?.code || "unknown";
  const message = error?.message || "An unexpected error occurred.";

  return `${code}: ${message}`;
}

function addCell(row, value) {
  const cell = document.createElement("td");

  cell.textContent =
    value == null || value === ""
      ? "—"
      : String(value);

  row.appendChild(cell);

  return cell;
}

// ======================================================
// LOAD STUDENTS
// ======================================================

async function loadStudents() {
  if (!currentUser) return;

  setPageBusy("Loading students...");

  try {
    const snapshot = await getDocs(collection(db, "students"));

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
    console.error("STUDENT LOAD ERROR:", error);

    setPageBusy("Unable to load students.");

    showMessage(
      listMessage,
      getCallableError(error),
      true
    );
  }
}

// ======================================================
// RENDER STUDENT TABLE
// ======================================================

function renderStudents() {
  if (!studentList) return;

  const search = String(searchInput?.value || "")
    .trim()
    .toLowerCase();

  const filtered = currentStudents.filter(student => {
    const name = String(student.displayName || "").toLowerCase();
    const className = String(student.className || "").toLowerCase();
    const admission = String(student.admissionNumber || "").toLowerCase();

    return (
      name.includes(search) ||
      className.includes(search) ||
      admission.includes(search)
    );
  });

  studentList.replaceChildren();

  if (!filtered.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");

    cell.colSpan = 6;
    cell.textContent = "No students found.";

    row.appendChild(cell);
    studentList.appendChild(row);

    return;
  }

  filtered.forEach(student => {
    const row = document.createElement("tr");

    addCell(row, student.admissionNumber || "Not assigned");
    addCell(row, student.displayName || "Unnamed");
    addCell(row, student.className || "Not assigned");
    addCell(row, student.feeStatus || "unpaid");
    addCell(row, student.active === true ? "Active" : "Inactive");

    const actions = document.createElement("td");

    const editButton = document.createElement("button");

    editButton.type = "button";
    editButton.className = "secondary small-button action-btn";
    editButton.textContent = "Edit";

    editButton.addEventListener("click", () => {
      editStudent(student);
    });

    const feeButton = document.createElement("button");

    feeButton.type = "button";
    feeButton.className = "secondary small-button action-btn";
    feeButton.textContent =
      student.feeStatus === "paid"
        ? "Mark Unpaid"
        : "Mark Paid";

    feeButton.addEventListener("click", () => {
      changeFeeStatus(student);
    });

    const pinButton = document.createElement("button");

    pinButton.type = "button";
    pinButton.className = "secondary small-button action-btn";
    pinButton.textContent = "Reset PIN";

    pinButton.addEventListener("click", () => {
      resetStudentPin(student);
    });

    const deleteButton = document.createElement("button");

    deleteButton.type = "button";
    deleteButton.className = "secondary small-button action-btn";
    deleteButton.textContent = "Delete";
    deleteButton.style.background = "#fde8e7";
    deleteButton.style.color = "#b42318";

    deleteButton.addEventListener("click", () => {
      deleteStudent(student);
    });

    actions.append(
      editButton,
      feeButton,
      pinButton,
      deleteButton
    );

    row.appendChild(actions);
    studentList.appendChild(row);
  });
}

// ======================================================
// REGISTER STUDENT
// ======================================================

if (form) {
  form.addEventListener("submit", async event => {
    event.preventDefault();

    if (busy) return;

    if (!currentUser) {
      showMessage(
        formMessage,
        "Admin session not detected. Sign in again.",
        true
      );

      return;
    }

    const admissionNumber =
      String(admissionInput?.value || "").trim();

    const studentName =
      String(nameInput?.value || "").trim();

    const className =
      canonicalClass(classInput?.value);

    const feeStatus =
      String(feeInput?.value || "").trim().toLowerCase();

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

    if (
      admissionNumber.length > 30 ||
      studentName.length > 100
    ) {
      showMessage(
        formMessage,
        "Check the admission number and student name lengths.",
        true
      );

      return;
    }

    if (!["paid", "unpaid"].includes(feeStatus)) {
      showMessage(
        formMessage,
        "Choose a valid fee status.",
        true
      );

      return;
    }

    setBusy(true);

    try {
      // Registration is handled by the secure backend.
      // The backend saves the student and generates the PIN.

      const response = await registerStudentCall({
        admissionNumber,
        studentName,
        className,
        feeStatus
      });

      const result = response.data || {};

      if (
        !result.success ||
        !result.studentId ||
        !result.pin
      ) {
        throw new Error(
          "The server did not return the expected registration details."
        );
      }

      form.reset();

      showMessage(
        formMessage,
        `Student registered. Admission number: ${result.admissionNumber}. Generated PIN: ${result.pin}. Record this PIN securely and give it to the student.`
      );

      alert(
        "STUDENT REGISTERED SUCCESSFULLY\n\n" +
        `Name: ${result.displayName}\n` +
        `Admission Number: ${result.admissionNumber}\n` +
        `Class: ${result.className}\n` +
        `Fee Status: ${result.feeStatus}\n` +
        `Student PIN: ${result.pin}\n\n` +
        "Save this PIN before closing this message. It will not be shown again."
      );

      await loadStudents();

    } catch (error) {
      console.error("STUDENT REGISTRATION ERROR:", error);

      showMessage(
        formMessage,
        getCallableError(error),
        true
      );

    } finally {
      setBusy(false);
    }
  });
}

// ======================================================
// EDIT STUDENT
// ======================================================

async function editStudent(student) {
  if (!currentUser || busy) return;

  const newName = prompt(
    "Enter the student's full name:",
    student.displayName || ""
  );

  if (newName === null) return;

  const cleanName = newName.trim().replace(/\s+/g, " ");

  if (!cleanName || cleanName.length > 100) {
    alert("Enter a valid student name (maximum 100 characters).");
    return;
  }

  const classOptions = [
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

  const enteredClass = prompt(
    "Enter the student's class exactly as shown:\n" +
    classOptions.join(", "),
    student.className || ""
  );

  if (enteredClass === null) return;

  const newClass = canonicalClass(enteredClass);

  if (!classOptions.includes(newClass)) {
    alert("Invalid class. Use one of the listed class names.");
    return;
  }

  const newFeeStatus = prompt(
    "Enter fee status: paid or unpaid",
    student.feeStatus || "unpaid"
  );

  if (newFeeStatus === null) return;

  const feeStatus = newFeeStatus.trim().toLowerCase();

  if (!["paid", "unpaid"].includes(feeStatus)) {
    alert("Fee status must be paid or unpaid.");
    return;
  }

  try {
    const response = await updateStudentCall({
      studentId: student.id,
      studentName: cleanName,
      className: newClass,
      feeStatus
    });

    if (!response.data?.success) {
      throw new Error("The server did not confirm the update.");
    }

    showMessage(listMessage, "Student details updated successfully.");

    await loadStudents();

  } catch (error) {
    console.error("EDIT STUDENT ERROR:", error);

    showMessage(
      listMessage,
      getCallableError(error),
      true
    );
  }
}

// ======================================================
// CHANGE FEE STATUS
// ======================================================

async function changeFeeStatus(student) {
  if (!currentUser || busy) return;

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
    const response = await updateStudentCall({
      studentId: student.id,
      studentName: student.displayName || "Unnamed",
      className: canonicalClass(student.className),
      feeStatus: newStatus
    });

    if (!response.data?.success) {
      throw new Error(
        "The server did not confirm the fee-status update."
      );
    }

    showMessage(listMessage, "Fee status updated.");

    await loadStudents();

  } catch (error) {
    console.error("FEE STATUS ERROR:", error);

    showMessage(
      listMessage,
      getCallableError(error),
      true
    );
  }
}

// ======================================================
// RESET STUDENT PIN
// ======================================================

async function resetStudentPin(student) {
  if (!currentUser || busy) return;

  if (!confirm(
    `Generate a new login PIN for ${student.displayName}?`
  )) {
    return;
  }

  try {
    const response = await resetStudentPinCall({
      studentId: student.id
    });

    const result = response.data || {};

    if (!result.success || !result.pin) {
      throw new Error("The server did not return the new PIN.");
    }

    alert(
      "STUDENT PIN RESET SUCCESSFULLY\n\n" +
      `Student: ${student.displayName}\n` +
      `Admission Number: ${result.admissionNumber || student.admissionNumber}\n` +
      `New PIN: ${result.pin}\n\n` +
      "Save this PIN. The previous PIN will no longer work."
    );

    showMessage(
      listMessage,
      "Student PIN reset successfully."
    );

  } catch (error) {
    console.error("RESET PIN ERROR:", error);

    showMessage(
      listMessage,
      getCallableError(error),
      true
    );
  }
}

// ======================================================
// DELETE STUDENT
// ======================================================

async function deleteStudent(student) {
  if (!currentUser || busy) return;

  const confirmed = confirm(
    `Permanently delete ${student.displayName} (${student.admissionNumber})?\n\n` +
    "This also deletes the student's login credential. This action cannot be undone."
  );

  if (!confirmed) return;

  try {
    const response = await deleteStudentCall({
      studentId: student.id
    });

    if (!response.data?.success) {
      throw new Error("The server did not confirm deletion.");
    }

    showMessage(
      listMessage,
      "Student and login credential deleted."
    );

    await loadStudents();

  } catch (error) {
    console.error("DELETE STUDENT ERROR:", error);

    showMessage(
      listMessage,
      getCallableError(error),
      true
    );
  }
}

// ======================================================
// SEARCH
// ======================================================

if (searchInput) {
  searchInput.addEventListener("input", renderStudents);
}

// ======================================================
// ADMIN AUTHENTICATION
// ======================================================

async function verifyAdmin(user) {
  currentUser = user;

  try {
    const adminSnapshot = await getDoc(
      doc(db, "admins", user.uid)
    );

    console.log(
      "STUDENT MANAGEMENT ADMIN UID:",
      user.uid
    );

    console.log(
      "ADMIN DOCUMENT EXISTS:",
      adminSnapshot.exists()
    );

    if (!adminSnapshot.exists()) {
      currentUser = null;

      setPageBusy("Admin account is not authorised.");

      showMessage(
        listMessage,
        `Admin record not found for this account (${user.uid}). Check admins/{uid} in Firestore.`,
        true
      );

      return;
    }

    const adminData = adminSnapshot.data();

    if (adminData.active !== true) {
      currentUser = null;

      setPageBusy("Admin account is inactive.");

      showMessage(
        listMessage,
        "This admin account is inactive.",
        true
      );

      return;
    }

    showMessage(
      listMessage,
      "Admin verified. Loading students..."
    );

    await loadStudents();

  } catch (error) {
    currentUser = null;

    console.error("ADMIN VERIFICATION ERROR:", error);

    setPageBusy("Could not verify admin access.");

    showMessage(
      listMessage,
      getCallableError(error),
      true
    );
  }
}

// ======================================================
// CHECK REQUIRED HTML ELEMENTS
// ======================================================

if (
  !form ||
  !studentList ||
  !formMessage ||
  !listMessage ||
  !searchInput ||
  !saveButton ||
  !admissionInput ||
  !nameInput ||
  !classInput ||
  !feeInput
) {
  console.error(
    "STUDENT MANAGEMENT: Required HTML element(s) are missing."
  );

  showMessage(
    listMessage,
    "Student Management page is missing one or more required HTML elements. Check the HTML element IDs.",
    true
  );

} else {

  setPageBusy("Checking admin session...");

  setPersistence(auth, browserLocalPersistence)

    .then(() => {

      onAuthStateChanged(auth, user => {

        if (!user) {
          currentUser = null;

          setPageBusy(
            "Please sign in through the admin page."
          );

          showMessage(
            listMessage,
            "No admin session found. Sign in on the admin page, then open Student Management again.",
            true
          );

          // No automatic redirect.
          return;
        }

        verifyAdmin(user);
      });

    })

    .catch(error => {
      currentUser = null;

      console.error(
        "AUTH INITIALISATION ERROR:",
        error
      );

      setPageBusy(
        "Could not initialise admin authentication."
      );

      showMessage(
        listMessage,
        getCallableError(error),
        true
      );
    });
}