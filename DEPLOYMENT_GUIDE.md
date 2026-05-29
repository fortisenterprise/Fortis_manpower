# Deployment Guide: Fortis HR India

This project is now a self-contained Node.js web application. The server (`server.js`) handles both the frontend landing page and the backend API.

## 1. Hosting Options (Recommended)

### A. Render.com (Easiest)
Render is perfect for Node.js apps.
1.  **GitHub**: Push your code to a private GitHub repository. (Exclude `credentials.json` and `.env` using the provided `.gitignore`).
2.  **Create Web Service**: Connect your GitHub repo to Render.
3.  **Environment Variables**: 
    *   In the Render dashboard, go to **Environment** and add:
        *   `SPREADSHEET_ID`: Your Google Sheet ID.
        *   `PORT`: `10000` (Render default) or any.
4.  **Secret Files**:
    *   In Render, you can upload "Secret Files". Upload your `credentials.json` there so the app can authenticate with Google.
5.  **Build & Start Commands**:
    *   Build Command: `npm install`
    *   Start Command: `npm start`

### B. Railway.app
Similar to Render, very fast setup.
1.  Connect your GitHub repo.
2.  Add variables in the "Variables" tab.
3.  Upload `credentials.json` as a secret or paste its content into an environment variable and modify `server.js` to read from it (Advanced).

## 2. Cloud-Native Architecture
The application now uses `multer.memoryStorage()` and uploads resumes directly to **Google Drive** using the `googleapis` library. 
- You no longer need to worry about ephemeral disks on Render or Railway deleting your files.
- Resumes will be uploaded to the Google Drive of the Service Account, made readable to anyone with the link, and the direct `webViewLink` will be inserted into your Google Sheet.

## 3. Local Test Before Deploy
Run `run_fortis.bat` one last time to ensure everything works smoothly as a single unit. Your browser should open, and the form should submit to the same server.
