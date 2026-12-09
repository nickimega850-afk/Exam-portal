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

import {
  getFunctions,
  httpsCallable,
  connectFunctionsEmulator
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";

// FIREBASE CONFIGURATION
const firebaseConfig = {
  apiKey: "AIzaSyC6IAd0GgNjWlgrbiMphWpCzTAGfQExCxk",
  authDomain: "topis-exam-portal-2026.firebaseapp.com",
  projectId: "topis-exam-portal-2026",
  storageBucket: "topis-exam-portal-2026.firebasestorage.app",
  messagingSenderId: "92059949588",
  appId: "1:92059949588:web:cda8691388e0e33f00e501"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app, "europe-west1");

// Use emulators only on your own computer.
const isLocal =
  location.hostname === "localhost" ||
  location.hostname === "127.0.0.1";

if (isLocal) {
  try {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", {
      disableWarnings: true
    });
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
    connectFunctionsEmulator(functions, "127.0.0.1", 5001);
  } catch (error) {
    console.warn("Emulator connection:", error);
  }
}

const registerStudentCall = httpsCallable(functions, "registerStudent");
const resetStudentPinCall = httpsCallable(functions, "resetStudentPin");

// PAGE ELEMENTS
const form = document.getElementById("studentForm");
const studentList = document.getElementById("studentList");
const formMessage = document.getElementById("formMessage");
const listMessage = document.getElementById("listMessage");
const searchInput = document.getElementById("searchStudent");
const saveButton = document.getElementById("saveStudent");

let currentStudents = [];
let currentUser = null;

function showMessage(element, message, isError = false) {
  if (!element) return;
  element.textContent = message;
  element.style.color = isError ? "#b42318" : "#16803c";
}

function errorText(error) {
  const code = error?.code || "unknown";
  const message = error?.message || "No additional error message was provided.";

  const friendly = {
    "functions/not-found": "The registerStudent function is not deployed in Firebase.",
    "functions/unauthenticated": "Your admin session has expired. Sign in again.",
    "functions/permission-denied": "This account is not an active administrator, or access was denied.",
    "functions/already-exists": "This admission number is already registered.",
    "functions/invalid-argument": "Check the admission number, student name, class and fee status.",
    "permission-denied": "Firestore denied this action. Check your Firestore security rules.",
    "unavailable": "Firebase is temporarily unavailable. Check your internet connection."
  };

  return `${friendly[code] || message} [${code}]`;
}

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
  cell.textContent = value == null || value === "" ? "—" : String(value);
  return cell;
}

// LOAD STUDENTS
async function loadStudents() {
  setBusyRow("Loading registered students...");
  showMessage(listMessage, "");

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
    setBusyRow("Students could not be loaded.");
    showMessage(listMessage, errorText(error), true);
  }
}

// DISPLAY STUDENTS
function renderStudents() {
  if (!studentList) return;

  const search = (searchInput?.value || "").trim().toLowerCase();

  const filtered = currentStudents.filter(student => {
    return [
      student.admissionNumber,
      student.displayName,
      student.className,
      student.feeStatus,
      student.active === true ? "active" : "inactive"
    ].some(value =>
      String(value || "").toLowerCase().includes(search)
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

    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.className = "action-btn edit-btn";
    editButton.textContent = "Edit";
    editButton.addEventListener("click", () => editStudent(student));

    const feeButton = document.createElement("button");
    feeButton.type = "button";
    feeButton.className = "action-btn status-btn";
    feeButton.textContent =
      student.feeStatus === "paid" ? "Mark Unpaid" : "Mark Paid";
    feeButton.addEventListener("click", () => changeFeeStatus(student));

    const activeButton = document.createElement("button");
    activeButton.type = "button";
    activeButton.className = "action-btn";
    activeButton.textContent =
      student.active === true ? "Deactivate" : "Activate";
    activeButton.addEventListener("click", () => toggleStudent(student));

    const pinButton = document.createElement("button");
    pinButton.type = "button";
    pinButton.className = "action-btn";
    pinButton.textContent = "Reset PIN";
    pinButton.addEventListener("click", () => resetStudentPin(student));

    actions.append(editButton, feeButton, activeButton, pinButton);
    row.appendChild(actions);
    studentList.appendChild(row);
  }
}

// REGISTER STUDENT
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

    if (!admissionNumber || !studentName || !className || !feeStatus) {
      showMessage(formMessage, "Complete all required fields.", true);
      return;
    }

    saveButton.disabled = true;
    saveButton.textContent = "Registering...";

    showMessage(formMessage, "Registering student securely...");

    try {
      const result = await registerStudentCall({
        admissionNumber,
        studentName,
        className,
        feeStatus
      });

      const data = result.data || {};

      if (!data.success || !data.pin) {
        throw new Error(
          "The server did not return a student PIN. Check the registerStudent function."
        );
      }

      form.reset();
      await loadStudents();

      showMessage(
        formMessage,
        `Student registered. Admission No: ${data.admissionNumber}. TEMPORARY PIN: ${data.pin}. Copy it now.`
      );

      alert(
        `STUDENT REGISTERED\n\n` +
        `Name: ${data.displayName}\n` +
        `Admission Number: ${data.admissionNumber}\n` +
        `Class: ${data.className}\n` +
        `Temporary PIN: ${data.pin}\n\n` +
        `Save this PIN now. It will not be displayed again.`
      );

    } catch (error) {
      console.error("STUDENT REGISTRATION ERROR:", error);
      showMessage(formMessage, errorText(error), true);
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = "Register Student";
    }
  });
}

// EDIT STUDENT
async function editStudent(student) {
  const enteredName = prompt(
    "Enter the student's full name:",
    student.displayName || ""
  );

  if (enteredName === null) return;

  const cleanName = enteredName.trim().replace(/\s+/g, " ");

  if (!cleanName) {
    alert("Student name cannot be empty.");
    return;
  }

  const allowedClasses = [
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
    `Enter the student's class exactly as shown:\n${allowedClasses.join(", ")}`,
    student.className || ""
  );

  if (enteredClass === null) return;

  const cleanClass = enteredClass.trim();

  if (!allowedClasses.includes(cleanClass)) {
    alert("Invalid class. Use one of the listed class values.");
    return;
  }

  try {
    await updateDoc(doc(db, "students", student.id), {
      displayName: cleanName,
      normalizedName: normalizeName(cleanName),
      className: cleanClass,
      updatedAt: serverTimestamp()
    });

    await loadStudents();
    showMessage(listMessage, "Student details updated.");

  } catch (error) {
    console.error("EDIT STUDENT ERROR:", error);
    showMessage(listMessage, errorText(error), true);
  }
}

// CHANGE FEE STATUS
async function changeFeeStatus(student) {
  const newStatus =
    student.feeStatus === "paid" ? "unpaid" : "paid";

  if (!confirm(
    `Change ${student.displayName}'s fee status to ${newStatus}?`
  )) return;

  try {
    await updateDoc(doc(db, "students", student.id), {
      feeStatus: newStatus,
      updatedAt: serverTimestamp()
    });

    await loadStudents();
    showMessage(listMessage, "Fee status updated.");

  } catch (error) {
    console.error("FEE UPDATE ERROR:", error);
    showMessage(listMessage, errorText(error), true);
  }
}

// ACTIVATE OR DEACTIVATE STUDENT
async function toggleStudent(student) {
  const newStatus = student.active !== true;

  if (!confirm(
    `${newStatus ? "Activate" : "Deactivate"} ${student.displayName}?`
  )) return;

  try {
    await updateDoc(doc(db, "students", student.id), {
      active: newStatus,
      updatedAt: serverTimestamp()
    });

    await loadStudents();

    showMessage(
      listMessage,
      `Student ${newStatus ? "activated" : "deactivated"}.`
    );

  } catch (error) {
    console.error("STUDENT STATUS ERROR:", error);
    showMessage(listMessage, errorText(error), true);
  }
}

// RESET STUDENT PIN
async function resetStudentPin(student) {
  if (!confirm(
    `Generate a new PIN for ${student.displayName} (${student.admissionNumber})?`
  )) return;

  try {
    const result = await resetStudentPinCall({
      studentId: student.id
    });

    const data = result.data || {};

    if (!data.success || !data.pin) {
      throw new Error("The server did not return a new PIN.");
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
    console.error("RESET PIN ERROR:", error);
    showMessage(listMessage, errorText(error), true);
  }
}

// SEARCH
searchInput?.addEventListener("input", renderStudents);

// VERIFY ADMIN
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
      "Admin verified. Loading student records..."
    );

    await loadStudents();

  } catch (error) {
    currentUser = null;

    console.error("ADMIN VERIFICATION ERROR:", error);

    setBusyRow("Admin verification failed.");
    showMessage(listMessage, errorText(error), true);
  }
}

// AUTHENTICATION
setBusyRow("Checking administrator session...");

setPersistence(auth, browserLocalPersistence)
  .then(() => {
    onAuthStateChanged(auth, user => {
      if (!user) {
        currentUser = null;

        setBusyRow(
          "Please sign in through the admin page, then return here."
        );

        showMessage(
          listMessage,
          "No signed-in admin session was found.",
          true
        );

        return;
      }

      verifyAdmin(user);
    });
  })
  .catch(error => {
    console.error("AUTH INITIALISATION ERROR:", error);

    showMessage(listMessage, errorText(error), true);
    setBusyRow("Could not initialise authentication.");
  });