// JobKit localStorage utilities
const KEYS = {
  resume: 'jk:resume',
  profile: 'jk:profile',
  tracker: 'jk:tracker',
  history: 'jk:history',
  apiKey: 'jk:apiKey',
  settings: 'jk:settings',
};

function get(key) {
  try {
    const val = localStorage.getItem(key);
    return val ? JSON.parse(val) : null;
  } catch {
    return null;
  }
}

function getString(key) {
  return localStorage.getItem(key) || '';
}

function set(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    if (e.name === 'QuotaExceededError') throw e;
    return false;
  }
}

function setString(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    if (e.name === 'QuotaExceededError') throw e;
    return false;
  }
}

export const storage = {
  getResume: () => getString(KEYS.resume),
  setResume: (text) => setString(KEYS.resume, text),

  getProfile: () => get(KEYS.profile) || {},
  setProfile: (data) => set(KEYS.profile, data),

  getTracker: () => get(KEYS.tracker) || [],
  setTracker: (data) => set(KEYS.tracker, data),

  getHistory: () => get(KEYS.history) || [],
  setHistory: (urls) => set(KEYS.history, urls),

  getApiKey: () => getString(KEYS.apiKey),
  setApiKey: (key) => setString(KEYS.apiKey, key),

  getSettings: () => get(KEYS.settings) || {
    theme: 'light',
    defaultTab: 'profile',
    showTips: true,
    coverLetterTone: 'professional',
  },
  setSettings: (s) => set(KEYS.settings, s),

  clearAll: () => Object.values(KEYS).forEach(k => localStorage.removeItem(k)),
};
