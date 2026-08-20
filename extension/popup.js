const DEFAULT_BACKEND = 'http://localhost:8080';
const $ = (id) => document.getElementById(id);

function setStatus(text, kind) {
  const el = $('status');
  el.textContent = text;
  el.className = kind || '';
}

// Load the saved backend URL and API token into the fields.
chrome.storage.sync.get(['backendUrl', 'apiToken']).then(({ backendUrl, apiToken }) => {
  $('backendUrl').value = backendUrl || DEFAULT_BACKEND;
  $('apiToken').value = apiToken || '';
});

// Keep the right-click category submenu fresh whenever the popup is opened.
chrome.runtime.sendMessage({ type: 'refreshMenus' }).catch(() => {});

$('saveSettings').addEventListener('click', async () => {
  const backendUrl = $('backendUrl').value.trim() || DEFAULT_BACKEND;
  const apiToken = $('apiToken').value.trim();
  await chrome.storage.sync.set({ backendUrl, apiToken });
  setStatus('Settings saved.', 'ok');
  // Refresh menus now that the token may have changed (categories are per-user).
  chrome.runtime.sendMessage({ type: 'refreshMenus' }).catch(() => {});
});

async function saveCurrentTab(favorite) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url) {
    setStatus('No active tab to save.', 'err');
    return;
  }
  setStatus('Saving…');
  const payload = { url: tab.url, title: tab.title || '', favorite };
  const res = await chrome.runtime.sendMessage({ type: 'saveLink', payload });
  if (res && res.ok) {
    setStatus('Saved ✓', 'ok');
  } else {
    setStatus('Save failed — is the server running?', 'err');
  }
}

$('saveTab').addEventListener('click', () => saveCurrentTab(false));
$('saveTabFav').addEventListener('click', () => saveCurrentTab(true));
