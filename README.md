MyClipboard — Chrome Extension

A lightweight Chrome extension for managing, saving, and quickly accessing clipboard items directly from your browser.

Features

• Clipboard History: Automatically captures and stores copied text snippets for quick reuse.
• One-Click Copy: Click any saved item in the popup to copy it back to your clipboard.
• Persistent Storage: Saves clipboard items locally using Chrome's storage API so your snippets remain available across sessions.
• Quick Search & Management: Filter through saved entries or delete items you no longer need.

Project Structure

Show Code
Download diagram SVG

Installation


Option 1: Manual Installation (Developer Mode)

1. Clone or download this repository to your local machine.
2. Open Google Chrome and navigate to chrome://extensions.
3. Enable Developer mode using the toggle in the top-right corner.
4. Click Load unpacked and select the root folder containing manifest.json.
5. Pin the extension to your Chrome toolbar for quick access.

Option 2: Launch via Windows Batch Script

You can use a .bat file to close running Chrome instances and launch the browser with the unpacked extension pre-loaded for testing:
batch
@echo off
taskkill /F /IM chrome.exe >nul 2>&1
set "EXT_PATH=%~dp0"
start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --load-extension="%EXT_PATH%"
Use code with caution.
Note: Save this script inside the extension's root folder as launch.bat. Because %~dp0 resolves to the folder containing the batch file, you do not need to hardcode the directory path. Loading via --load-extension applies only to that browser session.

Usage

1. Click the MyClipboard icon in the Chrome toolbar to open the popup.
2. Copy text on any webpage—it will appear in your clipboard list.
3. Click an entry to copy it back to your system clipboard.
4. Use the delete button next to an entry (or clear all) to manage your saved items.

Permissions

• clipboardRead / clipboardWrite — Read from and write text to the system clipboard.
• storage — Persist saved clipboard history locally in Chrome.

Contributing

1. Fork the repository.
2. Create a new feature branch (git checkout -b feature/your-feature).
3. Commit your changes (git commit -m "Add your feature").
4. Push to the branch (git push origin feature/your-feature).
5. Open a Pull Request.
