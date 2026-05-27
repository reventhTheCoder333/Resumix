# Resumix

**Resumix** is an AI-powered resume review and builder. Upload a resume (PDF, DOC, or DOCX), get ATS, content, and keyword scores with detailed feedback, then generate a polished PDF export.

## Tech stack

| Layer | Technologies |
|-------|----------------|
| **Frontend** | HTML5, CSS3, vanilla JavaScript (Fraunces, Source Sans 3, IBM Plex Mono) |
| **Backend** | Node.js, Express |
| **AI** | OpenAI GPT-4 (Chat Completions API) |
| **File parsing** | [pdf-parse](https://www.npmjs.com/package/pdf-parse) (PDF), [mammoth](https://www.npmjs.com/package/mammoth) (DOC/DOCX) |
| **Uploads** | [multer](https://www.npmjs.com/package/multer) |
| **PDF export** | [PDFKit](https://www.npmjs.com/package/pdfkit) |
| **Config** | [dotenv](https://www.npmjs.com/package/dotenv), [cors](https://www.npmjs.com/package/cors) |

## Requirements

- Node.js 18+
- OpenAI API key

## Quick start

1. Open a terminal in this folder:

   ```bash
   cd path/to/Resume_ReviewAI
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

3. Create your environment file:

   ```bash
   copy .env.example .env
   ```

   Edit `.env` and set `OPENAI_API_KEY`. Optional: `PORT=5001`, `CURRENT_YEAR=2026`.

4. Start the app:

   ```bash
   npm start
   ```

5. Open in your browser:

   - http://localhost:5001
   - http://localhost:5001/resume-review.html

   Default port is **5001**. Do **not** open `resume-review.html` directly from File Explorer—the Node server must serve the API.

## Features

- ATS, content quality, and keyword match scores
- Rejection-risk insights and detailed feedback
- Optional job-description matching
- **Build my resume** — AI rewrite + downloadable PDF (`Resumix_Resume.pdf`)

AI prompts include the current year (2026 by default) so date and timeline feedback stay accurate.

## Project structure

| File / folder | Purpose |
|---------------|---------|
| `resume-review.html` | Resumix frontend UI |
| `server.js` | API routes and static file server |
| `package.json` | Dependencies and scripts |
| `uploads/` | Temporary uploads (removed after analysis) |

## API endpoints

- `POST /api/analyze-resume` — Upload and analyze a resume
- `POST /api/build-resume` — Generate an improved PDF from analyzed text
- `GET /api/health` — Health check

## Scripts

- `npm start` — Run the server
- `npm run dev` — Run with nodemon (auto-restart)

## License

ISC
