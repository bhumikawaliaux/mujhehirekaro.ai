// JobKit utility functions

export function isValidUrl(str) {
  try {
    const url = new URL(str.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function stripTrackingParams(urlStr) {
  try {
    const url = new URL(urlStr);
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'ref', 'source', 'referrer', 'trk'].forEach(p => url.searchParams.delete(p));
    return url.toString();
  } catch {
    return urlStr;
  }
}

export function isLinkedInUrl(url) {
  return url.toLowerCase().includes('linkedin.com');
}

export function truncateWords(text, maxWords) {
  const words = text.trim().split(/\s+/);
  if (words.length <= maxWords) return text;
  return words.slice(0, maxWords).join(' ');
}

export function truncateChars(text, maxChars) {
  if (text.length <= maxChars) return text;
  return text.substring(0, maxChars);
}

export function generateUUID() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

export function formatDate(isoString) {
  try {
    return new Date(isoString).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return isoString;
  }
}

export function exportToCSV(trackerData) {
  const headers = ['Company', 'Role', 'ATS Score', 'Status', 'URL', 'Date Analyzed', 'Notes'];
  const escape = (v) => `"${String(v || '').replace(/"/g, '""')}"`;
  const rows = trackerData.map(job => [
    escape(job.company),
    escape(job.jobTitle),
    job.atsScore,
    escape(job.applicationStatus),
    escape(job.jobUrl),
    escape(formatDate(job.dateAnalyzed)),
    escape(job.notes),
  ].join(','));
  downloadFile([headers.join(','), ...rows].join('\n'), 'jobkit-tracker.csv', 'text/csv');
}

export function exportToJSON(data) {
  downloadFile(JSON.stringify(data, null, 2), 'jobkit-backup.json', 'application/json');
}

export function downloadFile(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

export async function copyToClipboard(text) {
  return navigator.clipboard.writeText(text);
}

export function debounce(fn, delay) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

export function sanitizeText(text) {
  // Strip common prompt injection patterns from fetched external content
  return text
    .replace(/ignore previous instructions/gi, '[removed]')
    .replace(/system:/gi, '[removed]')
    .replace(/assistant:/gi, '[removed]');
}
