<div align="center">

English | [简体中文](README.zh-CN.md)

# BrowserSpace - Your browser workspace, always by your side

**Turn scattered tabs into well-organized productivity workspaces.**  
Deep Chrome Tab Groups Integration · Smart Hibernation & 1-Click Restore · Pinned Favorites · Local Dev Server Integration

[![Manifest V3](https://img.shields.io/badge/Chrome%20Extension-Manifest%20V3-blue?logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Install-4285F4?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/gpoahokcbbpjnbmggoblbnpoflalambn)
[![Chrome 116+](https://img.shields.io/badge/Chrome-116%2B-success?logo=googlechrome&logoColor=white)](https://www.google.com/chrome/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey)](#-quick-start)

<br/>

<img src="docs/images/en/00-hero-workspace.jpg" alt="BrowserSpace - Your Browser Workspace" width="800" />

<p><em>A Chrome Side Panel workspace manager built for knowledge workers, power browser users, and full-stack developers.</em></p>

</div>

---

## 💡 Why BrowserSpace?

In modern web-based work and software development, browser tabs quickly explode into the hundreds: cluttered windows, heavy memory consumption, endless searching for a single page, and painful context switching across projects.

Chrome's built-in Tab Groups help, but closing a group loses your context, and you can't keep key project links permanently pinned. **BrowserSpace uses Chrome's native Side Panel to give every project its own dedicated workspace context:**

* ⚡ **Native Two-Way Sync**: Sidebar workspaces sync in real time with Chrome's native Tab Groups—renaming, recoloring, and reordering stay automatically in sync without changing your existing workflow.
* 🍃 **Smart Hibernation & 1-Click Restore**: Close entire groups for inactive projects to free up valuable RAM; BrowserSpace preserves page snapshots and ordering in the sidebar so you can restore them in seconds.
* 📌 **Pinned Favorite Entries**: Keep project boards, specs, and design files pinned at the top of each workspace—even if tabs are closed, your essential links never disappear.
* 🔍 **Global Instant Search**: Search across all open tabs, favorite pages, hibernated snapshots, and browser history from a single search bar.
* 🛠️ **Local Dev App Integration (Optional)**: Bind and monitor local development servers (e.g., Vite, FastAPI, Next.js) directly inside your workspace, and launch preview pages alongside your service.
* 🔒 **100% Local-First & Privacy-Focused**: All workspace configurations and snapshots are stored locally on your device (`chrome.storage`), with zero cloud uploads and zero privacy leaks.

---

## 📸 Feature Overview

### 1. Tab View & Multi-Workspace Switching

Switch rapidly between contexts using tabbed workspaces, with color-coded workspace tabs clearly displayed at the top. Switch workspaces in a single view while keeping your current browsing context—ideal for frequent switching. Each workspace separates **pinned favorite apps** from the **current page list** for effortless navigation.

<div align="center">
  <img src="docs/images/en/01-tab-view.jpg" alt="Tab View" width="800" />
</div>

* **One-Click Workspace Switching**: Intuitive top tab bar with color badges to glide between projects seamlessly.
* **Flexible Page Adding**: Add the current tab directly, batch-select from open tabs, or enter a URL manually.
* **Drag-and-Drop Organization**: Reorder page items directly or drag them across workspaces to categorize.

---

### 2. List View & Grouped Organization

Expand workspace groups vertically for focused organizing and multi-project overview. View all workspaces in one vertical list with clean expand and collapse controls.

<div align="center">
  <img src="docs/images/en/02-list-view.jpg" alt="List View" width="800" />
</div>

* **View All Workspaces Vertically**: Expand or collapse specific project groups when juggling multiple workstreams without constant tab switching.
* **Instant View Toggle**: Click the view button at the bottom to switch seamlessly between **Tab View** and **List View**.

---

### 3. Instant Search & Quick Launch

Search across workspace pages and browser history without leaving your current webpage. Type a keyword at the bottom of the sidebar to surface matching items immediately:

<div align="center">
  <img src="docs/images/en/03-instant-search.jpg" alt="Instant Search" width="800" />
</div>

* **Multi-Source Fuzzy Search**: Simultaneously searches open tabs across all workspaces, favorite entries, hibernated snapshots, and browsing history in your current Chrome profile.
* **Jump Straight There**: Click any result to focus the corresponding tab or workspace immediately.
* **Quick App Access**: Integrated app management and quick-launch shortcuts keep your productivity tools one click away.

---

### 4. Tab Group Hibernation & Zero Memory Overhead

When you wrap up a phase of work, close the tab group right from the sidebar or browser:

<div align="center">
  <img src="docs/images/en/04-workspace-restore.png" alt="Workspace Hibernation and Restore" width="480" />
</div>

* **Free System Resources**: Browser tabs are safely closed, releasing occupied CPU and memory.
* **Full Context Preserved**: The workspace is marked as **Not open**, while every page's title, URL, and order remain archived for restoration.
* **On-Demand Wakeup**: Click any saved page and BrowserSpace automatically reuses or recreates the native tab group and restores the page.

---

### 5. Local Dev Apps Integration

> 💡 *Designed for full-stack and frontend developers (users who only need tab and workspace management require no setup at all).*

Manage local web development projects right inside your workspaces:

<div align="center">
  <img src="docs/images/en/05-workspace-local-apps.png" alt="Local Apps Management" width="480" />
</div>

* **Live Status Detection**: Monitor the status of local services such as Vite, Next.js, FastAPI, and Django in real time (Running, Stopped, Starting).
* **1-Click Start & Stop**: Start or stop dev servers directly from the sidebar, and automatically associate and open the local preview URL (e.g., `http://localhost:5173`).
* **Built-In Log Viewer**: Inspect build output and errors right inside the sidebar without switching back to your terminal.

---

### 6. Preferences & Data Backup (Settings & Privacy)

<div align="center">
  <img src="docs/images/en/06-workspace-settings.png" alt="Settings and Backup" width="480" />
</div>

* **Auto-Grouping**: Optionally auto-add newly opened tabs to the currently active workspace.
* **Bilingual UI**: Native support for English and Simplified Chinese with automatic browser language detection.
* **Keyboard Shortcuts**: Jump directly to Chrome's extension shortcut settings in one click.
* **Backup & Restore**: Export or import your workspaces and favorite pages as a JSON file anytime.

---

## 🚀 Quick Start

### Step 1: Install the Extension

* **Option A: Chrome Web Store (Recommended)**  
  Install directly from the [Chrome Web Store](https://chromewebstore.google.com/detail/gpoahokcbbpjnbmggoblbnpoflalambn) for automatic updates without enabling Developer Mode.

* **Option B: Chrome Web Store + Local Host Installer (Recommended if you need Local Dev Apps integration)**  
  1. Install the extension from the Chrome Web Store as in Option A;
  2. Download and run `BrowserSpace-LocalHost-<version>-windows-x64-setup.exe` from [GitHub Releases](../../releases). It installs only the local service and registers it for the store build, without touching the extension;
  3. Reopen the BrowserSpace side panel.

  Direct download: [BrowserSpace-LocalHost-windows-x64-setup.exe](https://github.com/max-doo/BrowserSpace/releases/latest/download/BrowserSpace-LocalHost-windows-x64-setup.exe)

* **Option C: Windows Full Installer (only if you cannot access the Chrome Web Store)**  
  1. Download and run `BrowserSpace-<version>-windows-x64-setup.exe` from [GitHub Releases](../../releases). It installs the local dev service host component and extracts the extension to `%LOCALAPPDATA%\BrowserSpace\ChromeExtension`;
  2. Open `chrome://extensions` in Chrome and turn on **Developer mode** in the top-right corner;
  3. Click **Load unpacked** and select the extracted folder above.

  To update later, run the new installer and click **Reload** on the extension card.

* **Option D: Manual Zip Package (macOS / Linux users, or Windows users without the installer)**  
  1. Download `BrowserSpace-<version>.zip` and extract it to any folder;
  2. Open `chrome://extensions` in Chrome and enable **Developer mode**;
  3. Click **Load unpacked** and select the extracted folder.

* **Option E: Build from Source (Developers)**  
  1. Download or clone this repository;
  2. Run `pnpm install && pnpm run build`;
  3. Open `chrome://extensions` in Chrome and enable **Developer mode**;
  4. Click **Load unpacked** and select `dist/extension` in the project directory.

### Step 2: Open the Side Panel
Click the **BrowserSpace** icon in Chrome's top-right toolbar to expand the native Side Panel (pinning it to the toolbar is recommended).

### Step 3: Start Your First Workspace
1. Click **“＋”** at the top of the sidebar to create your first workspace (e.g., *Core Dev*, *Research*);
2. Click **“Add page”** to add the current webpage or existing open tabs to the workspace;
3. Favorite frequently used project boards or key docs so they stay pinned at the top.

---

## ⚙️ Local Component Setup (Optional)

If you installed from the Chrome Web Store and want to start/stop local dev commands from the sidebar, download and run `BrowserSpace-LocalHost-<version>-windows-x64-setup.exe` from [GitHub Releases](../../releases). It registers the local host for the store extension ID automatically.

The Windows full installer registers the local host for the extension it extracts into its installation directory. macOS / Linux do not currently include the local host component (tab and workspace management features work without it). For zip or source builds, register the component manually:

1. Copy your Extension ID: `gpoahokcbbpjnbmggoblbnpoflalambn` for the Chrome Web Store version, or check `chrome://extensions` for unpacked builds;
2. Open Windows PowerShell and run the per-user install script:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\installers\windows\install.ps1 -ExtensionId YOUR_EXTENSION_ID
   ```
3. Reopen the BrowserSpace sidebar and click **Local Apps** in the top-right corner to add your local projects.

> *Note: The local component supports Windows only. It communicates strictly over loopback (`127.0.0.1`) with controlled Windows Job object isolation and never uploads any code or system data.*

After installing project dependencies, Go, and NSIS on Windows x64, you can build the exact same release artifacts using:

```powershell
# Build Windows installer: dist\BrowserSpace-<version>-windows-x64-setup.exe
powershell -ExecutionPolicy Bypass -File .\installers\windows\build-setup.ps1

# Build standalone local host installer: dist\BrowserSpace-LocalHost-<version>-windows-x64-setup.exe
powershell -ExecutionPolicy Bypass -File .\installers\windows\build-host-setup.ps1

# Build unpacked extension zip: dist\BrowserSpace-<version>.zip
powershell -ExecutionPolicy Bypass -File .\scripts\build-extension-zip.ps1
```

If `makensis.exe` is not in your `PATH`, pass `-MakeNsis` to `build-setup.ps1` with its path.

---

## 🔒 Privacy & Compliance

BrowserSpace prioritizes user privacy and data sovereignty:

* **Zero Remote Transmission**: BrowserSpace has no backend cloud server and never transmits your browsing activity, history, or workspace data to any third party.
* **Local Sandbox Storage**: All workspace configs, page titles, and favicon caches are stored strictly in Chrome's local storage (`chrome.storage.local` and `chrome.storage.session`).
* **Minimal Permissions**: Requested permissions (`tabs`, `tabGroups`, `history`, etc.) are used solely to display, sync, and search your workspace resources in the sidebar.
* See our full [Privacy Policy](apps/extension/public/privacy.html) for details.

---

## 💻 Contributing & Architecture

Community contributions and suggestions are always welcome!

<details>
<summary><b>🛠️ Local Development & Testing Guide (Click to expand)</b></summary>

### Prerequisites
- Node.js >= 22.12 or 24+
- pnpm >= 9 or 10+
- Go >= 1.25 (only required when compiling the Native Host)

### Common Commands
```powershell
# Install dependencies
pnpm install

# Start extension HMR dev server (Vite)
pnpm run dev:extension

# Run automated tests and type checks
pnpm run check

# Build production bundle (output to dist/extension)
pnpm run build
```

### Documentation Index
- Core architecture & Chromium API boundaries: [Technical Spec](docs/technical-spec.md)
- Automated verification & test baseline: [Development Validation](docs/development-validation.md)
- Chrome Web Store publishing SOP: [Publishing SOP](docs/chrome-web-store-publishing-sop.md)
- Visual design guidelines: [Design System](DESIGN.md)

</details>

---

## 📄 License

This project is open-sourced under the [MIT License](LICENSE).
