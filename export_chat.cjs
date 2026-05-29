const fs = require('fs');
const readline = require('readline');

const transcriptPath = 'C:\\Users\\srvt0\\.gemini\\antigravity\\brain\\bfc055d7-3a0f-4e06-8e0c-faea7fb4b206\\.system_generated\\logs\\transcript.jsonl';
const outputPath = 'C:\\Users\\srvt0\\OneDrive\\Desktop\\Project\\Fortis Manpower\\Fortis_Chat_Transcript.doc';

async function processLineByLine() {
  const fileStream = fs.createReadStream(transcriptPath);

  const rl = readline.createInterface({
    input: fileStream,
    crlfDelay: Infinity
  });

  let html = `
  <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
  <head><title>Chat Transcript</title>
  <style>
    body { font-family: 'Calibri', sans-serif; font-size: 11pt; }
    .user { color: #000080; font-weight: bold; margin-top: 15px; }
    .bot { color: #006400; font-weight: bold; margin-top: 15px; }
    .message { margin-left: 20px; margin-bottom: 10px; }
  </style>
  </head>
  <body>
  <h1>Fortis Manpower - AI Chat Transcript</h1>
  <hr>
  `;

  for await (const line of rl) {
    try {
        const obj = JSON.parse(line);
        if (obj.source === 'USER_EXPLICIT' && obj.type === 'USER_INPUT' && obj.content) {
            html += `<div class="user">USER:</div><div class="message">${escapeHtml(obj.content)}</div>\n`;
        } else if (obj.source === 'MODEL' && (obj.type === 'PLANNER_RESPONSE' || obj.type === 'AGENT_RESPONSE') && obj.content) {
            // Check if there is a thought block inside content just in case
            let content = obj.content.replace(/<thought>[\s\S]*?<\/thought>/g, '').trim();
            if (content) {
                html += `<div class="bot">ANTIGRAVITY (AI):</div><div class="message">${escapeHtml(content)}</div>\n`;
            }
        }
    } catch (e) { }
  }

  html += '</body></html>';
  fs.writeFileSync(outputPath, html);
  console.log('Transcript exported to', outputPath);
}

function escapeHtml(unsafe) {
    return unsafe
         .replace(/&/g, "&amp;")
         .replace(/</g, "&lt;")
         .replace(/>/g, "&gt;")
         .replace(/"/g, "&quot;")
         .replace(/'/g, "&#039;")
         .replace(/\n/g, "<br>");
}

processLineByLine();
