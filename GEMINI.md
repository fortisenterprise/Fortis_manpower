# Fortis Human Resources India

## Project Overview
Fortis Human Resources India is a premier executive search platform exclusively focused on the Indian talent market. The platform is designed with 2026 web standards, featuring an elite dark-mode aesthetic, zero-JS scroll-driven animations, and interactive cursor objects. 

Key features include:
- **India-Centric Search:** Tailored for hubs like Bengaluru, Mumbai, Delhi NCR, and GIFT City.
- **Elite Application Portal:** Supports CV/Resume uploads and location-specific preferences.
- **Google Sheets Integration:** Automatically logs candidate data and resume references for administrative tracking.

## Architecture & Technologies
- **Frontend:** HTML5, CSS (Scroll-Driven Animations, Glassmorphism 2.0), Vanilla JS.
- **Backend:** Node.js (ESM), Express.js.
- **File Handling:** `multer.memoryStorage()` buffers the file, which is then uploaded directly to **Google Drive**.
- **Integration:** Google Sheets API v4 (logs data) & Google Drive API v3 (stores resumes).

## Directory Overview
- `index.html`: The complete single-file frontend for the landing page (including integrated CSS).
- `server.js`: The Express.js backend server handling the API endpoints and Google Sheets integration.
- `package.json`: Contains project metadata, npm scripts, and dependencies.
- `.env`: (Ignored by source control) Environment variables, including the `PORT` and `SPREADSHEET_ID`.
- `credentials.json`: **(REQUIRED, MUST BE IGNORED IN Git)** The Google Cloud Service Account JSON key required for authentication with the Google Sheets API.
- `GEMINI.md`: Project instructional context for Gemini AI.

## Building and Running

### 1. Frontend
The frontend is a static HTML file. You can simply open `index.html` in any modern web browser to view the UI. For testing API requests (CORS), it's recommended to serve it using a local static file server (e.g., `npx serve .` or Live Server in VS Code).

### 2. Backend Setup
Before running the backend, you must complete the configuration:
1. Run `npm install` to install all required dependencies (express, cors, dotenv, googleapis).
2. Create or configure the `.env` file with your `SPREADSHEET_ID`.
3. Place a valid `credentials.json` (Google Service Account key) in the root directory. Ensure this service account has editor access to your target Google Sheet.

### 3. Starting the Server
- **Development Mode (watch):**
  ```bash
  npm run dev
  ```
- **Production Mode:**
  ```bash
  npm start
  ```

The server will typically start on `http://localhost:3000`.

## Development Conventions
- **Backend Coding Style:** Modern ES Modules syntax (e.g., `import` over `require()`).
- **Error Handling:** Clean, user-friendly 500 errors should be sent to the client while logging the detailed exception server-side.
- **Security:** Do not expose `credentials.json` or `.env` to the public. Handle incoming API requests cautiously, with base-level validation present on inputs.
- **Design Consistency:** Ensure any updates to the frontend strictly adhere to the established high-contrast typography and Glassmorphism 2.0 aesthetics. No JavaScript should be used for core animations like the kinetic ticker.
