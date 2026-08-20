# DailyTracker — Save Link (browser extension)

Right-click any page or link and save it straight into your DailyTracker
**Bookmarks** list. Also adds a toolbar button to save the current tab.

## What it does

- **Right-click a page → "Save this page to DailyTracker"** — saves the page URL
  with its real title (e.g. a YouTube video's title).
- **Right-click a page → "Save this page as ★ favorite"** — same, but starred.
- **Right-click a link → "Save link to DailyTracker"** — saves that link's target
  (the app derives a readable title from the URL).
- **Toolbar button** — save the current tab, optionally as a favorite, and set the
  backend URL.

A green ✓ (or red !) badge flashes on the toolbar icon to confirm each save.

## Install (Chrome / Edge / Brave — one time)

1. Make sure the DailyTracker server is running (`http://localhost:8080`).
2. Open `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`).
3. Turn on **Developer mode** (top-right).
4. Click **Load unpacked** and select this `extension/` folder.
5. The "Save to DailyTracker" icon appears in the toolbar. Pin it if you like.

That's it — right-click any page to save.

## Install (Firefox)

Firefox uses the same code but loads temporary add-ons differently:

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `extension/manifest.json`.

Note: Firefox unloads temporary add-ons when it restarts, so you'll re-load it
each session (or package it for permanent install).

## Configuration

The extension talks to `http://localhost:8080` by default. To point it elsewhere
(e.g. a hosted instance), open the toolbar popup, change **Backend URL**, and click
**Save settings**. If you change it to a non-localhost host, also add that host to
`host_permissions` in `manifest.json` and reload the extension.

## Requirements & limits

- The DailyTracker **server must be running** when you save, or the save fails
  (you'll see a red ! badge).
- Saves go to your local machine only.
- The `host_permissions` entry for localhost is what lets the extension POST to the
  API without any server-side CORS change.

## Files

| File            | Purpose                                            |
|-----------------|----------------------------------------------------|
| `manifest.json` | Extension definition, permissions, host access     |
| `background.js` | Registers context menus; POSTs saves to the API    |
| `popup.html/js` | Toolbar popup: save current tab, set backend URL   |
