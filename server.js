const express = require('express');
const multer = require('multer');
const pdfParse = require('pdf-parse');
const mammoth = require('mammoth');
const fs = require('fs').promises;
const path = require('path');
const OpenAI = require('openai');
const PDFDocument = require('pdfkit');
const cors = require('cors');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;

if (!process.env.OPENAI_API_KEY) {
  console.error('Missing OPENAI_API_KEY. Copy .env.example to .env and add your OpenAI API key.');
  process.exit(1);
}

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

const CURRENT_YEAR = Number(process.env.CURRENT_YEAR) || new Date().getFullYear();
const AI_YEAR_CONTEXT = `Important context: The current year is ${CURRENT_YEAR}. When evaluating dates, timelines, "present" roles, graduation years, or whether experience is recent or outdated, use ${CURRENT_YEAR} as today. Do not assume the year is 2023, 2024, or 2025 unless the resume explicitly states those years.`;

// Middleware
app.use(cors({ origin: '*' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(__dirname));

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: async (req, file, cb) => {
    const uploadDir = path.join(__dirname, 'uploads');
    try {
      await fs.mkdir(uploadDir, { recursive: true });
      cb(null, uploadDir);
    } catch (error) {
      cb(error, null);
    }
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['.pdf', '.doc', '.docx'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowedTypes.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only PDF, DOC, and DOCX files are allowed.'));
    }
  }
});

// Helper function to extract text from PDF
async function extractTextFromPDF(filePath) {
  try {
    const dataBuffer = await fs.readFile(filePath);
    const data = await pdfParse(dataBuffer);
    return data.text;
  } catch (error) {
    throw new Error(`Error extracting text from PDF: ${error.message}`);
  }
}

// Helper function to extract text from DOC/DOCX
async function extractTextFromDoc(filePath) {
  try {
    const result = await mammoth.extractRawText({ path: filePath });
    return result.value;
  } catch (error) {
    throw new Error(`Error extracting text from document: ${error.message}`);
  }
}

// Extract text from resume file
async function extractResumeText(filePath, fileExtension) {
  const ext = fileExtension.toLowerCase();

  if (ext === '.pdf') {
    return await extractTextFromPDF(filePath);
  } else if (ext === '.doc' || ext === '.docx') {
    return await extractTextFromDoc(filePath);
  } else {
    throw new Error('Unsupported file type');
  }
}

function withYearContext(systemPrompt) {
  return systemPrompt ? `${AI_YEAR_CONTEXT}\n\n${systemPrompt}` : AI_YEAR_CONTEXT;
}

// OpenAI helper function for analysis
async function analyzeWithOpenAI(prompt, systemPrompt = '') {
  try {
    const messages = [{ role: 'system', content: withYearContext(systemPrompt) }];
    messages.push({ role: 'user', content: prompt });

    const response = await openai.chat.completions.create({
      model: 'gpt-4',
      messages: messages,
      temperature: 0.7,
      max_tokens: 2000
    });

    return response.choices[0].message.content;
  } catch (error) {
    console.error('OpenAI API Error:', error);
    throw new Error(`OpenAI API error: ${error.message}`);
  }
}

// Extract keywords from text
function extractKeywords(text) {
  const commonWords = new Set([
    'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by',
    'from', 'as', 'is', 'was', 'are', 'were', 'been', 'be', 'have', 'has', 'had', 'do', 'does',
    'did', 'will', 'would', 'should', 'could', 'may', 'might', 'must', 'can', 'this', 'that',
    'these', 'those', 'i', 'you', 'he', 'she', 'it', 'we', 'they', 'what', 'which', 'who',
    'when', 'where', 'why', 'how', 'all', 'each', 'every', 'both', 'few', 'more', 'most',
    'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than', 'too',
    'very', 'just', 'now'
  ]);

  const words = text.toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(word => word.length > 3 && !commonWords.has(word));

  // Count frequency
  const wordCount = {};
  words.forEach(word => {
    wordCount[word] = (wordCount[word] || 0) + 1;
  });

  // Sort by frequency and return top keywords
  return Object.entries(wordCount)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 30)
    .map(([word]) => word);
}

// Calculate ATS score
async function calculateATSScore(resumeText) {
  const systemPrompt = `You are an ATS (Applicant Tracking System) expert. Analyze the resume text and provide an ATS compatibility score from 0-100. 
  Consider: proper formatting, standard section headings, keyword optimization, file structure, and ATS-friendly elements.`;

  const prompt = `Analyze this resume for ATS compatibility and provide a score from 0-100. 
  Resume text:\n${resumeText.substring(0, 3000)}\n\nProvide only a number between 0-100 as the score.`;

  try {
    const response = await analyzeWithOpenAI(prompt, systemPrompt);
    const score = parseInt(response.match(/\d+/)?.[0] || '75');
    return Math.min(100, Math.max(0, score));
  } catch (error) {
    // Fallback calculation
    let score = 70;
    if (resumeText.toLowerCase().includes('experience')) score += 5;
    if (resumeText.toLowerCase().includes('education')) score += 5;
    if (resumeText.toLowerCase().includes('skills')) score += 5;
    if (resumeText.match(/\d+/)) score += 5; // Has numbers
    if (resumeText.length > 500) score += 5;
    return Math.min(100, score);
  }
}

// Calculate Content Quality score
async function calculateContentQuality(resumeText) {
  const systemPrompt = `You are a resume expert. Analyze the resume content quality and provide a score from 0-100.
  Consider: use of action verbs, quantifiable achievements, clarity, relevance, and professional tone.`;

  const prompt = `Analyze this resume for content quality and provide a score from 0-100.
  Resume text:\n${resumeText.substring(0, 3000)}\n\nProvide only a number between 0-100.`;

  try {
    const response = await analyzeWithOpenAI(prompt, systemPrompt);
    const score = parseInt(response.match(/\d+/)?.[0] || '75');
    return Math.min(100, Math.max(0, score));
  } catch (error) {
    // Fallback calculation
    let score = 70;
    const actionVerbs = ['achieved', 'improved', 'led', 'developed', 'created', 'managed', 'increased', 'reduced'];
    actionVerbs.forEach(verb => {
      if (resumeText.toLowerCase().includes(verb)) score += 2;
    });
    return Math.min(100, score);
  }
}

// Calculate Keyword Match score
async function calculateKeywordMatch(resumeText, jobDescription = '') {
  if (!jobDescription) {
    // Base keyword match on common resume keywords
    const commonKeywords = ['experience', 'skills', 'education', 'project', 'achievement', 'leadership'];
    let matchCount = 0;
    commonKeywords.forEach(keyword => {
      if (resumeText.toLowerCase().includes(keyword)) matchCount++;
    });
    return Math.floor((matchCount / commonKeywords.length) * 100);
  }

  const jobKeywords = extractKeywords(jobDescription);
  const resumeKeywords = extractKeywords(resumeText);

  const matched = jobKeywords.filter(jk =>
    resumeKeywords.some(rk => rk.includes(jk) || jk.includes(rk))
  );

  return Math.floor((matched.length / Math.max(jobKeywords.length, 1)) * 100);
}

// Analyze job match
async function analyzeJobMatch(resumeText, jobDescription) {
  const systemPrompt = `You are a recruitment expert. Analyze how well a resume matches a job description.
  Identify missing keywords, skill gaps, and provide specific improvement suggestions.`;

  const prompt = `Resume:\n${resumeText.substring(0, 2000)}\n\nJob Description:\n${jobDescription.substring(0, 2000)}\n\n
  Analyze the match and provide:
  1. Match percentage (0-100)
  2. List of missing keywords (comma-separated)
  3. List of skill gaps (comma-separated)
  4. Three specific improvement suggestions (numbered list)
  
  Format your response as JSON:
  {
    "matchPercentage": number,
    "missingKeywords": ["keyword1", "keyword2"],
    "skillGaps": ["skill1", "skill2"],
    "suggestions": ["suggestion1", "suggestion2", "suggestion3"]
  }`;

  try {
    const response = await analyzeWithOpenAI(prompt, systemPrompt);
    // Try to parse JSON from response
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]);
    }

    // Fallback parsing
    const matchPercentage = parseInt(response.match(/\d+/)?.[0] || '70');
    const jobKeywords = extractKeywords(jobDescription);
    const resumeKeywords = extractKeywords(resumeText);
    const missingKeywords = jobKeywords.filter(jk =>
      !resumeKeywords.some(rk => rk.includes(jk) || jk.includes(rk))
    ).slice(0, 10);

    return {
      matchPercentage: Math.min(100, Math.max(0, matchPercentage)),
      missingKeywords: missingKeywords,
      skillGaps: ['Machine Learning', 'Cloud Architecture', 'Agile Methodology'],
      suggestions: [
        'Add missing keywords from job description to your resume',
        'Highlight relevant experience that matches job requirements',
        'Include specific technologies mentioned in the job posting'
      ]
    };
  } catch (error) {
    console.error('Error analyzing job match:', error);
    throw error;
  }
}

// Get general feedback
async function getGeneralFeedback(resumeText, scores) {
  const systemPrompt = `You are a professional resume reviewer. Provide constructive feedback on resume quality.`;

  const prompt = `Resume text:\n${resumeText.substring(0, 2000)}\n\n
  Scores: ATS: ${scores.ats}, Content Quality: ${scores.content}, Keyword Match: ${scores.keyword}\n\n
  Provide feedback in JSON format:
  {
    "feedback": [
      {"category": "Category Name", "text": "Feedback text", "type": "positive|improvement|critical"}
    ]
  }`;

  try {
    const response = await analyzeWithOpenAI(prompt, systemPrompt);
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]).feedback;
    }
  } catch (error) {
    console.error('Error getting feedback:', error);
  }

  // Fallback feedback
  return [
    {
      category: scores.ats >= 85 ? '✅ ATS Optimization' : '⚠️ ATS Optimization',
      text: scores.ats >= 85
        ? 'Excellent! Your resume is well-optimized for ATS systems.'
        : 'Consider using standard section headings and avoiding complex formatting.',
      type: scores.ats >= 85 ? 'positive' : 'improvement'
    },
    {
      category: scores.content >= 80 ? '✅ Content Quality' : '⚠️ Content Quality',
      text: scores.content >= 80
        ? 'Strong content with good use of action verbs and quantifiable achievements.'
        : 'Add more specific achievements with numbers and metrics.',
      type: scores.content >= 80 ? 'positive' : 'improvement'
    },
    {
      category: '💡 Recommendations',
      text: 'Tailor your resume to match job descriptions. Highlight keywords from job postings.',
      type: 'improvement'
    }
  ];
}

// Predict rejection reasons
async function predictRejectionReasons(resumeText) {
  const systemPrompt = `You are a brutal hiring manager. Your job is to predict exactly why this resume would be rejected in 5 seconds.`;

  const prompt = `Analyze this resume and provide the top 3-5 most likely reasons for rejection.
  Focus on patterns like: "Too generic bullets", "No metrics", "Poor keyword density", "Bad formatting", "Cliches".
  
  Resume Text:
  ${resumeText.substring(0, 3000)}
  
  Return valid JSON ONLY in this format:
  [
    {"reason": "Short punchy reason", "details": "One sentence explanation"}
  ]`;

  try {
    const response = await analyzeWithOpenAI(prompt, systemPrompt);
    const jsonMatch = response.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]);
    }
  } catch (error) {
    console.error('Error predicting rejection:', error);
  }

  return [
    { reason: "Lack of Quantification", details: "Bullets lack specific numbers and metrics." },
    { reason: "Generic Phrasing", details: "Uses too many buzzwords without substance." },
    { reason: "Formatting Issues", details: "Layout may be difficult for ATS to parse." }
  ];
}

// Analyze resume length
function analyzeResumeLength(resumeText) {
  const words = resumeText.trim().split(/\s+/).length;
  let status = 'Optimal';
  let advice = 'Good length for a professional resume.';

  if (words < 200) {
    status = 'Too few words';
    advice = 'Your resume is very brief. aim for 400-600 words to cover your experience adequately.';
  } else if (words > 1000) {
    status = 'Too many words';
    advice = 'Your resume is quite long. Recruiters prefer concise resumes (under 1000 words).';
  } else {
    status = 'Neutral';
  }

  return {
    wordCount: words,
    status: status,
    advice: advice
  };
}

// Get line-by-line feedback (Restored)
async function getLineByLineFeedback(resumeText) {
  const lines = resumeText.split('\n').filter(line => line.trim().length > 20).slice(0, 10);

  const systemPrompt = `You are a resume expert. Provide line-by-line feedback with specific improvement suggestions.`;

  const prompt = `Analyze these resume lines and provide feedback:\n${lines.join('\n')}\n\n
  For each line, provide:
  - The original line
  - A suggestion for improvement
  - Category (positive/improvement)
  
  Format as JSON array:
  [
    {"line": "original line", "suggestion": "improvement suggestion", "category": "positive|improvement"}
  ]`;

  try {
    const response = await analyzeWithOpenAI(prompt, systemPrompt);
    const jsonMatch = response.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]);
    }
  } catch (error) {
    console.error('Error getting line feedback:', error);
  }

  // Fallback feedback
  return lines.slice(0, 3).map((line, idx) => ({
    line: line.trim(),
    suggestion: `Consider adding more specific details and quantifiable achievements to this line.`,
    category: idx === 1 ? 'positive' : 'improvement'
  }));
}

// Analyze skill gaps
async function analyzeSkillGaps(resumeText, jobDescription = '') {
  const systemPrompt = `You are a skills analyst. Identify skills present and missing in a resume.`;

  const prompt = `Resume:\n${resumeText.substring(0, 1500)}\n\n
  ${jobDescription ? `Job Description:\n${jobDescription.substring(0, 1500)}\n\n` : ''}
  List skills found in resume and identify gaps. Format as JSON:
  {
    "skills": [
      {"name": "Skill Name", "status": "present|missing"}
    ]
  }`;

  try {
    const response = await analyzeWithOpenAI(prompt, systemPrompt);
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]).skills;
    }
  } catch (error) {
    console.error('Error analyzing skills:', error);
  }

  // Fallback skills
  const commonSkills = ['Python', 'JavaScript', 'React', 'Node.js', 'SQL', 'AWS', 'Docker', 'Git'];
  const resumeLower = resumeText.toLowerCase();

  return commonSkills.map(skill => ({
    name: skill,
    status: resumeLower.includes(skill.toLowerCase()) ? 'present' : 'missing'
  }));
}

// Main resume analysis endpoint
app.post('/api/analyze-resume', upload.single('resume'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const filePath = req.file.path;
    const fileExtension = path.extname(req.file.originalname);
    const jobDescription = req.body.jobDescription || '';

    // Extract text from resume
    const resumeText = await extractResumeText(filePath, fileExtension);

    // Calculate scores
    const [atsScore, contentScore, keywordScore] = await Promise.all([
      calculateATSScore(resumeText),
      calculateContentQuality(resumeText),
      calculateKeywordMatch(resumeText, jobDescription)
    ]);

    const scores = {
      ats: atsScore,
      content: contentScore,
      keyword: keywordScore
    };

    // Get additional analysis
    const [generalFeedback, lineFeedback, skillGaps, jobMatch, rejectionReasons] = await Promise.all([
      getGeneralFeedback(resumeText, scores),
      getLineByLineFeedback(resumeText),
      analyzeSkillGaps(resumeText, jobDescription),
      jobDescription ? analyzeJobMatch(resumeText, jobDescription) : null,
      predictRejectionReasons(resumeText)
    ]);

    const resumeLength = analyzeResumeLength(resumeText) || { wordCount: 0, status: 'Unknown', advice: 'Could not calculate length' };

    // Clean up uploaded file
    await fs.unlink(filePath).catch(() => { });

    // Return results
    res.json({
      success: true,
      scores: scores,
      resumeText: resumeText,
      generalFeedback: generalFeedback,
      lineFeedback: lineFeedback,
      skillGaps: skillGaps,
      jobMatch: jobMatch,
      rejectionReasons: rejectionReasons,
      resumeLength: resumeLength
    });

  } catch (error) {
    console.error('Error analyzing resume:', error);

    // Clean up file on error
    if (req.file) {
      await fs.unlink(req.file.path).catch(() => { });
    }

    res.status(500).json({
      error: 'Error analyzing resume',
      message: error.message
    });
  }
});

// Build Resume Endpoint
app.post('/api/build-resume', async (req, res) => {
  const { resumeText } = req.body;

  if (!resumeText) {
    return res.status(400).json({ error: 'No resume text provided' });
  }

  const systemPrompt = `You are a professional resume writer. Your job is to rewrite the provided resume to fix all grammar, spelling, and phrasing errors.
  You must produce a structured JSON output that can be used to generate a clean PDF.
  The JSON structure must be:
  {
    "full_name": "String",
    "contact_info": ["String", "String"], // e.g. ["email", "phone", "linkedin"]
    "summary": "String",
    "skills": ["String", "String"],
    "experience": [
      { "company": "String", "role": "String", "duration": "String", "details": ["String", "String"] }
    ],
    "education": [
      { "institution": "String", "degree": "String", "year": "String" }
    ],
    "projects": [
      { "name": "String", "description": "String", "technologies": "String" }
    ]
  }
  Improve the content to be more impactful and professional. DO NOT HALLUCINATE information not present in the source text, but you can rephrase/polish it.
  For ongoing roles, use "Present" or ${CURRENT_YEAR} where appropriate. Keep education and employment years accurate to the source.
  `;

  try {
    const response = await analyzeWithOpenAI(resumeText, systemPrompt);
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("Failed to parse AI response");

    const resumeData = JSON.parse(jsonMatch[0]);

    // Create PDF
    const doc = new PDFDocument({ margin: 50 });

    // Buffers
    let buffers = [];
    doc.on('data', buffers.push.bind(buffers));
    doc.on('end', () => {
      let pdfData = Buffer.concat(buffers);
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="Resumix_Resume.pdf"',
        'Content-Length': pdfData.length
      });
      res.end(pdfData);
    });

    // --- PDF CONTENT GENERATION ---
    // Header
    if (resumeData.full_name) {
      doc.font('Helvetica-Bold').fontSize(24).text(resumeData.full_name, { align: 'center' });
      doc.moveDown(0.5);
    }

    if (resumeData.contact_info && resumeData.contact_info.length > 0) {
      doc.font('Helvetica').fontSize(10).text(resumeData.contact_info.join(' | '), { align: 'center' });
      doc.moveDown(1.5);
    }

    // Summary
    if (resumeData.summary) {
      doc.font('Helvetica-Bold').fontSize(14).text('PROFESSIONAL SUMMARY');
      doc.lineWidth(1).strokeColor('#ccc').moveTo(50, doc.y).lineTo(550, doc.y).stroke();
      doc.moveDown(0.5);
      doc.font('Helvetica').fontSize(11).text(resumeData.summary, { align: 'justify' });
      doc.moveDown(1);
    }

    // Skills
    if (resumeData.skills && resumeData.skills.length > 0) {
      doc.font('Helvetica-Bold').fontSize(14).text('SKILLS');
      doc.lineWidth(1).strokeColor('#ccc').moveTo(50, doc.y).lineTo(550, doc.y).stroke();
      doc.moveDown(0.5);
      doc.font('Helvetica').fontSize(11).text(resumeData.skills.join(', '), { align: 'left' });
      doc.moveDown(1);
    }

    // Experience
    if (resumeData.experience && resumeData.experience.length > 0) {
      doc.font('Helvetica-Bold').fontSize(14).text('EXPERIENCE');
      doc.lineWidth(1).strokeColor('#ccc').moveTo(50, doc.y).lineTo(550, doc.y).stroke();
      doc.moveDown(0.5);

      resumeData.experience.forEach(exp => {
        doc.font('Helvetica-Bold').fontSize(12).text((exp.role || '') + ' - ' + (exp.company || ''), { continued: true });
        doc.font('Helvetica').fontSize(10).text(exp.duration || '', { align: 'right' });
        doc.moveDown(0.3);

        if (exp.details) {
          exp.details.forEach(detail => {
            doc.font('Helvetica').fontSize(10).text('• ' + detail, { indent: 10, align: 'justify' });
          });
        }
        doc.moveDown(1);
      });
    }

    // Projects
    if (resumeData.projects && resumeData.projects.length > 0) {
      doc.font('Helvetica-Bold').fontSize(14).text('PROJECTS');
      doc.lineWidth(1).strokeColor('#ccc').moveTo(50, doc.y).lineTo(550, doc.y).stroke();
      doc.moveDown(0.5);

      resumeData.projects.forEach(proj => {
        doc.font('Helvetica-Bold').fontSize(12).text(proj.name, { continued: true });
        if (proj.technologies) {
          doc.font('Helvetica-Oblique').fontSize(10).text(` (${proj.technologies})`);
        } else {
          doc.text('');
        }
        doc.font('Helvetica').fontSize(10).text(proj.description);
        doc.moveDown(0.5);
      });
      doc.moveDown(0.5);
    }

    // Education
    if (resumeData.education && resumeData.education.length > 0) {
      doc.font('Helvetica-Bold').fontSize(14).text('EDUCATION');
      doc.lineWidth(1).strokeColor('#ccc').moveTo(50, doc.y).lineTo(550, doc.y).stroke();
      doc.moveDown(0.5);

      resumeData.education.forEach(edu => {
        doc.font('Helvetica-Bold').fontSize(12).text(edu.institution);
        doc.font('Helvetica').fontSize(10).text(`${edu.degree} - ${edu.year}`);
        doc.moveDown(0.5);
      });
    }

    doc.end();

  } catch (error) {
    console.error("Error building resume:", error);
    res.status(500).json({ error: "Failed to build resume" });
  }
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Resumix API is running', year: CURRENT_YEAR });
});

app.get('/', (req, res) => {
  res.redirect('/resume-review.html');
});

const server = app.listen(PORT, () => {
  console.log(`Resumix running at http://localhost:${PORT} (year context: ${CURRENT_YEAR})`);
  console.log(`Open http://localhost:${PORT}/resume-review.html`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use.`);
    console.error('Stop the other app using that port, or set a different PORT in .env (e.g. PORT=5002).');
    process.exit(1);
  }
  throw err;
});

// Error handling middleware
app.use((error, req, res, next) => {
  console.error('Server Error:', error);
  res.status(500).json({
    error: 'Internal server error',
    message: error.message
  });
});

module.exports = app;











