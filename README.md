# TOPIS Render API backend

This is a separate Express API for the TOPIS examination portal. It connects to the existing Firebase project using Firebase Admin SDK and keeps the existing Firestore collections:

- `admins`
- `students`
- `studentCredentials`
- `examinations`
- `examAttempts`

## Important

- Do not put a Firebase service-account JSON file in GitHub.
- Do not delete the existing Firebase Functions source while migrating.
- Do not point the live website at this API until the Render service is deployed, its `/health` endpoint works, and the frontend scripts have been updated.
- Existing direct Firestore reads/updates in the admin pages still use the Firebase browser SDK. They are not automatically routed through this API.
- The Google Drive manual/daily backup operations from the old Functions source are not included in this first API build. They need a separate secure migration and Render Cron Job configuration.

## Render Web Service settings

Create a **new Web Service** from the same GitHub repository. Do not change or delete the existing Static Site.

- Root Directory: `backend`
- Runtime: `Node`
- Build Command: `npm install`
- Start Command: `npm start`
- Health Check Path: `/health`

## Render environment variables

Add these in the Web Service's Environment settings:

- `FIREBASE_PROJECT_ID` = `topis-exam-portal-2026`
- `FIREBASE_SERVICE_ACCOUNT_JSON` = the complete JSON contents of a Firebase service-account key for this project. Keep it in Render only; never commit it or paste it into chat.
- `ALLOWED_ORIGINS` = `https://topis-exam-portal.onrender.com,https://topis-exam-portal-2026.web.app`

The service account needs access to Firebase Authentication (to verify ID tokens and create student custom tokens) and Firestore (read/write the portal collections). Use a dedicated service account with only the roles required by the portal.

## API routes

- `GET /health`
- `POST /api/admin/save-examination`
- `POST /api/admin/register-student`
- `POST /api/admin/reset-student-pin`
- `POST /api/admin/update-student`
- `POST /api/admin/delete-student`
- `POST /api/student/login`
- `POST /api/student/submit-exam`

Admin routes require `Authorization: Bearer <Firebase ID token>` and verify `admins/{uid}.active === true` on the server. Student login returns a Firebase custom token; the browser must sign in with `signInWithCustomToken`, then send the resulting Firebase ID token to `/api/student/submit-exam`.

## Local syntax check

Run `npm install` and `npm run check` inside this folder.

## Prepared frontend replacements

The `frontend/` folder contains prepared replacement copies of:

- `student-management.js`
- `exam-management.js`
- `app.js`

They call this Render API instead of Firebase Callable Functions. They are deliberately separate copies; do not overwrite your live files yet. In all three files, replace `https://YOUR-RENDER-BACKEND.onrender.com` with the actual Render Web Service URL after the service has been created and its `/health` check succeeds. Then copy each prepared file over the matching root website file in GitHub.

The student portal replacement also fixes the login field mapping to send `admissionNumber` from the existing login form, rather than the non-existent `studentName` element.

The frontend replacements keep the existing direct Firestore reads and updates in the admin pages. Those still depend on your Firestore security rules; only the operations listed in the API routes are moved to Render in this first migration stage.
