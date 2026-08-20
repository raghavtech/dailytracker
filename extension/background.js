// Service worker: registers the right-click menu items and saves links to the
// DailyTracker backend. A host permission for localhost lets these cross-origin
// POSTs through without any server-side CORS change.

const DEFAULT_BACKEND = 'http://localhost:8080';

// Menu id prefixes so the click handler can tell what was chosen.
const ID_ROOT = 'dt-root';
const ID_SAVE = 'dt-save';        // save with no category
const ID_FAV = 'dt-fav';          // save as favorite, no category
const ID_SEP = 'dt-sep';
const ID_CAT_PREFIX = 'dt-cat:';  // followed by encodeURIComponent(category)

async function getBackendUrl() {
  const { backendUrl } = await chrome.storage.sync.get('backendUrl');
  return (backendUrl || DEFAULT_BACKEND).replace(/\/+$/, '');
}

async function getApiToken() {
  const { apiToken } = await chrome.storage.sync.get('apiToken');
  return apiToken || '';
}

// Auth header for the user whose token is configured in the popup.
async function authHeaders(extra) {
  const token = await getApiToken();
  const headers = Object.assign({}, extra || {});
  if (token) headers['X-DT-Token'] = token;
  return headers;
}

async function fetchCategories() {
  try {
    const base = await getBackendUrl();
    const res = await fetch(base + '/api/articles/categories', {
      headers: await authHeaders()
    });
    if (!res.ok) return [];
    const cats = await res.json();
    return Array.isArray(cats) ? cats.filter(c => typeof c === 'string' && c.trim()) : [];
  } catch (err) {
    console.error('DailyTracker: could not load categories:', err);
    return [];
  }
}

// (Re)build the context menu from the current set of available categories.
// Serialized so overlapping triggers (install + startup + refresh) don't race.
let rebuildChain = Promise.resolve();
function rebuildMenus() {
  rebuildChain = rebuildChain.then(buildMenus).catch(err =>
    console.error('DailyTracker: menu rebuild failed:', err));
  return rebuildChain;
}

async function buildMenus() {
  await chrome.contextMenus.removeAll();
  const cats = await fetchCategories();
  const contexts = ['page', 'link'];

  chrome.contextMenus.create({ id: ID_ROOT, title: 'Save to DailyTracker', contexts });
  chrome.contextMenus.create({ id: ID_SAVE, parentId: ID_ROOT, title: 'Save (no category)', contexts });
  chrome.contextMenus.create({ id: ID_FAV, parentId: ID_ROOT, title: 'Save as ★ favorite', contexts });

  if (cats.length) {
    chrome.contextMenus.create({ id: ID_SEP, parentId: ID_ROOT, type: 'separator', contexts });
    for (const c of cats) {
      chrome.contextMenus.create({
        id: ID_CAT_PREFIX + encodeURIComponent(c),
        parentId: ID_ROOT,
        title: c,
        contexts
      });
    }
  }
}

// Rebuild on install/update, on browser startup, and whenever the worker spins up
// (top-level call) so the category list stays reasonably fresh.
chrome.runtime.onInstalled.addListener(rebuildMenus);
chrome.runtime.onStartup.addListener(rebuildMenus);
rebuildMenus();

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const id = info.menuItemId;
  let category = '';
  let favorite = false;

  if (id === ID_FAV) {
    favorite = true;
  } else if (typeof id === 'string' && id.startsWith(ID_CAT_PREFIX)) {
    category = decodeURIComponent(id.slice(ID_CAT_PREFIX.length));
  } else if (id !== ID_SAVE) {
    return; // not one of ours
  }

  let url;
  let title = '';
  if (info.linkUrl) {
    // Saving a specific link target: the backend derives a title from its host.
    url = info.linkUrl;
  } else {
    // Saving the current page: use the tab's real title (e.g. a YouTube video).
    url = tab && tab.url;
    title = (tab && tab.title) || '';
  }

  if (!url) {
    flashBadge('!', '#c0392b');
    return;
  }
  await saveLink({ url, title, favorite, category });
});

async function saveLink({ url, title, favorite, category }) {
  const base = await getBackendUrl();
  const payload = {
    url,
    title: title || '',                          // blank => backend derives from URL host
    favorite: !!favorite,
    category: category || '',                    // blank => uncategorized
    readDate: new Date().toISOString().slice(0, 10)
  };
  try {
    const res = await fetch(base + '/api/articles', {
      method: 'POST',
      headers: await authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    if (res.status === 401) {
      // No/invalid token — the user needs to set their API token in the popup.
      flashBadge('🔑', '#c0392b');
      console.error('DailyTracker save failed: not authenticated. Set your API token in the extension popup.');
      return false;
    }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    flashBadge('✓', '#27ae60');           // green check
    return true;
  } catch (err) {
    flashBadge('!', '#c0392b');                 // red bang
    console.error('DailyTracker save failed:', err);
    return false;
  }
}

// Brief visual confirmation on the toolbar icon.
function flashBadge(text, color) {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
  setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2500);
}

// Let the popup reuse the same save logic, and refresh menus on demand.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === 'saveLink') {
    saveLink(msg.payload).then(ok => sendResponse({ ok }));
    return true; // keep the message channel open for the async response
  }
  if (msg && msg.type === 'refreshMenus') {
    rebuildMenus().then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});
