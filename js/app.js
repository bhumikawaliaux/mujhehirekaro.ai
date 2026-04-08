// mujhehirekaro.ai — Main Application (v1.1)
import { storage } from './storage.js?v=4';
import { fetchJobDescription, analyzeJob, regenerateCoverLetter, testApiKey } from './api.js?v=4';
import { isValidUrl, isLinkedInUrl, stripTrackingParams, generateUUID, formatDate, exportToCSV, exportToJSON, copyToClipboard, debounce, downloadFile } from './utils.js?v=4';

// ── App State ──────────────────────────────────────────────────────────────
const state = {
  activeTab: 'profile',
  profileDirty: false,
  currentResult: null,
  currentJobDescription: '',
  currentJobUrl: '',
  trackerData: [],
  trackerSort: { col: 'dateAnalyzed', asc: false },
  trackerFilter: { status: '', search: '' },
  regenCount: 0,
  analyzing: false,
  stepStates: ['waiting', 'waiting', 'waiting', 'waiting'],
};

// ── DOM helpers ────────────────────────────────────────────────────────────
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];
const el = (tag, attrs = {}, ...children) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v);
  }
  children.forEach(c => c && e.append(typeof c === 'string' ? document.createTextNode(c) : c));
  return e;
};

// ── Toast (deduplicated — each message shown only once until it expires) ──
const _activeToasts = new Set();
function toast(msg, type = 'default', duration = 3000) {
  const key = `${type}:${msg}`;
  if (_activeToasts.has(key)) return;
  _activeToasts.add(key);
  const container = $('#toast-container');
  const t = el('div', { class: `toast ${type}` }, msg);
  container.appendChild(t);
  setTimeout(() => { t.remove(); _activeToasts.delete(key); }, duration);
}

// ── Modal ──────────────────────────────────────────────────────────────────
function showModal({ title, body, confirmLabel = 'Confirm', confirmClass = 'btn-primary', onConfirm, requireTyped }) {
  const overlay = $('#modal-overlay');
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = body;
  const confirmInput = $('#modal-confirm-input');
  if (requireTyped) {
    confirmInput.style.display = 'block';
    confirmInput.value = '';
    confirmInput.placeholder = `Type "${requireTyped}" to confirm`;
  } else {
    confirmInput.style.display = 'none';
  }
  const confirmBtn = $('#modal-confirm-btn');
  confirmBtn.className = `btn ${confirmClass}`;
  confirmBtn.textContent = confirmLabel;
  overlay.classList.add('open');

  const close = () => overlay.classList.remove('open');
  const handler = () => {
    if (requireTyped && confirmInput.value !== requireTyped) {
      toast('Please type the confirmation text exactly.', 'error');
      return;
    }
    close();
    onConfirm?.();
  };
  confirmBtn.onclick = handler;
  $('#modal-cancel-btn').onclick = close;
  overlay.onclick = (e) => { if (e.target === overlay) close(); };
}

// ── Tab routing ────────────────────────────────────────────────────────────
function switchTab(tabId) {
  state.activeTab = tabId;
  $$('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabId));
  $$('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${tabId}`));
  if (tabId === 'analyze') checkUnsavedBanner();
  if (tabId === 'tracker') renderTracker();
}

// ── Offline detection ──────────────────────────────────────────────────────
function updateOnlineStatus() {
  const badge = $('#offline-badge');
  if (!navigator.onLine) {
    badge.classList.add('visible');
  } else {
    badge.classList.remove('visible');
  }
}

// ══════════════════════════════════════════════════════════════════════════
// PROFILE TAB
// ══════════════════════════════════════════════════════════════════════════
function initProfile() {
  const resumeTA = $('#resume-input');
  const charCountEl = $('#resume-char-count');
  const autosaveEl = $('#autosave-status');
  const dropzone = $('#resume-dropzone');
  const fileInput = $('#resume-file-input');
  const fileStatus = $('#resume-file-status');
  const fileNameEl = $('#resume-file-name');
  const parseError = $('#resume-parse-error');
  const uploadMode = $('#resume-upload-mode');
  const pasteMode = $('#resume-paste-mode');

  // Load saved data
  const savedResume = storage.getResume();
  if (savedResume) {
    resumeTA.value = savedResume;
    // If resume exists, show file status as "previously loaded" in upload mode
    const savedFileName = localStorage.getItem('jk:resumeFileName');
    if (savedFileName) {
      fileStatus.style.display = 'flex';
      fileNameEl.textContent = `✓ ${savedFileName}`;
    }
  }
  updateCharCount();

  const profile = storage.getProfile();
  const fields = ['name', 'email', 'phone', 'currentRole', 'yearsExp', 'targetRoles', 'preferredLocation', 'additionalContext'];
  fields.forEach(f => {
    const input = $(`#profile-${f}`);
    if (input && profile[f] !== undefined) input.value = profile[f];
  });

  // ── Upload / paste mode toggle ──
  $('#toggle-paste-mode').addEventListener('click', () => {
    uploadMode.style.display = 'none';
    pasteMode.style.display = 'block';
  });
  $('#toggle-upload-mode').addEventListener('click', () => {
    pasteMode.style.display = 'none';
    uploadMode.style.display = 'block';
  });

  // ── Dropzone interactions ──
  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });

  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    const file = e.dataTransfer.files[0];
    if (file) handleResumeFile(file);
  });

  fileInput.addEventListener('change', () => {
    const file = fileInput.files[0];
    if (file) handleResumeFile(file);
    fileInput.value = '';
  });

  // Remove uploaded file
  $('#resume-file-remove').addEventListener('click', () => {
    resumeTA.value = '';
    storage.setResume('');
    localStorage.removeItem('jk:resumeFileName');
    fileStatus.style.display = 'none';
    parseError.style.display = 'none';
    updateCharCount();
    state.profileDirty = true;
    showAutosave();
    toast('Resume removed.', 'success');
  });

  // ── File parsing ──
  async function handleResumeFile(file) {
    const name = file.name.toLowerCase();
    const isPDF = name.endsWith('.pdf');
    const isDOCX = name.endsWith('.docx') || name.endsWith('.doc');

    if (!isPDF && !isDOCX) {
      parseError.textContent = 'Unsupported file type. Please upload a PDF or DOCX file.';
      parseError.style.display = 'block';
      return;
    }

    parseError.style.display = 'none';
    dropzone.classList.add('parsing');
    dropzone.querySelector('.dropzone-text strong').textContent = 'Parsing your resume…';

    try {
      let text = '';
      if (isPDF) {
        text = await parsePDF(file);
      } else {
        text = await parseDOCX(file);
      }

      text = text.trim();
      if (text.length < 50) {
        parseError.textContent = 'Could not extract enough text from this file. Try a different file or paste your resume instead.';
        parseError.style.display = 'block';
        return;
      }

      resumeTA.value = text;
      storage.setResume(text);
      localStorage.setItem('jk:resumeFileName', file.name);
      state.profileDirty = true;
      updateCharCount();
      showAutosave();

      fileStatus.style.display = 'flex';
      fileNameEl.textContent = `✓ ${file.name}`;
      toast(`Resume loaded from ${file.name}`, 'success');

    } catch (err) {
      console.error('Resume parse error:', err);
      parseError.textContent = `Failed to parse ${file.name}: ${err.message || 'Unknown error'}. Try a different file or paste your resume instead.`;
      parseError.style.display = 'block';
    } finally {
      dropzone.classList.remove('parsing');
      dropzone.querySelector('.dropzone-text strong').textContent = 'Drop your resume here';
    }
  }

  async function parsePDF(file) {
    const arrayBuffer = await file.arrayBuffer();
    const pdfjsLib = window['pdfjsLib'] || await import('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.min.mjs');
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.worker.min.mjs';
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      pages.push(content.items.map(item => item.str).join(' '));
    }
    return pages.join('\n\n');
  }

  async function parseDOCX(file) {
    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer });
    return result.value;
  }

  // ── Resume autosave with debounce (for paste mode) ──
  const autosave = debounce(() => {
    const text = resumeTA.value;
    if (text.length > 12000) {
      toast('Resume exceeds 12,000 characters. It will be truncated on analysis.', 'info');
    }
    try {
      storage.setResume(text);
      localStorage.removeItem('jk:resumeFileName'); // manual paste clears file name
      showAutosave();
      state.profileDirty = true;
    } catch (e) {
      if (e.name === 'QuotaExceededError') {
        toast('Storage is full. Please clear browser data or reduce resume length.', 'error');
      }
    }
  }, 1500);

  resumeTA.addEventListener('input', () => { updateCharCount(); autosave(); });

  function updateCharCount() {
    const len = resumeTA.value.length;
    charCountEl.textContent = `${len.toLocaleString()} / 12,000 characters`;
    charCountEl.className = 'char-count' + (len > 12000 ? ' over' : len > 10000 ? ' warn' : '');
  }

  function showAutosave() {
    autosaveEl.classList.add('visible');
    setTimeout(() => autosaveEl.classList.remove('visible'), 2000);
  }

  // Profile fields mark dirty
  fields.forEach(f => {
    const input = $(`#profile-${f}`);
    if (input) input.addEventListener('input', () => { state.profileDirty = true; });
  });

  // Context char count
  const ctxTA = $('#profile-additionalContext');
  const ctxCount = $('#context-char-count');
  if (ctxTA && ctxCount) {
    ctxTA.addEventListener('input', () => {
      ctxCount.textContent = `${ctxTA.value.length} / 800`;
      ctxCount.className = 'char-count' + (ctxTA.value.length > 800 ? ' over' : '');
    });
  }

  // Save button
  $('#save-profile-btn').addEventListener('click', saveProfile);

  // Clear profile
  $('#clear-profile-btn').addEventListener('click', () => {
    showModal({
      title: 'Clear Profile?',
      body: 'This will permanently delete your resume and all profile information.',
      confirmLabel: 'Clear Profile',
      confirmClass: 'btn-danger',
      onConfirm: () => {
        storage.clearAll();
        localStorage.removeItem('jk:resumeFileName');
        resumeTA.value = '';
        fileStatus.style.display = 'none';
        parseError.style.display = 'none';
        fields.forEach(f => { const i = $(`#profile-${f}`); if (i) i.value = ''; });
        updateCharCount();
        state.profileDirty = false;
        toast('Profile cleared.', 'success');
      },
    });
  });
}

function saveProfile() {
  const fields = ['name', 'email', 'phone', 'currentRole', 'yearsExp', 'targetRoles', 'preferredLocation', 'additionalContext'];
  const profile = {};
  fields.forEach(f => {
    const input = $(`#profile-${f}`);
    if (input) profile[f] = input.value.trim();
  });
  storage.setProfile(profile);
  storage.setResume($('#resume-input').value);
  state.profileDirty = false;
  toast('Profile saved.', 'success');
  checkUnsavedBanner();
}

function checkUnsavedBanner() {
  const banner = $('#unsaved-banner');
  if (state.profileDirty && state.activeTab === 'analyze') {
    banner.classList.add('visible');
  } else {
    banner.classList.remove('visible');
  }
}

// ══════════════════════════════════════════════════════════════════════════
// ANALYZE TAB
// ══════════════════════════════════════════════════════════════════════════
function initAnalyze() {
  const urlInput = $('#job-url-input');
  const analyzeBtn = $('#analyze-btn');
  const manualToggle = $('#manual-toggle-btn');

  // Load history dropdown
  renderHistoryDropdown();

  urlInput.addEventListener('focus', () => {
    const history = storage.getHistory();
    if (history.length > 0) $('#history-dropdown').classList.add('open');
  });

  urlInput.addEventListener('input', () => {
    $('#history-dropdown').classList.remove('open');
    hideDuplicateBanner();
  });

  document.addEventListener('click', (e) => {
    if (!$('#url-history-wrap')?.contains(e.target)) {
      $('#history-dropdown')?.classList.remove('open');
    }
  });

  // LinkedIn auto-detect
  urlInput.addEventListener('blur', () => {
    const url = urlInput.value.trim();
    if (url && isLinkedInUrl(url)) {
      showManualFallback(true, 'LinkedIn jobs require login. Paste the job description below instead.');
    }
  });

  manualToggle.addEventListener('click', () => toggleManualFallback());

  analyzeBtn.addEventListener('click', () => startAnalysis());

  urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') startAnalysis();
  });

  // Manual JD char count
  const manualTA = $('#manual-jd-input');
  const manualCount = $('#manual-jd-count');
  if (manualTA && manualCount) {
    manualTA.addEventListener('input', () => {
      manualCount.textContent = `${manualTA.value.length} characters`;
    });
  }
}

function renderHistoryDropdown() {
  const dropdown = $('#history-dropdown');
  if (!dropdown) return;
  const history = storage.getHistory();
  dropdown.innerHTML = '';
  if (history.length === 0) {
    dropdown.classList.remove('open');
    return;
  }
  history.forEach(url => {
    const item = el('div', { class: 'history-item', onclick: () => {
      $('#job-url-input').value = url;
      dropdown.classList.remove('open');
      checkDuplicate(url);
    }}, url);
    dropdown.appendChild(item);
  });
}

function addToHistory(url) {
  let history = storage.getHistory();
  history = [url, ...history.filter(u => u !== url)].slice(0, 10);
  storage.setHistory(history);
  renderHistoryDropdown();
}

function showManualFallback(show, message) {
  const fallback = $('#manual-fallback');
  if (show) {
    fallback.classList.add('visible');
    if (message) $('#manual-fallback-msg').textContent = message;
    $('#manual-jd-input').focus();
  } else {
    fallback.classList.remove('visible');
  }
}

function toggleManualFallback() {
  const fallback = $('#manual-fallback');
  const isVisible = fallback.classList.contains('visible');
  showManualFallback(!isVisible);
}

function checkDuplicate(url) {
  const tracker = storage.getTracker();
  const existing = tracker.find(j => j.jobUrl === url || j.jobUrl === stripTrackingParams(url));
  const banner = $('#duplicate-banner');
  if (existing) {
    $('#duplicate-link').onclick = () => { switchTab('tracker'); };
    banner.classList.add('visible');
  } else {
    hideDuplicateBanner();
  }
}

function hideDuplicateBanner() {
  $('#duplicate-banner')?.classList.remove('visible');
}

async function startAnalysis() {
  if (state.analyzing) return;

  const resume = storage.getResume();
  if (!resume || resume.length < 200) {
    toast('Please add your resume in the Profile tab before analyzing.', 'error', 5000);
    switchTab('profile');
    return;
  }

  if (!navigator.onLine) {
    toast('You appear to be offline. Please check your connection.', 'error', 5000);
    return;
  }

  const apiKey = storage.getApiKey();
  if (!apiKey) {
    toast('Please add your Anthropic API key in Settings first.', 'error', 5000);
    switchTab('settings');
    return;
  }

  const urlInput = $('#job-url-input');
  const url = urlInput.value.trim();
  const manualJD = $('#manual-jd-input').value.trim();
  const isManual = $('#manual-fallback').classList.contains('visible') && manualJD.length > 0;

  if (!isManual && !isValidUrl(url)) {
    toast('Please enter a valid job posting URL (starting with http:// or https://).', 'error');
    urlInput.focus();
    return;
  }

  if (isManual && manualJD.length < 100) {
    toast('Please paste at least 100 characters of the job description.', 'error');
    return;
  }

  state.analyzing = true;
  state.regenCount = 0;
  hideResults();

  // Disable inputs
  urlInput.disabled = true;
  $('#analyze-btn').disabled = true;

  // Show loading
  showLoadingSteps();
  setStep(0, 'active');

  const profile = storage.getProfile();
  const settings = storage.getSettings();
  const cleanUrl = url ? stripTrackingParams(url) : '';

  try {
    let jobDescription = '';

    if (isManual) {
      // Skip step 1
      setStep(0, 'done');
      jobDescription = manualJD;
    } else {
      // Step 1: Fetch job description
      setStep(0, 'active');
      if (isLinkedInUrl(url)) {
        setStep(0, 'done');
        showManualFallback(true, 'LinkedIn jobs require login. Please paste the description below.');
        setStep(1, 'waiting');
        throw Object.assign(new Error('LINKEDIN'), { code: 'LINKEDIN' });
      }
      try {
        jobDescription = await fetchJobDescription(apiKey, url);
        setStep(0, 'done');
        if (cleanUrl) {
          addToHistory(cleanUrl);
          state.currentJobUrl = cleanUrl;
        }
      } catch (e) {
        if (e.code === 'INSUFFICIENT_CONTENT') {
          setStep(0, 'error', 'Could not extract enough content from this URL.');
          showManualFallback(true, 'This job board may use JavaScript rendering. Please paste the job description below.');
          throw e;
        }
        throw e;
      }
    }

    state.currentJobDescription = jobDescription;

    // Step 2: Match keywords
    setStep(1, 'active');
    await tick(); // let UI update

    // Step 3 embedded in analyzeJob progress
    setStep(2, 'active');
    const result = await analyzeJob(apiKey, jobDescription, resume, profile, settings.coverLetterTone || 'professional');
    setStep(1, 'done');
    setStep(2, 'done');

    // Step 4: Cover letter (already done in step 2 call)
    setStep(3, 'active');
    await tick();
    setStep(3, 'done');

    state.currentResult = result;
    renderResults(result, cleanUrl);

    // Check for duplicates
    if (cleanUrl) checkDuplicate(cleanUrl);

  } catch (e) {
    if (e.code === 'LINKEDIN') {
      // Already handled
    } else if (e.code === 'INSUFFICIENT_CONTENT') {
      // Already handled
    } else {
      handleApiError(e);
    }
  } finally {
    state.analyzing = false;
    urlInput.disabled = false;
    $('#analyze-btn').disabled = false;
  }
}

function tick() { return new Promise(r => setTimeout(r, 50)); }

function handleApiError(e) {
  console.error('[mujhehirekaro.ai] API Error:', e);
  const status = e.status;
  let msg = `An unexpected error occurred: ${e.message || 'Unknown'}. Try again.`;
  if (status === 401) {
    msg = 'Your API key is invalid. Please check your Settings.';
    switchTab('settings');
  } else if (status === 429) {
    msg = "You've hit the API rate limit. Please wait 60 seconds and try again.";
  } else if (status >= 500) {
    msg = "Anthropic's API is temporarily unavailable. Try again in a moment.";
  } else if (e.code === 'TIMEOUT') {
    msg = 'Analysis timed out. Try again — large job descriptions may take up to 90 seconds.';
  } else if (e.message?.includes('unexpected format')) {
    msg = e.message;
  } else if (e.message?.includes('Failed to fetch') || e.message?.includes('NetworkError')) {
    msg = 'Network error. Check your internet connection and try again.';
  }
  toast(msg, 'error', 6000);
  // Mark active step as error
  const active = state.stepStates.indexOf('active');
  if (active !== -1) setStep(active, 'error', msg);
}

// ── Loading steps UI ───────────────────────────────────────────────────────
const STEP_LABELS = [
  'Fetching job description from URL',
  'Matching keywords against your resume',
  'Calculating ATS score and gaps',
  'Writing your cover letter',
];

function showLoadingSteps() {
  state.stepStates = ['waiting', 'waiting', 'waiting', 'waiting'];
  const panel = $('#loading-steps');
  panel.classList.add('visible');
  STEP_LABELS.forEach((label, i) => {
    const row = $(`#step-${i}`);
    $(`#step-icon-${i}`).className = 'step-icon waiting';
    $(`#step-icon-${i}`).textContent = '○';
    $(`#step-label-${i}`).textContent = label;
    const errEl = $(`#step-error-${i}`);
    if (errEl) errEl.textContent = '';
  });
}

function setStep(index, status, errorMsg = '') {
  state.stepStates[index] = status;
  const icon = $(`#step-icon-${index}`);
  if (!icon) return;
  icon.className = `step-icon ${status}`;
  icon.textContent = status === 'done' ? '✓' : status === 'error' ? '✕' : status === 'active' ? '●' : '○';
  const errEl = $(`#step-error-${index}`);
  if (errEl) errEl.textContent = errorMsg;
}

// ══════════════════════════════════════════════════════════════════════════
// RESULTS
// ══════════════════════════════════════════════════════════════════════════
function hideResults() {
  $('#results-panel').classList.remove('visible');
}

function renderResults(r, jobUrl) {
  const panel = $('#results-panel');

  // ── Red flags ──
  const rfBox = $('#red-flags-box');
  if (r.redFlags && r.redFlags.length > 0) {
    rfBox.style.display = 'block';
    const list = $('#red-flags-list');
    list.innerHTML = r.redFlags.map(f => `<li>${escHtml(f)}</li>`).join('');
  } else {
    rfBox.style.display = 'none';
  }

  // ── Score gauge ──
  const score = Math.max(0, Math.min(100, r.atsScore || 0));
  const gaugeColor = score >= 80 ? 'var(--success)' : score >= 60 ? 'var(--warning)' : 'var(--danger)';
  const radius = 48;
  const circ = 2 * Math.PI * radius;
  const offset = circ - (score / 100) * circ;

  const gaugeFill = $('#gauge-fill');
  gaugeFill.setAttribute('stroke', gaugeColor);
  gaugeFill.setAttribute('stroke-dasharray', circ);
  gaugeFill.setAttribute('stroke-dashoffset', circ); // start at 0
  setTimeout(() => gaugeFill.setAttribute('stroke-dashoffset', offset), 100);

  const gaugeScore = $('#gauge-score');
  gaugeScore.style.color = gaugeColor;
  animateNumber(gaugeScore, 0, score, 1000);

  // Job info
  $('#job-title-display').textContent = r.jobTitle || 'Unknown Role';
  $('#company-display').textContent = r.company || 'Unknown Company';

  // Verdict badge
  const verdictEl = $('#verdict-badge');
  const verdictMap = {
    strong_match: ['verdict-strong', 'Strong Match', '✓'],
    good_match:   ['verdict-good',   'Good Match',   '~'],
    weak_match:   ['verdict-weak',   'Needs Work',   '✕'],
  };
  const [cls, label, icon] = verdictMap[r.verdict] || verdictMap.weak_match;
  verdictEl.className = `verdict-badge ${cls}`;
  verdictEl.textContent = `${icon} ${label}`;

  // Summary
  $('#quick-summary').textContent = r.quickSummary || '';

  // Sub-scores (animated)
  animateBar('#subscore-fill-technical', r.technicalSkillScore, '#subscore-val-technical');
  animateBar('#subscore-fill-soft',      r.softSkillScore,      '#subscore-val-soft');
  animateBar('#subscore-fill-exp',       r.experienceScore,     '#subscore-val-exp');

  // ── Job metadata ──
  const metaMap = {
    jobType:      { 'full-time': 'Full-time', 'part-time': 'Part-time', 'contract': 'Contract', 'unknown': '' },
    remotePolicy: { 'remote': '🌐 Remote', 'hybrid': '🏠 Hybrid', 'onsite': '🏢 On-site', 'unknown': '' },
    seniorityLevel: { 'entry': 'Entry', 'mid': 'Mid', 'senior': 'Senior', 'lead': 'Lead', 'executive': 'Executive', 'unknown': '' },
  };
  const metaStrip = $('#job-meta-strip');
  metaStrip.innerHTML = '';
  [
    metaMap.jobType[r.jobType] || '',
    metaMap.remotePolicy[r.remotePolicy] || '',
    metaMap.seniorityLevel[r.seniorityLevel] ? `${metaMap.seniorityLevel[r.seniorityLevel]} Level` : '',
  ].filter(Boolean).forEach(text => {
    metaStrip.appendChild(el('span', { class: 'meta-badge' }, text));
  });

  // ── Keywords ──
  renderKeywords(r);

  // ── Suggestions ──
  renderSuggestions(r.suggestions || []);

  // ── Cover letter ──
  // Reset: hide output until user explicitly generates
  $('#cl-output').style.display = 'none';
  $('#cover-letter-textarea').value = '';
  state.regenCount = 0;
  updateRegenBtn();

  // Sync inline tone picker with saved setting
  const settings2 = storage.getSettings();
  const toneSelect = $('#cl-tone-select');
  if (toneSelect) toneSelect.value = settings2.coverLetterTone || 'professional';

  // Enable generate button
  $('#generate-cl-btn').disabled = false;
  $('#generate-cl-btn').textContent = 'Generate Cover Letter';

  // ── Save to tracker btn ──
  const saveBtn = $('#save-tracker-btn');
  saveBtn.textContent = 'Save to Tracker';
  saveBtn.disabled = false;
  saveBtn.onclick = () => saveToTracker(r, jobUrl);

  panel.classList.add('visible');
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function animateNumber(el, from, to, duration) {
  const start = performance.now();
  const raf = (t) => {
    const p = Math.min((t - start) / duration, 1);
    el.textContent = Math.round(from + (to - from) * easeOut(p));
    if (p < 1) requestAnimationFrame(raf);
  };
  requestAnimationFrame(raf);
}

function animateBar(selector, value, valSelector) {
  const v = Math.max(0, Math.min(100, value || 0));
  const fill = $(selector);
  const valEl = $(valSelector);
  if (fill) {
    fill.style.width = '0';
    const color = v >= 80 ? 'var(--success)' : v >= 60 ? 'var(--warning)' : 'var(--danger)';
    fill.style.background = color;
    setTimeout(() => { fill.style.width = `${v}%`; }, 200);
  }
  if (valEl) setTimeout(() => animateNumber(valEl, 0, v, 800), 200);
}

function easeOut(t) { return 1 - Math.pow(1 - t, 3); }

function renderKeywords(r) {
  const matched = r.matchedKeywords || [];
  const missing = r.missingKeywords || [];
  const nice = r.niceToHaveKeywords || [];

  renderChips('#chips-matched', matched, 'chip-green', false, matched.length);
  renderChips('#chips-missing', missing, 'chip-red', true, missing.length);
  renderChips('#chips-nice', nice, 'chip-gray', false, nice.length);

  $('#kw-matched-count').textContent = `Found (${matched.length})`;
  $('#kw-missing-count').textContent = `Missing (${missing.length})`;
  $('#kw-nice-count').textContent = `Nice to Have (${nice.length})`;
}

function renderChips(selector, keywords, chipClass, clickToCopy, count) {
  const container = $(selector);
  if (!container) return;
  container.innerHTML = '';
  keywords.forEach((kw, i) => {
    const chip = el('span', {
      class: `chip ${chipClass}`,
      style: `animation-delay: ${i * 50}ms`,
      title: clickToCopy ? 'Click to copy — add this to your resume' : '',
    }, kw);
    if (clickToCopy) {
      chip.style.cursor = 'pointer';
      chip.addEventListener('click', async () => {
        await copyToClipboard(kw).catch(() => {});
        chip.textContent = '✓ Copied!';
        setTimeout(() => { chip.textContent = kw; }, 2000);
      });
    }
    container.appendChild(chip);
  });
}

function renderSuggestions(suggestions) {
  const container = $('#suggestions-list');
  if (!container) return;
  container.innerHTML = '';
  const sorted = [...suggestions].sort((a, b) => {
    const p = { high: 0, medium: 1, low: 2 };
    return (p[a.priority] ?? 2) - (p[b.priority] ?? 2);
  }).slice(0, 6);

  sorted.forEach(s => {
    const card = el('div', { class: `suggestion-card ${s.priority || 'low'}` },
      el('div', { class: 'suggestion-header' },
        el('span', { class: 'section-badge' }, s.section || 'General'),
        el('span', { class: `priority-badge priority-${s.priority || 'low'}` }, s.priority || 'low'),
      ),
      el('p', { class: 'suggestion-issue' }, s.issue || ''),
      el('p', { class: 'suggestion-fix' }, s.fix || ''),
    );
    container.appendChild(card);
  });
}

function updateRegenBtn() {
  const btn = $('#regen-btn');
  const countEl = $('#regen-count');
  if (!btn) return;
  const maxRegen = 3;
  btn.disabled = state.regenCount >= maxRegen;
  if (state.regenCount >= maxRegen) {
    btn.textContent = 'Max regenerations reached';
  } else {
    btn.textContent = '↻ Regenerate';
  }
  countEl.textContent = state.regenCount > 0 ? `(${state.regenCount}/${maxRegen} regenerations used)` : '';
}

function initResults() {
  // ── Generate Cover Letter (primary action) ──
  $('#generate-cl-btn').addEventListener('click', () => generateCoverLetter());

  // Sync inline tone picker → saved settings
  $('#cl-tone-select').addEventListener('change', () => {
    const s = storage.getSettings();
    s.coverLetterTone = $('#cl-tone-select').value;
    storage.setSettings(s);
    // Also sync the settings-tab tone options
    $$('.tone-option').forEach(o => {
      const r = o.querySelector('input[type="radio"]');
      o.classList.toggle('selected', r.value === s.coverLetterTone);
      r.checked = r.value === s.coverLetterTone;
    });
  });

  // Copy cover letter
  $('#copy-cl-btn').addEventListener('click', async () => {
    const text = $('#cover-letter-textarea').value;
    try {
      await copyToClipboard(text);
      const btn = $('#copy-cl-btn');
      btn.textContent = '✓ Copied!';
      setTimeout(() => { btn.textContent = '📋 Copy'; }, 2000);
    } catch {
      toast('Could not copy. Please copy manually.', 'error');
    }
  });

  // Download cover letter as .txt
  $('#download-cl-btn').addEventListener('click', () => {
    const text = $('#cover-letter-textarea').value;
    if (!text.trim()) { toast('Nothing to download yet.', 'error'); return; }
    const name = $('#job-title-display').textContent || 'cover-letter';
    downloadFile(text, `${name.replace(/\s+/g,'-').toLowerCase()}-cover-letter.txt`, 'text/plain');
  });

  // Regenerate cover letter (different wording, same tone)
  $('#regen-btn').addEventListener('click', () => generateCoverLetter(true));
}

async function generateCoverLetter(isRegen = false) {
  if (isRegen && state.regenCount >= 3) return;

  const apiKey = storage.getApiKey();
  if (!apiKey) { toast('API key required. Add it in Settings.', 'error'); return; }
  if (!state.currentResult || !state.currentJobDescription) {
    toast('Run an analysis first.', 'error');
    return;
  }

  const tone = $('#cl-tone-select').value || 'professional';
  const profile = storage.getProfile();
  const resume = storage.getResume();
  const previousLetter = $('#cover-letter-textarea').value;
  const btn = isRegen ? $('#regen-btn') : $('#generate-cl-btn');
  const origText = btn.textContent;

  btn.disabled = true;
  btn.textContent = isRegen ? 'Regenerating…' : 'Generating…';

  try {
    let letter;
    if (!isRegen && !previousLetter) {
      // First generation — use the analysis prompt's cover letter or generate fresh
      if (state.currentResult.coverLetter && state.regenCount === 0) {
        // Re-generate with possibly new tone via regenerate API
        letter = await regenerateCoverLetter(
          apiKey, state.currentJobDescription, resume, profile,
          'Write a completely new cover letter.', tone, 1
        );
      } else {
        letter = await regenerateCoverLetter(
          apiKey, state.currentJobDescription, resume, profile,
          'Write a completely new cover letter.', tone, 1
        );
      }
    } else {
      state.regenCount++;
      letter = await regenerateCoverLetter(
        apiKey, state.currentJobDescription, resume, profile,
        previousLetter, tone, state.regenCount
      );
    }

    $('#cover-letter-textarea').value = letter;
    if (state.currentResult) state.currentResult.coverLetter = letter;

    // Show the output section
    $('#cl-output').style.display = 'block';

    // Check for missing name
    const p = storage.getProfile();
    if (!p.name && letter.includes('[Your Name]')) {
      toast("Add your name in Profile to personalize the letter.", 'info', 5000);
    }

    toast(isRegen ? 'Cover letter regenerated!' : 'Cover letter generated!', 'success');
  } catch (e) {
    if (isRegen) state.regenCount--;
    handleApiError(e);
  } finally {
    btn.disabled = false;
    btn.textContent = origText;
    updateRegenBtn();
  }
}

function saveToTracker(result, jobUrl) {
  let tracker = storage.getTracker();
  if (tracker.length >= 200) {
    toast('Tracker is full (200 jobs). Please delete some entries.', 'error', 5000);
    return;
  }
  const existing = tracker.find(j => j.jobUrl === jobUrl);
  if (existing) {
    showModal({
      title: 'Job Already Saved',
      body: `You've already saved <strong>${escHtml(existing.jobTitle)}</strong> at <strong>${escHtml(existing.company)}</strong>. Update it with the new analysis?`,
      confirmLabel: 'Update',
      onConfirm: () => {
        const idx = tracker.indexOf(existing);
        tracker[idx] = { ...existing, ...buildTrackedJob(result, jobUrl), id: existing.id, applicationStatus: existing.applicationStatus, notes: existing.notes };
        storage.setTracker(tracker);
        toast('Saved job updated.', 'success');
      },
    });
    return;
  }
  tracker.push(buildTrackedJob(result, jobUrl));
  storage.setTracker(tracker);
  state.trackerData = tracker;
  const btn = $('#save-tracker-btn');
  btn.textContent = 'Saved ✓';
  btn.disabled = true;
  setTimeout(() => { btn.textContent = 'Save to Tracker'; btn.disabled = false; }, 2000);
  toast('Job saved to tracker!', 'success');
}

function buildTrackedJob(result, jobUrl) {
  return {
    id: generateUUID(),
    jobTitle: result.jobTitle || 'Unknown Role',
    company: result.company || 'Unknown Company',
    jobUrl: jobUrl || '',
    atsScore: result.atsScore || 0,
    verdict: result.verdict || 'weak_match',
    matchedKeywords: result.matchedKeywords || [],
    missingKeywords: result.missingKeywords || [],
    dateAnalyzed: new Date().toISOString(),
    applicationStatus: 'Not Applied',
    notes: '',
    coverLetter: result.coverLetter || '',
    redFlags: result.redFlags || [],
    jobType: result.jobType || 'unknown',
    remotePolicy: result.remotePolicy || 'unknown',
    seniorityLevel: result.seniorityLevel || 'unknown',
  };
}

// ══════════════════════════════════════════════════════════════════════════
// TRACKER TAB
// ══════════════════════════════════════════════════════════════════════════
const STATUS_LIST = ['Not Applied', 'Applied', 'Phone Screen', 'Interview', 'Offer', 'Rejected', 'Withdrawn'];
const STATUS_CLASS = {
  'Not Applied': 'status-not-applied', 'Applied': 'status-applied',
  'Phone Screen': 'status-phone-screen', 'Interview': 'status-interview',
  'Offer': 'status-offer', 'Rejected': 'status-rejected', 'Withdrawn': 'status-withdrawn',
};

function initTracker() {
  $('#tracker-search').addEventListener('input', debounce(() => {
    state.trackerFilter.search = $('#tracker-search').value.toLowerCase();
    renderTracker();
  }, 300));

  $('#tracker-status-filter').addEventListener('change', () => {
    state.trackerFilter.status = $('#tracker-status-filter').value;
    renderTracker();
  });

  $('#tracker-export-csv').addEventListener('click', () => {
    const data = storage.getTracker();
    if (data.length === 0) { toast('No jobs to export.', 'info'); return; }
    exportToCSV(data);
  });
}

function renderTracker() {
  const tracker = storage.getTracker();
  state.trackerData = tracker;

  let filtered = tracker;
  if (state.trackerFilter.status) filtered = filtered.filter(j => j.applicationStatus === state.trackerFilter.status);
  if (state.trackerFilter.search) {
    const q = state.trackerFilter.search;
    filtered = filtered.filter(j => (j.company || '').toLowerCase().includes(q) || (j.jobTitle || '').toLowerCase().includes(q));
  }

  // Sort
  const { col, asc } = state.trackerSort;
  filtered = [...filtered].sort((a, b) => {
    let av = a[col], bv = b[col];
    if (col === 'atsScore') { av = Number(av); bv = Number(bv); }
    if (av < bv) return asc ? -1 : 1;
    if (av > bv) return asc ? 1 : -1;
    return 0;
  });

  const tbody = $('#tracker-tbody');
  tbody.innerHTML = '';

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="tracker-empty"><p>${tracker.length === 0 ? 'No saved jobs yet. Analyze a job and click "Save to Tracker".' : 'No jobs match your filter.'}</p></td></tr>`;
    return;
  }

  filtered.forEach(job => {
    const scoreClass = job.atsScore >= 80 ? 'score-high' : job.atsScore >= 60 ? 'score-medium' : 'score-low';
    const row = document.createElement('tr');
    row.dataset.id = job.id;
    row.innerHTML = `
      <td><strong>${escHtml(job.company)}</strong></td>
      <td>${escHtml(job.jobTitle)}</td>
      <td><span class="score-pill ${scoreClass}">${job.atsScore}</span></td>
      <td><span class="status-pill ${STATUS_CLASS[job.applicationStatus] || 'status-not-applied'}">${escHtml(job.applicationStatus)}</span></td>
      <td>${formatDate(job.dateAnalyzed)}</td>
      <td>
        <button class="btn btn-ghost btn-sm expand-btn" title="View details">▼</button>
        <button class="btn btn-ghost btn-sm delete-btn" title="Delete" style="color:var(--danger)">✕</button>
      </td>
    `;

    const detailRow = document.createElement('tr');
    detailRow.className = 'tracker-row-detail';
    detailRow.dataset.id = `detail-${job.id}`;
    detailRow.innerHTML = `
      <td colspan="6">
        <div class="tracker-detail-inner">
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
            <label style="margin:0;text-transform:none;font-weight:500;font-size:13px">Status:</label>
            <select class="status-select" style="width:auto;padding:5px 10px">
              ${STATUS_LIST.map(s => `<option ${s === job.applicationStatus ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
            ${job.jobUrl ? `<a href="${escHtml(job.jobUrl)}" target="_blank" class="btn btn-secondary btn-sm">↗ View Job</a>` : ''}
            <button class="btn btn-secondary btn-sm reanalyze-btn">↺ Re-analyze</button>
          </div>
          <div>
            <label style="text-transform:none;font-weight:500;font-size:13px;margin-bottom:4px;display:block">Notes</label>
            <textarea class="tracker-notes" placeholder="Add notes about this application…" maxlength="2000">${escHtml(job.notes || '')}</textarea>
            <div style="text-align:right;font-size:11px;color:var(--text-subtle)">${(job.notes || '').length} / 2000</div>
          </div>
          <div style="display:flex;gap:8px">
            <button class="btn btn-primary btn-sm save-detail-btn">Save Notes & Status</button>
          </div>
        </div>
      </td>
    `;

    // Expand/collapse
    row.querySelector('.expand-btn').addEventListener('click', () => {
      const isOpen = detailRow.classList.contains('open');
      $$('.tracker-row-detail.open').forEach(r => r.classList.remove('open'));
      if (!isOpen) detailRow.classList.add('open');
    });

    // Delete
    row.querySelector('.delete-btn').addEventListener('click', () => {
      showModal({
        title: 'Delete Job?',
        body: `Remove <strong>${escHtml(job.jobTitle)}</strong> at <strong>${escHtml(job.company)}</strong> from your tracker?`,
        confirmLabel: 'Delete',
        confirmClass: 'btn-danger',
        onConfirm: () => {
          let t = storage.getTracker().filter(j => j.id !== job.id);
          storage.setTracker(t);
          toast('Job removed from tracker.', 'success');
          renderTracker();
        },
      });
    });

    // Status change
    detailRow.querySelector('.status-select').addEventListener('change', (e) => {
      updateTrackerJob(job.id, { applicationStatus: e.target.value });
    });

    // Notes char count
    const notesTA = detailRow.querySelector('.tracker-notes');
    notesTA.addEventListener('input', () => {
      detailRow.querySelector('div[style*="text-align:right"]').textContent = `${notesTA.value.length} / 2000`;
    });

    // Save notes & status
    detailRow.querySelector('.save-detail-btn').addEventListener('click', () => {
      const status = detailRow.querySelector('.status-select').value;
      const notes = notesTA.value;
      updateTrackerJob(job.id, { applicationStatus: status, notes });
      toast('Saved!', 'success');
      renderTracker();
    });

    // Re-analyze
    detailRow.querySelector('.reanalyze-btn').addEventListener('click', () => {
      if (job.jobUrl) {
        switchTab('analyze');
        $('#job-url-input').value = job.jobUrl;
        setTimeout(() => startAnalysis(), 100);
      } else {
        toast('No URL saved for this job. Use the Analyze tab.', 'info');
      }
    });

    tbody.appendChild(row);
    tbody.appendChild(detailRow);
  });

  // Sort headers
  $$('.tracker-table th[data-col]').forEach(th => {
    th.onclick = () => {
      const col = th.dataset.col;
      if (state.trackerSort.col === col) state.trackerSort.asc = !state.trackerSort.asc;
      else { state.trackerSort.col = col; state.trackerSort.asc = true; }
      $$('.tracker-table th').forEach(h => h.classList.remove('sorted'));
      th.classList.add('sorted');
      th.querySelector('.sort-arrow').textContent = state.trackerSort.asc ? '▲' : '▼';
      renderTracker();
    };
  });
}

function updateTrackerJob(id, updates) {
  let tracker = storage.getTracker();
  const idx = tracker.findIndex(j => j.id === id);
  if (idx !== -1) { tracker[idx] = { ...tracker[idx], ...updates }; storage.setTracker(tracker); }
}

// ══════════════════════════════════════════════════════════════════════════
// SETTINGS TAB
// ══════════════════════════════════════════════════════════════════════════
function initSettings() {
  // API Key
  const keyInput = $('#api-key-input');
  const savedKey = storage.getApiKey();
  let keyIsmasked = false;

  function maskKeyDisplay() {
    if (savedKey || storage.getApiKey()) {
      const k = storage.getApiKey();
      keyInput.value = k.length > 4 ? '••••••••••••••••' + k.slice(-4) : '••••';
      keyIsmasked = true;
    }
  }
  maskKeyDisplay();

  // Clear mask when user starts typing
  keyInput.addEventListener('focus', () => {
    if (keyIsmasked) {
      keyInput.value = '';
      keyIsmasked = false;
    }
  });
  // Restore mask if user clicks away without changing
  keyInput.addEventListener('blur', () => {
    if (!keyInput.value.trim() && storage.getApiKey()) {
      maskKeyDisplay();
    }
  });

  $('#save-key-btn').addEventListener('click', () => {
    const val = keyInput.value.trim();
    if (!val || keyIsmasked) {
      toast('Please enter your API key first.', 'error');
      return;
    }
    if (!val.startsWith('sk-')) {
      toast('API key should start with "sk-". Check your key.', 'error');
      return;
    }
    storage.setApiKey(val);
    maskKeyDisplay();
    toast('API key saved.', 'success');
    $('#key-status').textContent = '';
  });

  $('#test-key-btn').addEventListener('click', async () => {
    const raw = storage.getApiKey();
    if (!raw) { toast('No API key saved.', 'error'); return; }
    const statusEl = $('#key-status');
    statusEl.textContent = 'Testing…';
    statusEl.className = 'key-status';
    try {
      await testApiKey(raw);
      statusEl.textContent = '✓ API key is valid';
      statusEl.className = 'key-status ok';
    } catch (e) {
      statusEl.textContent = '✕ Invalid key or API error';
      statusEl.className = 'key-status bad';
    }
  });

  $('#clear-key-btn').addEventListener('click', () => {
    showModal({
      title: 'Clear API Key?',
      body: 'Your API key will be removed from localStorage.',
      confirmLabel: 'Clear',
      confirmClass: 'btn-danger',
      onConfirm: () => {
        storage.setApiKey('');
        keyInput.value = '';
        $('#key-status').textContent = '';
        toast('API key cleared.', 'success');
      },
    });
  });

  // Tone selection
  const settings = storage.getSettings();
  $$('.tone-option').forEach(opt => {
    const radio = opt.querySelector('input[type="radio"]');
    if (radio.value === settings.coverLetterTone) opt.classList.add('selected');
    opt.addEventListener('click', () => {
      $$('.tone-option').forEach(o => o.classList.remove('selected'));
      opt.classList.add('selected');
      radio.checked = true;
      const s = storage.getSettings();
      s.coverLetterTone = radio.value;
      storage.setSettings(s);
      // Sync inline tone picker in results
      const inlineSel = $('#cl-tone-select');
      if (inlineSel) inlineSel.value = radio.value;
      toast('Tone preference saved.', 'success');
    });
  });

  // Default tab
  const defaultTabSel = $('#setting-default-tab');
  defaultTabSel.value = settings.defaultTab || 'profile';
  defaultTabSel.addEventListener('change', () => {
    const s = storage.getSettings();
    s.defaultTab = defaultTabSel.value;
    storage.setSettings(s);
  });

  // Show tips
  const showTipsChk = $('#setting-show-tips');
  showTipsChk.checked = settings.showTips !== false;
  showTipsChk.addEventListener('change', () => {
    const s = storage.getSettings();
    s.showTips = showTipsChk.checked;
    storage.setSettings(s);
    $$('.tip-box').forEach(t => t.style.display = showTipsChk.checked ? '' : 'none');
  });

  // Export JSON
  $('#export-json-btn').addEventListener('click', () => {
    const data = {
      resume: storage.getResume(),
      profile: storage.getProfile(),
      tracker: storage.getTracker(),
      settings: storage.getSettings(),
    };
    exportToJSON(data);
    toast('Backup exported!', 'success');
  });

  // Import JSON
  $('#import-json-btn').addEventListener('click', () => $('#import-json-file').click());
  $('#import-json-file').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (data.resume) storage.setResume(data.resume);
        if (data.profile) storage.setProfile(data.profile);
        if (data.tracker) storage.setTracker(data.tracker);
        if (data.settings) storage.setSettings(data.settings);
        toast('Backup imported! Reload to see all changes.', 'success', 5000);
      } catch {
        toast('Invalid backup file.', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  // Reset all data
  $('#reset-all-btn').addEventListener('click', () => {
    showModal({
      title: 'Reset All Data?',
      body: 'This will permanently delete ALL your data: resume, profile, tracker, and settings. This cannot be undone.',
      confirmLabel: 'Delete Everything',
      confirmClass: 'btn-danger',
      requireTyped: 'DELETE',
      onConfirm: () => {
        storage.clearAll();
        toast('All data deleted. Reloading…', 'success');
        setTimeout(() => location.reload(), 1500);
      },
    });
  });

  // App version
  const versionEl = $('#app-version');
  if (versionEl) versionEl.textContent = 'mujhehirekaro.ai v1.0';
}

// ── Helpers ────────────────────────────────────────────────────────────────
function escHtml(str) {
  return String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ══════════════════════════════════════════════════════════════════════════
// FIRST-RUN DISCLOSURE
// ══════════════════════════════════════════════════════════════════════════
function checkFirstRun() {
  if (!localStorage.getItem('jk:seen-disclosure')) {
    showModal({
      title: 'Welcome to mujhehirekaro.ai 👋',
      body: `<p style="margin-bottom:10px">mujhehirekaro.ai uses the Anthropic Claude API to analyze job postings against your resume.</p>
<p style="margin-bottom:10px"><strong>Your resume and profile details are sent to Anthropic's API for analysis.</strong> No data is stored on any server — everything lives in your browser.</p>
<p>⚠️ Your API key is stored locally. <strong>Do not use mujhehirekaro.ai on a shared or public computer.</strong></p>`,
      confirmLabel: 'Got it, let\'s go!',
      onConfirm: () => localStorage.setItem('jk:seen-disclosure', '1'),
    });
  }
}

// ══════════════════════════════════════════════════════════════════════════
// BOOT
// ══════════════════════════════════════════════════════════════════════════
function init() {
  // Tab navigation
  $$('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Keyboard nav
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key >= '1' && e.key <= '4') {
      e.preventDefault();
      const tabs = ['profile', 'analyze', 'tracker', 'settings'];
      switchTab(tabs[parseInt(e.key) - 1]);
    }
  });

  // Online/offline
  window.addEventListener('online', updateOnlineStatus);
  window.addEventListener('offline', updateOnlineStatus);
  updateOnlineStatus();

  // Init all tabs
  initProfile();
  initAnalyze();
  initResults();
  initTracker();
  initSettings();

  // Start on default tab
  const settings = storage.getSettings();
  const startTab = settings.defaultTab || 'profile';
  switchTab(startTab);

  // First-run
  checkFirstRun();

  // Tips visibility
  if (settings.showTips === false) {
    $$('.tip-box').forEach(t => t.style.display = 'none');
  }
}

document.addEventListener('DOMContentLoaded', init);
