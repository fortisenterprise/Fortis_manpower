import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { google } from 'googleapis';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import stream from 'stream';
import fs from 'fs';
import { Firestore } from '@google-cloud/firestore';
import { Storage } from '@google-cloud/storage';
import nodemailer from 'nodemailer';

// Setup paths for ESM
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables
dotenv.config();

// Initialize Local Database Path
const CANDIDATES_FILE = path.join(__dirname, 'candidates.json');

// Read candidates from local JSON file
function readLocalCandidates() {
    try {
        if (fs.existsSync(CANDIDATES_FILE)) {
            const raw = fs.readFileSync(CANDIDATES_FILE, 'utf8');
            return JSON.parse(raw);
        }
    } catch (e) {
        console.error('Failed to read candidates.json, returning empty list:', e.message);
    }
    return [];
}

// Write candidates to local JSON file
function writeLocalCandidates(data) {
    try {
        fs.writeFileSync(CANDIDATES_FILE, JSON.stringify(data, null, 2), 'utf8');
    } catch (e) {
        console.error('Failed to write candidates.json:', e.message);
    }
}

// Safe Firestore & GCS Storage Initialization
let firestore = null;
let storage = null;
let bucket = null;
const bucketName = 'hack2skill-election-project-resumes';

try {
    firestore = new Firestore();
    storage = new Storage();
    bucket = storage.bucket(bucketName);
    console.log('GCP Clients initialized successfully (Firestore/Storage).');
} catch (error) {
    console.warn('GCP Clients failed to initialize. Falling back entirely to candidates.json database. Error:', error.message);
}

// Email Transporter Configuration
const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
    }
});

const app = express();
const PORT = process.env.PORT || 3000;

// Configure Multer for Memory Storage with File Type Validation
const upload = multer({ 
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
    fileFilter: (req, file, cb) => {
        const allowedExtensions = ['.pdf', '.doc', '.docx'];
        const ext = path.extname(file.originalname).toLowerCase();
        if (allowedExtensions.includes(ext)) {
            cb(null, true);
        } else {
            cb(new Error('Invalid file type. Only .pdf, .doc, and .docx resumes are allowed.'));
        }
    }
});

// Middleware
app.use(cors()); 
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static frontend files
app.use(express.static(__dirname)); 
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Google APIs Setup
const SCOPES = [
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/drive.file'
];

let sheets = null;
let drive = null;
let googleAuthInitialized = false;

try {
    if (fs.existsSync('credentials.json')) {
        const auth = new google.auth.GoogleAuth({
            keyFile: 'credentials.json',
            scopes: SCOPES,
        });
        sheets = google.sheets({ version: 'v4', auth });
        drive = google.drive({ version: 'v3', auth });
        googleAuthInitialized = true;
        console.log('Google Sheets & Google Drive APIs initialized successfully.');
    } else {
        console.warn('WARNING: credentials.json is missing. Google Sheets and Google Drive integration will be bypassed.');
    }
} catch (error) {
    console.error('Failed to initialize Google Auth:', error.message);
}

/**
 * Helper to upload resume to local file system instantly,
 * then upload to GCS and Google Drive asynchronously in the background.
 */
async function uploadCV(resumeFile) {
    if (!resumeFile) return '';
    const filename = `${Date.now()}-${resumeFile.originalname.replace(/[^a-zA-Z0-9.]/g, '_')}`;
    
    // 1. Always save file locally (Instant)
    const resumesDir = path.join(__dirname, 'uploads', 'resumes');
    if (!fs.existsSync(resumesDir)) {
        fs.mkdirSync(resumesDir, { recursive: true });
    }
    const localFilePath = path.join(resumesDir, filename);
    fs.writeFileSync(localFilePath, resumeFile.buffer);
    const cvLink = `/uploads/resumes/${filename}`;
    console.log(`Saved CV locally: ${cvLink}`);

    // 2. Perform GCS and Google Drive uploads in the background (Non-blocking)
    Promise.resolve().then(async () => {
        // Try GCS Upload
        if (bucket) {
            try {
                console.log(`[Background] Uploading ${resumeFile.originalname} to GCS...`);
                const file = bucket.file(filename);
                await file.save(resumeFile.buffer, {
                    metadata: { contentType: resumeFile.mimetype },
                    resumable: false
                });
                console.log(`[Background] GCS Upload Success: https://storage.googleapis.com/${bucketName}/${filename}`);
            } catch (error) {
                console.warn('[Background] GCS Upload failed/bypassed:', error.message);
            }
        }

        // Try Google Drive Upload
        if (googleAuthInitialized && drive) {
            try {
                console.log(`[Background] Uploading ${resumeFile.originalname} to Google Drive...`);
                const fileMetadata = { name: filename };
                const media = {
                    mimeType: resumeFile.mimetype,
                    body: stream.Readable.from(resumeFile.buffer)
                };
                const driveFile = await drive.files.create({
                    resource: fileMetadata,
                    media: media,
                    fields: 'id, webViewLink'
                });
                
                try {
                    await drive.permissions.create({
                        fileId: driveFile.data.id,
                        requestBody: { role: 'reader', type: 'anyone' }
                    });
                } catch (permErr) {
                    console.warn('[Background] Failed to set public permissions on Drive file:', permErr.message);
                }
                
                console.log('[Background] Google Drive Upload Success:', driveFile.data.webViewLink);
            } catch (error) {
                console.error('[Background] Google Drive Upload failed/bypassed:', error.message);
            }
        }
    });

    return cvLink;
}

/**
 * Helper to save candidate to Local DB instantly,
 * then sync to Firestore and Sheets asynchronously in the background.
 */
async function saveCandidateData(candidateData) {
    // 1. Local Database Write (Instant)
    const local = readLocalCandidates();
    local.push(candidateData);
    writeLocalCandidates(local);
    console.log(`Candidate ${candidateData.applicationNumber} saved to local candidates.json.`);

    // 2. Perform external database syncs in the background
    Promise.resolve().then(async () => {
        // Try Firestore Write
        if (firestore) {
            try {
                console.log(`[Background] Saving candidate ${candidateData.applicationNumber} to Firestore...`);
                const docRef = await firestore.collection('candidates').add(candidateData);
                console.log('[Background] Saved to Firestore with Doc ID:', docRef.id);
                // Update local ID to match Firestore ID
                const updatedLocal = readLocalCandidates();
                const idx = updatedLocal.findIndex(c => c.applicationNumber === candidateData.applicationNumber);
                if (idx !== -1) {
                    updatedLocal[idx].id = docRef.id;
                    writeLocalCandidates(updatedLocal);
                }
            } catch (error) {
                console.warn('[Background] Firestore write failed/bypassed:', error.message);
            }
        }

        // Try Google Sheets Logging
        if (googleAuthInitialized && sheets && process.env.SPREADSHEET_ID) {
            try {
                console.log(`[Background] Logging candidate ${candidateData.applicationNumber} to Google Sheet...`);
                const values = [[
                    candidateData.applicationNumber || '',
                    candidateData.timestamp || '',
                    candidateData.name || '',
                    candidateData.email || '',
                    candidateData.phone || '',
                    candidateData.dob || '',
                    candidateData.category || '',
                    candidateData.location || '',
                    candidateData.edu || '',
                    candidateData.spec || '',
                    candidateData.prev || '',
                    candidateData.status || '',
                    candidateData.cv || '',
                    candidateData.utrNumber || '',
                    candidateData.feeAmount || ''
                ]];
                await sheets.spreadsheets.values.append({
                    spreadsheetId: process.env.SPREADSHEET_ID,
                    range: 'Sheet1!A:O',
                    valueInputOption: 'USER_ENTERED',
                    resource: { values }
                });
                console.log('[Background] Logged successfully to Google Sheet.');
            } catch (error) {
                console.error('[Background] Google Sheets logging failed/bypassed:', error.message);
            }
        }
    });
}

/**
 * Helper to update a row in Google Sheets when status or payment edits occur on the website
 */
async function updateGoogleSheetRow(applicationNumber, updatedFields) {
    if (!googleAuthInitialized || !sheets || !process.env.SPREADSHEET_ID) return;
    try {
        const response = await sheets.spreadsheets.values.get({
            spreadsheetId: process.env.SPREADSHEET_ID,
            range: 'Sheet1!A:A',
        });
        const rows = response.data.values || [];
        const rowIndex = rows.findIndex(row => row[0] === applicationNumber) + 1; // 1-indexed for sheets
        if (rowIndex > 0) {
            if ('status' in updatedFields) {
                await sheets.spreadsheets.values.update({
                    spreadsheetId: process.env.SPREADSHEET_ID,
                    range: `Sheet1!L${rowIndex}`,
                    valueInputOption: 'USER_ENTERED',
                    resource: { values: [[updatedFields.status]] }
                });
            }
            if ('utrNumber' in updatedFields) {
                await sheets.spreadsheets.values.update({
                    spreadsheetId: process.env.SPREADSHEET_ID,
                    range: `Sheet1!N${rowIndex}`,
                    valueInputOption: 'USER_ENTERED',
                    resource: { values: [[updatedFields.utrNumber]] }
                });
            }
            if ('feeAmount' in updatedFields) {
                await sheets.spreadsheets.values.update({
                    spreadsheetId: process.env.SPREADSHEET_ID,
                    range: `Sheet1!O${rowIndex}`,
                    valueInputOption: 'USER_ENTERED',
                    resource: { values: [[updatedFields.feeAmount]] }
                });
            }
            console.log(`[Google Sheets] Updated row ${rowIndex} for candidate ${applicationNumber}`);
        } else {
            console.warn(`[Google Sheets] Candidate ${applicationNumber} row not found to update.`);
        }
    } catch (error) {
        console.error('[Google Sheets] Row update failed:', error.message);
    }
}

/**
 * Helper to sync statuses and payment details from Google Sheets back into Firestore and candidates.json
 */
async function syncFromGoogleSheets() {
    if (!googleAuthInitialized || !sheets || !process.env.SPREADSHEET_ID) {
        console.warn('Google Sheets sync bypassed: Google auth or SPREADSHEET_ID not configured.');
        return;
    }
    try {
        console.log('Fetching rows from Google Sheets for synchronization...');
        const response = await sheets.spreadsheets.values.get({
            spreadsheetId: process.env.SPREADSHEET_ID,
            range: 'Sheet1!A2:O',
        });
        const rows = response.data.values || [];
        if (rows.length === 0) return;

        const local = readLocalCandidates();
        let changed = false;

        for (const row of rows) {
            const appNum = row[0];
            if (!appNum) continue;

            const sheetStatus = row[11] || 'Processing';
            const sheetUtr = row[13] || '';
            const sheetFee = row[14] && row[14].trim() !== '' ? Number(row[14]) : null;

            // Find matching candidate locally
            const candidateIdx = local.findIndex(c => c.applicationNumber === appNum);
            if (candidateIdx !== -1) {
                const c = local[candidateIdx];
                let itemChanged = false;

                if (c.status !== sheetStatus) {
                    c.status = sheetStatus;
                    itemChanged = true;
                }
                if (c.utrNumber !== sheetUtr) {
                    c.utrNumber = sheetUtr;
                    itemChanged = true;
                }
                if (c.feeAmount !== sheetFee) {
                    c.feeAmount = sheetFee;
                    itemChanged = true;
                }

                if (itemChanged) {
                    changed = true;
                    console.log(`Syncing changes for ${appNum} from Google Sheet (Status: ${sheetStatus}, UTR: ${sheetUtr}, Fee: ${sheetFee})`);
                    
                    // Sync to Firestore in the background
                    if (firestore) {
                        try {
                            const querySnap = await firestore.collection('candidates').where('applicationNumber', '==', appNum).get();
                            if (!querySnap.empty) {
                                await firestore.collection('candidates').doc(querySnap.docs[0].id).update({
                                    status: sheetStatus,
                                    utrNumber: sheetUtr,
                                    feeAmount: sheetFee
                                });
                            }
                        } catch (fsErr) {
                            console.error(`Failed to sync ${appNum} to Firestore:`, fsErr.message);
                        }
                    }
                }
            }
        }

        if (changed) {
            writeLocalCandidates(local);
            console.log('Local candidates database updated successfully after Google Sheets sync.');
        } else {
            console.log('Google Sheets sync complete: No changes found.');
        }
    } catch (error) {
        console.error('Failed to sync from Google Sheets:', error.message);
    }
}

/**
 * GET /
 * Health check endpoint
 */
app.get('/', (req, res) => {
    res.send('Fortis HR India API is operational.');
});

/**
 * GET /dashboard
 * Serve the admin dashboard
 */
app.get('/dashboard', (req, res) => {
    res.sendFile(path.join(__dirname, 'dashboard.html'));
});

/**
 * GET /payment
 * Serve the applicant payment portal
 */
app.get('/payment', (req, res) => {
    res.sendFile(path.join(__dirname, 'payment.html'));
});

/**
 * GET /portal
 * Serve the applicant login/dashboard portal
 */
app.get('/portal', (req, res) => {
    res.sendFile(path.join(__dirname, 'portal.html'));
});

/**
 * POST /api/candidates/apply
 */
app.post('/api/candidates/apply', upload.single('resume'), async (req, res) => {
    try {
        const {
            fullName,
            email,
            phone,
            dob,
            linkedInProfile,
            jobCategory,
            experienceYears,
            preferredLocation,
            educationalQualifications,
            specialization,
            previousWorkplace
        } = req.body;

        const resumeFile = req.file;
        const permanentCvLink = await uploadCV(resumeFile);
        const applicationNumber = `FRT-${Math.floor(100000 + Math.random() * 900000)}`;

        const candidateData = {
            id: applicationNumber, 
            applicationNumber,
            timestamp: new Date().toISOString(),
            name: fullName || '',
            email: email || '',
            phone: phone || '',
            dob: dob || '',
            category: jobCategory || '',
            location: preferredLocation || '',
            edu: educationalQualifications || '',
            spec: specialization || '',
            prev: previousWorkplace || '',
            status: 'Processing',
            cv: permanentCvLink,
            utrNumber: '',
            feeAmount: null
        };

        // Save through unified database layers
        await saveCandidateData(candidateData);
        
        // Send Email Notification to Admin
        try {
            const mailOptions = {
                from: process.env.EMAIL_USER,
                to: process.env.ADMIN_EMAIL || process.env.EMAIL_USER,
                subject: `New Application Received: ${candidateData.name} - ${candidateData.category}`,
                html: `
                    <h2>New Candidate Application</h2>
                    <p><strong>Application Number:</strong> ${candidateData.applicationNumber}</p>
                    <p><strong>Name:</strong> ${candidateData.name}</p>
                    <p><strong>Email:</strong> ${candidateData.email}</p>
                    <p><strong>Phone:</strong> ${candidateData.phone}</p>
                    <p><strong>DOB:</strong> ${candidateData.dob}</p>
                    <p><strong>Job Category:</strong> ${candidateData.category}</p>
                    <p><strong>Preferred Location:</strong> ${candidateData.location}</p>
                    <p><strong>Educational Qualifications:</strong> ${candidateData.edu}</p>
                    <p><strong>Specialization:</strong> ${candidateData.spec}</p>
                    <p><strong>Previous Workplace:</strong> ${candidateData.prev}</p>
                    <p><strong>Resume Link:</strong> <a href="${candidateData.cv}">View Resume</a></p>
                `,
                attachments: resumeFile ? [
                    {
                        filename: resumeFile.originalname,
                        content: resumeFile.buffer
                    }
                ] : []
            };

            // Send email asynchronously
            transporter.sendMail(mailOptions).then(() => {
                console.log(`Notification email sent for application ${candidateData.applicationNumber}`);
            }).catch((emailError) => {
                console.error('Failed to send notification email:', emailError);
            });
        } catch (emailError) {
            console.error('Failed to send notification email:', emailError);
        }
        
        return res.status(200).json({ 
            success: true, 
            message: `Application Received. Your unique Application ID is ${applicationNumber}.` 
        });

    } catch (error) {
        console.error('Error processing application:', error);
        return res.status(500).json({ 
            error: 'Failed to process application. Please check server logs.' 
        });
    }
});

/**
 * POST /api/auth/login
 */
app.post('/api/auth/login', async (req, res) => {
    try {
        // Sync the latest status & payments from Google Sheets before logging in
        await syncFromGoogleSheets();

        const { phone, dob } = req.body;
        let applications = [];

        // Try Firestore
        if (firestore) {
            try {
                const snapshot = await firestore.collection('candidates')
                    .where('phone', '==', phone)
                    .where('dob', '==', dob)
                    .get();

                if (!snapshot.empty) {
                    applications = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
                }
            } catch (error) {
                console.warn('Firestore query failed on login (bypassed):', error.message);
            }
        }

        // Fallback to Local DB
        if (applications.length === 0) {
            const local = readLocalCandidates();
            applications = local.filter(c => c.phone === phone && c.dob === dob);
        }

        if (applications.length === 0) {
            return res.status(401).json({ error: 'Invalid User ID (Phone) or Password (DOB)' });
        }

        res.json({ success: true, applications });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Login failed' });
    }
});

/**
 * POST /api/applicant/add-job
 */
app.post('/api/applicant/add-job', upload.single('resume'), async (req, res) => {
    try {
        const { phone, dob, jobCategory, preferredLocation } = req.body;
        const resumeFile = req.file;
        
        let baseProfile = null;

        // Try Local DB
        const local = readLocalCandidates();
        baseProfile = local.find(c => c.phone === phone && c.dob === dob);

        // Try Firestore
        if (!baseProfile && firestore) {
            try {
                const snapshot = await firestore.collection('candidates')
                    .where('phone', '==', phone)
                    .where('dob', '==', dob)
                    .limit(1)
                    .get();

                if (!snapshot.empty) {
                    baseProfile = snapshot.docs[0].data();
                }
            } catch (error) {
                console.warn('Firestore read failed in add-job:', error.message);
            }
        }

        if (!baseProfile) {
            return res.status(401).json({ error: 'Unauthorized profile access.' });
        }

        let cvLink = baseProfile.cv || '';
        if (resumeFile) {
            cvLink = await uploadCV(resumeFile);
        }

        const applicationNumber = `FRT-${Math.floor(100000 + Math.random() * 900000)}`;

        const newApp = {
            id: applicationNumber,
            applicationNumber,
            timestamp: new Date().toISOString(),
            name: baseProfile.name || '',
            email: baseProfile.email || '',
            phone: phone || '',
            dob: dob || '',
            category: jobCategory,
            location: preferredLocation,
            edu: baseProfile.edu || '',
            spec: baseProfile.spec || '',
            prev: baseProfile.prev || '',
            status: 'Processing',
            cv: cvLink,
            utrNumber: '',
            feeAmount: null
        };

        await saveCandidateData(newApp);
        res.json({ success: true, applicationNumber });

    } catch (error) {
        console.error('Add job error:', error);
        res.status(500).json({ error: 'Failed to add job' });
    }
});

/**
 * POST /api/applicant/upload-cv
 */
app.post('/api/applicant/upload-cv', upload.single('resume'), async (req, res) => {
    try {
        const { applicationId, phone, dob } = req.body;
        const resumeFile = req.file;

        if (!resumeFile) return res.status(400).json({ error: 'No file provided' });

        // Verify ownership locally
        const local = readLocalCandidates();
        const candidateIdx = local.findIndex(c => c.id === applicationId || c.applicationNumber === applicationId);

        if (candidateIdx === -1) {
            return res.status(404).json({ error: 'Application not found.' });
        }

        if (local[candidateIdx].phone !== phone || local[candidateIdx].dob !== dob) {
            return res.status(401).json({ error: 'Unauthorized' });
        }

        const cvLink = await uploadCV(resumeFile);
        
        // Update Local DB
        local[candidateIdx].cv = cvLink;
        writeLocalCandidates(local);

        // Update Firestore in background
        if (firestore) {
            Promise.resolve().then(async () => {
                try {
                    const docRef = firestore.collection('candidates').doc(applicationId);
                    const docSnap = await docRef.get();
                    if (docSnap.exists) {
                        await docRef.update({ cv: cvLink });
                    } else {
                        const querySnap = await firestore.collection('candidates').where('applicationNumber', '==', applicationId).get();
                        if (!querySnap.empty) {
                            await firestore.collection('candidates').doc(querySnap.docs[0].id).update({ cv: cvLink });
                        }
                    }
                } catch (error) {
                    console.warn('[Background] Firestore update-cv failed:', error.message);
                }
            });
        }

        res.json({ success: true, cv: cvLink });

    } catch (error) {
        console.error('Upload CV error:', error);
        res.status(500).json({ error: 'Failed to upload CV' });
    }
});

/**
 * GET /api/admin/candidates
 */
app.get('/api/admin/candidates', async (req, res) => {
    try {
        // Sync the latest status & payments from Google Sheets before loading candidates
        await syncFromGoogleSheets();

        const limit = parseInt(req.query.limit) || 20;
        let candidates = [];

        // Try Firestore
        if (firestore) {
            try {
                const snapshot = await firestore.collection('candidates').orderBy('timestamp', 'desc').limit(limit).get();
                snapshot.forEach(doc => {
                    candidates.push({ id: doc.id, ...doc.data() });
                });
                
                if (candidates.length > 0) {
                    writeLocalCandidates(candidates);
                }
            } catch (error) {
                console.warn('Firestore read candidates failed, using local database. Error:', error.message);
            }
        }

        // Fallback to local candidates file
        if (candidates.length === 0) {
            const local = readLocalCandidates();
            candidates = local.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, limit);
        }

        res.json(candidates);
    } catch (error) {
        console.error('Error reading candidates:', error);
        res.status(500).json({ error: 'Failed to load candidates' });
    }
});

/**
 * PATCH /api/admin/candidates/:id
 */
app.patch('/api/admin/candidates/:id', async (req, res) => {
    try {
        const { status } = req.body;
        const id = req.params.id;

        // Update Local DB
        const local = readLocalCandidates();
        const idx = local.findIndex(c => c.id === id || c.applicationNumber === id);
        let appNum = id;
        if (idx !== -1) {
            local[idx].status = status;
            appNum = local[idx].applicationNumber || id;
            writeLocalCandidates(local);
        }

        // Update Google Sheet row in background
        Promise.resolve().then(async () => {
            await updateGoogleSheetRow(appNum, { status });
        });

        // Update Firestore in background
        if (firestore) {
            Promise.resolve().then(async () => {
                try {
                    const docRef = firestore.collection('candidates').doc(id);
                    const docSnap = await docRef.get();
                    if (docSnap.exists) {
                        await docRef.update({ status });
                    } else {
                        const querySnap = await firestore.collection('candidates').where('applicationNumber', '==', id).get();
                        if (!querySnap.empty) {
                            await firestore.collection('candidates').doc(querySnap.docs[0].id).update({ status });
                        }
                    }
                } catch (error) {
                    console.warn('[Background] Firestore status update failed:', error.message);
                }
            });
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Error updating candidate:', error);
        res.status(500).json({ error: 'Failed to update candidate' });
    }
});

/**
 * PATCH /api/admin/candidates/:id/fee
 */
app.patch('/api/admin/candidates/:id/fee', async (req, res) => {
    try {
        const { feeAmount } = req.body;
        const id = req.params.id;

        // Update Local DB
        const local = readLocalCandidates();
        const idx = local.findIndex(c => c.id === id || c.applicationNumber === id);
        let appNum = id;
        if (idx !== -1) {
            local[idx].feeAmount = Number(feeAmount);
            appNum = local[idx].applicationNumber || id;
            writeLocalCandidates(local);
        }

        // Update Google Sheet row in background
        Promise.resolve().then(async () => {
            await updateGoogleSheetRow(appNum, { feeAmount: Number(feeAmount) });
        });

        // Update Firestore in background
        if (firestore) {
            Promise.resolve().then(async () => {
                try {
                    const docRef = firestore.collection('candidates').doc(id);
                    const docSnap = await docRef.get();
                    if (docSnap.exists) {
                        await docRef.update({ feeAmount: Number(feeAmount) });
                    } else {
                        const querySnap = await firestore.collection('candidates').where('applicationNumber', '==', id).get();
                        if (!querySnap.empty) {
                            await firestore.collection('candidates').doc(querySnap.docs[0].id).update({ feeAmount: Number(feeAmount) });
                        }
                    }
                } catch (error) {
                    console.warn('[Background] Firestore fee update failed:', error.message);
                }
            });
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Error updating candidate fee:', error);
        res.status(500).json({ error: 'Failed to update fee' });
    }
});

/**
 * DELETE /api/admin/candidates/:id
 */
app.delete('/api/admin/candidates/:id', async (req, res) => {
    try {
        const id = req.params.id;

        // Local DB Delete
        const local = readLocalCandidates();
        const filtered = local.filter(c => c.id !== id && c.applicationNumber !== id);
        writeLocalCandidates(filtered);

        // Firestore Delete in background
        if (firestore) {
            Promise.resolve().then(async () => {
                try {
                    const docRef = firestore.collection('candidates').doc(id);
                    const docSnap = await docRef.get();
                    if (docSnap.exists) {
                        await docRef.delete();
                    } else {
                        const querySnap = await firestore.collection('candidates').where('applicationNumber', '==', id).get();
                        if (!querySnap.empty) {
                            await firestore.collection('candidates').doc(querySnap.docs[0].id).delete();
                        }
                    }
                } catch (error) {
                    console.warn('[Background] Firestore delete failed:', error.message);
                }
            });
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Error deleting candidate:', error);
        res.status(500).json({ error: 'Failed to delete candidate' });
    }
});

/**
 * POST /api/payment/submit
 */
app.post('/api/payment/submit', async (req, res) => {
    try {
        const { appId, utr } = req.body;
        
        const local = readLocalCandidates();
        const idx = local.findIndex(c => c.applicationNumber === appId);
        let candidateFound = false;

        if (idx !== -1) {
            local[idx].status = 'Payment Pending Verification';
            local[idx].utrNumber = utr;
            writeLocalCandidates(local);
            candidateFound = true;
        }

        // Update Google Sheet row in background
        Promise.resolve().then(async () => {
            await updateGoogleSheetRow(appId, { status: 'Payment Pending Verification', utrNumber: utr });
        });

        // Try Firestore lookup and background update
        if (firestore) {
            Promise.resolve().then(async () => {
                try {
                    const snapshot = await firestore.collection('candidates').where('applicationNumber', '==', appId).get();
                    if (!snapshot.empty) {
                        const docId = snapshot.docs[0].id;
                        await firestore.collection('candidates').doc(docId).update({
                            status: 'Payment Pending Verification',
                            utrNumber: utr
                        });
                        
                        // If it wasn't saved locally, sync it now
                        if (idx === -1) {
                            const updatedLocal = readLocalCandidates();
                            const exists = updatedLocal.some(c => c.applicationNumber === appId);
                            if (!exists) {
                                updatedLocal.push({
                                    id: docId,
                                    ...snapshot.docs[0].data(),
                                    status: 'Payment Pending Verification',
                                    utrNumber: utr
                                });
                                writeLocalCandidates(updatedLocal);
                            }
                        }
                    }
                } catch (error) {
                    console.warn('[Background] Firestore payment submit update failed:', error.message);
                }
            });
            // Treat as found if firestore is running
            candidateFound = true;
        }

        if (!candidateFound) {
            return res.status(404).json({ error: 'Application ID not found. Please check and try again.' });
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Error submitting payment:', error);
        res.status(500).json({ error: 'Internal server error.' });
    }
});

/**
 * GET /api/payment/lookup/:appId
 */
app.get('/api/payment/lookup/:appId', async (req, res) => {
    try {
        const appId = req.params.appId;
        let candidate = null;

        // Try Local DB
        const local = readLocalCandidates();
        candidate = local.find(c => c.applicationNumber === appId);

        // Try Firestore
        if (!candidate && firestore) {
            try {
                const snapshot = await firestore.collection('candidates').where('applicationNumber', '==', appId).get();
                if (!snapshot.empty) {
                    candidate = snapshot.docs[0].data();
                }
            } catch (error) {
                console.warn('Firestore payment lookup failed:', error.message);
            }
        }

        if (!candidate) {
            return res.status(404).json({ error: 'Application ID not found.' });
        }

        res.json({
            name: candidate.name,
            email: candidate.email,
            phone: candidate.phone,
            feeAmount: candidate.feeAmount || null
        });
    } catch (error) {
        console.error('Error looking up application:', error);
        res.status(500).json({ error: 'Internal server error.' });
    }
});

/**
 * GET /api/contact
 */
app.get('/api/contact', (req, res) => {
    try {
        const contactPath = path.join(__dirname, 'contact_info.json');
        if (!fs.existsSync(contactPath)) {
            return res.json({ 
                email: 'contact@fortisindia.in', 
                phone: '+91 80 4000 1232', 
                address: 'Jigani Industrial Area, Bengaluru, Karnataka / SIPCOT Complex II, Hosur, Tamil Nadu' 
            });
        }
        const data = fs.readFileSync(contactPath, 'utf8');
        res.json(JSON.parse(data));
    } catch (error) {
        console.error('Error reading contact info:', error);
        res.status(500).json({ error: 'Failed to load contact info' });
    }
});

/**
 * POST /api/contact
 */
app.post('/api/contact', (req, res) => {
    try {
        const { email, phone, address } = req.body;
        const contactPath = path.join(__dirname, 'contact_info.json');
        
        const newContact = { email, phone, address };
        fs.writeFileSync(contactPath, JSON.stringify(newContact, null, 2));
        
        res.json({ success: true, message: 'Contact info updated successfully' });
    } catch (error) {
        console.error('Error updating contact info:', error);
        res.status(500).json({ error: 'Failed to update contact info' });
    }
});

// Global Error Handling Middleware (Prevents stack trace exposure)
app.use((err, req, res, next) => {
    console.error('Unhandled Error:', err.message || err);
    if (err instanceof multer.MulterError) {
        return res.status(400).json({ error: `File upload error: ${err.message}` });
    }
    return res.status(400).json({ error: err.message || 'An unexpected error occurred.' });
});

// Start the server
app.listen(PORT, () => {
    console.log(`Fortis India Server running at: http://localhost:${PORT}`);
});
