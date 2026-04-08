// JobKit — Anthropic API integration
import {
  getJobFetchSystemPrompt, getJobFetchUserPrompt,
  getAnalysisSystemPrompt, getAnalysisUserPrompt,
  getRegenerateSystemPrompt, getRegenerateUserPrompt,
} from './prompts.js?v=4';
import { truncateWords, sanitizeText } from './utils.js?v=4';

const API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-sonnet-4-6';
const FETCH_TIMEOUT_MS = 30000;
const ANALYSIS_TIMEOUT_MS = 90000;

function headers(apiKey) {
  return {
    'Content-Type': 'application/json',
    'x-api-key': apiKey,
    'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true',
  };
}

async function call(apiKey, body, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: headers(apiKey),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const e = new Error(err.error?.message || `HTTP ${res.status}`);
      e.status = res.status;
      throw e;
    }
    return await res.json();
  } catch (e) {
    if (e.name === 'AbortError') {
      const te = new Error('Request timed out after 30 seconds.');
      te.code = 'TIMEOUT';
      throw te;
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function extractText(result) {
  return (result.content || [])
    .filter(b => b.type === 'text')
    .map(b => b.text)
    .join('');
}

// Step 1: Fetch job description from URL using web_search tool
export async function fetchJobDescription(apiKey, url, onProgress) {
  onProgress?.('Fetching job description from URL…');
  const result = await call(apiKey, {
    model: MODEL,
    max_tokens: 1000,
    system: getJobFetchSystemPrompt(),
    tools: [{ type: 'web_search_20250305', name: 'web_search' }],
    messages: [{ role: 'user', content: getJobFetchUserPrompt(url) }],
  });
  const text = extractText(result).trim();
  if (text.length < 150) throw Object.assign(new Error('INSUFFICIENT_CONTENT'), { code: 'INSUFFICIENT_CONTENT' });
  return sanitizeText(text);
}

// Step 2: Analyze resume vs job description
export async function analyzeJob(apiKey, jobDescription, resume, profile, tone = 'professional', onProgress) {
  onProgress?.('Matching keywords against your resume…');
  const truncatedJD = truncateWords(jobDescription, 4000);
  const truncatedResume = truncateWords(resume, 2000);

  const result = await call(apiKey, {
    model: MODEL,
    max_tokens: 4096,
    system: getAnalysisSystemPrompt(tone),
    messages: [{ role: 'user', content: getAnalysisUserPrompt(truncatedJD, truncatedResume, profile) }],
  }, ANALYSIS_TIMEOUT_MS);

  let text = extractText(result).trim();
  // Strip markdown fences if present
  text = text.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
  // Find JSON object boundaries
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('Analysis returned an unexpected format. Try again.');
  return JSON.parse(text.slice(start, end + 1));
}

// Regenerate cover letter
export async function regenerateCoverLetter(apiKey, jobDescription, resume, profile, previousLetter, tone, count) {
  const result = await call(apiKey, {
    model: MODEL,
    max_tokens: 2048,
    system: getRegenerateSystemPrompt(),
    messages: [{
      role: 'user',
      content: getRegenerateUserPrompt(jobDescription, resume, profile, previousLetter, tone, count),
    }],
  }, ANALYSIS_TIMEOUT_MS);
  return extractText(result).trim();
}

// Test API key validity
export async function testApiKey(apiKey) {
  const result = await call(apiKey, {
    model: MODEL,
    max_tokens: 5,
    messages: [{ role: 'user', content: 'Hi' }],
  });
  return !!result.id;
}
