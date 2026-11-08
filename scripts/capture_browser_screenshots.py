# -*- coding: utf-8 -*-
import os
import sys
import time
import json
import base64
import threading
from http.server import HTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

PORT = 9989
DIST_DIR = os.path.abspath("dist/extension")
DOCS_IMG_DIR = os.path.abspath("docs/images")
FAV_DIR = os.path.abspath("docs/images/favicons")
os.makedirs(DOCS_IMG_DIR, exist_ok=True)

# Helper to read base64 favicons
def get_fav_b64(name):
    path = os.path.join(FAV_DIR, f"{name}.png")
    if os.path.exists(path):
        with open(path, "rb") as f:
            return f"data:image/png;base64,{base64.b64encode(f.read()).decode('utf-8')}"
    return ""

fav_github = get_fav_b64("github")
fav_linear = get_fav_b64("linear")
fav_figma = get_fav_b64("figma")
fav_notion = get_fav_b64("notion")
fav_chrome = get_fav_b64("chrome")
fav_vite = get_fav_b64("vite")
fav_fastapi = get_fav_b64("fastapi")
fav_chatgpt = get_fav_b64("chatgpt")
fav_mdn = get_fav_b64("mdn")
fav_vercel = get_fav_b64("vercel")
fav_youtube = get_fav_b64("youtube")
fav_bilibili = get_fav_b64("bilibili")

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIST_DIR, **kwargs)
    def log_message(self, format, *args):
        pass

def start_server():
    server = HTTPServer(("127.0.0.1", PORT), Handler)
    server.serve_forever()

t = threading.Thread(target=start_server, daemon=True)
t.start()
print(f"Static extension server running at http://127.0.0.1:{PORT}")

mock_data = {
    "config": {
        "version": 1,
        "workspaces": [
            {
                "id": "ws-dev",
                "name": "🚀 核心项目开发",
                "color": "blue",
                "createdAt": "2026-11-01T08:00:00.000Z",
                "pageOrder": ["shortcut:sc-1", "shortcut:sc-2", "shortcut:sc-3", "shortcut:sc-4", "app:app-vite", "app:app-api"]
            },
            {
                "id": "ws-design",
                "name": "🎨 界面设计规范",
                "color": "purple",
                "createdAt": "2026-11-02T08:00:00.000Z",
                "pageOrder": ["shortcut:sc-5", "shortcut:sc-6"]
            },
            {
                "id": "ws-docs",
                "name": "📚 技术调研与规范",
                "color": "green",
                "createdAt": "2026-11-03T08:00:00.000Z"
            },
            {
                "id": "ws-daily",
                "name": "☕ 综合与日常阅读",
                "color": "orange",
                "createdAt": "2026-11-04T08:00:00.000Z"
            }
        ],
        "shortcuts": [
            {"id": "sc-1", "workspaceId": "ws-dev", "name": "GitHub - browserspace 官方仓库", "url": "https://github.com/org/browserspace"},
            {"id": "sc-2", "workspaceId": "ws-dev", "name": "Linear - Sprint 12 敏捷看板", "url": "https://linear.app/workspace/sprint-12"},
            {"id": "sc-3", "workspaceId": "ws-dev", "name": "Figma - UI 设计规范组件库", "url": "https://figma.com/file/browserspace-ui"},
            {"id": "sc-4", "workspaceId": "ws-dev", "name": "ChatGPT - 架构与开发助手", "url": "https://chatgpt.com"},
            {"id": "sc-5", "workspaceId": "ws-design", "name": "Notion - 产品交互设计规范", "url": "https://notion.so/workspace-design"},
            {"id": "sc-6", "workspaceId": "ws-design", "name": "Bilibili - 优质设计动效教程", "url": "https://bilibili.com"}
        ],
        "apps": [
            {"appId": "app-vite", "workspaceId": "ws-dev"},
            {"appId": "app-api", "workspaceId": "ws-dev"}
        ],
        "settings": {
            "autoGroup": True,
            "language": "zh"
        }
    },
    "activeId": "ws-dev",
    "windowId": 1,
    "tabs": [
        {
            "id": 101,
            "title": "PR #42: Workspace 双向同步与原生绑定 · GitHub",
            "url": "https://github.com/org/browserspace/pull/42",
            "favicon": fav_github,
            "active": True,
            "loading": False,
            "pinned": False,
            "workspaceId": "ws-dev",
            "groupId": 1,
            "shortcutId": "sc-1"
        },
        {
            "id": 102,
            "title": "Sprint 12: 工作区休眠与性能调优 - Linear",
            "url": "https://linear.app/workspace/sprint-12",
            "favicon": fav_linear,
            "active": False,
            "loading": False,
            "pinned": False,
            "workspaceId": "ws-dev",
            "groupId": 1,
            "shortcutId": "sc-2"
        },
        {
            "id": 103,
            "title": "chrome.tabGroups API 参考文档 - Chrome Developers",
            "url": "https://developer.chrome.com/docs/extensions/reference/api/tabGroups",
            "favicon": fav_chrome,
            "active": False,
            "loading": False,
            "pinned": False,
            "workspaceId": "ws-dev",
            "groupId": 1
        },
        {
            "id": 104,
            "title": "BrowserSpace 侧栏热更新开发环境 · Vite",
            "url": "http://localhost:5173/sidepanel.html",
            "favicon": fav_vite,
            "active": False,
            "loading": False,
            "pinned": False,
            "workspaceId": "ws-dev",
            "groupId": 1
        }
    ],
    "savedTabs": [
        {
            "id": "st-1",
            "workspaceId": "ws-docs",
            "title": "W3C WebExtensions 跨浏览器标准规范说明",
            "url": "https://developer.mozilla.org/zh-CN/docs/Mozilla/Add-ons/WebExtensions",
            "favicon": fav_mdn,
            "active": False
        },
        {
            "id": "st-2",
            "workspaceId": "ws-docs",
            "title": "Chrome Web Store 开发者计划政策与审核准则",
            "url": "https://developer.chrome.com/docs/webstore/program-policies/",
            "favicon": fav_chrome,
            "active": False
        },
        {
            "id": "st-3",
            "workspaceId": "ws-docs",
            "title": "Vercel 现代化边缘架构与全球加速部署指南",
            "url": "https://vercel.com/docs",
            "favicon": fav_vercel,
            "active": False
        }
    ],
    "iconSources": {
        "page:sc-1": {"pageUrl": "https://github.com/org/browserspace", "iconUrl": fav_github, "image": fav_github},
        "page:sc-2": {"pageUrl": "https://linear.app/workspace/sprint-12", "iconUrl": fav_linear, "image": fav_linear},
        "page:sc-3": {"pageUrl": "https://figma.com/file/browserspace-ui", "iconUrl": fav_figma, "image": fav_figma},
        "page:sc-4": {"pageUrl": "https://chatgpt.com", "iconUrl": fav_chatgpt, "image": fav_chatgpt},
        "page:sc-5": {"pageUrl": "https://notion.so/workspace-design", "iconUrl": fav_notion, "image": fav_notion},
        "page:sc-6": {"pageUrl": "https://bilibili.com", "iconUrl": fav_bilibili, "image": fav_bilibili}
    },
    "unboundGroups": []
}

mock_apps = [
    {
        "appId": "app-vite",
        "displayName": "Frontend Dev (Vite)",
        "previewUrl": "http://localhost:5173",
        "status": "ready",
        "managedByHost": True
    },
    {
        "appId": "app-api",
        "displayName": "API Server (FastAPI)",
        "previewUrl": "http://127.0.0.1:8000/docs",
        "status": "stopped",
        "managedByHost": True
    },
    {
        "appId": "app-docs",
        "displayName": "Documentation Site (VitePress)",
        "previewUrl": "http://localhost:3000",
        "status": "ready",
        "managedByHost": True
    }
]

mock_history = [
    {"id": "h-1", "title": "React 19 新特性详解与 Actions 指南 · React Docs", "url": "https://react.dev/blog/2024/04/25/react-19"},
    {"id": "h-2", "title": "Vite 6 核心架构演进与配置最佳实践", "url": "https://vite.dev/config/"},
    {"id": "h-3", "title": "YouTube - BrowserSpace 浏览器工作区开发演示视频", "url": "https://youtube.com/watch?v=browserspace"}
]

client_mock_script = f'''
const initialMockData = {json.dumps(mock_data)};
const mockApps = {json.dumps(mock_apps)};
const mockHistory = {json.dumps(mock_history)};

function getActiveWorkspaceId() {{
  return localStorage.getItem("browserspace_mock_active_ws") || "ws-dev";
}}

window.chrome = {{
  runtime: {{
    id: "browserspace-official-ext",
    getURL: (path) => "http://127.0.0.1:{PORT}/" + (path.startsWith("/") ? path.slice(1) : path),
    sendMessage: async (request) => {{
      const {{ action, windowId }} = request || {{}};
      const currentActive = getActiveWorkspaceId();
      let view = structuredClone(initialMockData);
      view.activeId = currentActive;

      if (!action) return {{ ok: true, data: view }};
      
      if (action.type === "VIEW") {{
        return {{ ok: true, data: view }};
      }}
      if (action.type === "WORKSPACE_ACTIVATE") {{
        localStorage.setItem("browserspace_mock_active_ws", action.id);
        view.activeId = action.id;
        return {{ ok: true, data: view }};
      }}
      if (action.type === "NATIVE") {{
        if (action.method === "APP_LIST") {{
          return {{ ok: true, data: mockApps }};
        }}
        return {{ ok: true, data: {{ ok: true }} }};
      }}
      if (action.type === "SETTINGS") {{
        view.config.settings = action.settings;
        return {{ ok: true, data: view }};
      }}
      return {{ ok: true, data: view }};
    }},
    onMessage: {{
      addListener: () => {{}},
      removeListener: () => {{}}
    }}
  }},
  windows: {{
    getCurrent: async () => ({{ id: 1 }})
  }},
  tabs: {{
    onUpdated: {{
      addListener: () => {{}},
      removeListener: () => {{}}
    }},
    create: async () => ({{ id: 999 }})
  }},
  history: {{
    search: async (opts) => {{
      const q = (opts.text || "").toLowerCase();
      return mockHistory.filter(h => h.title.toLowerCase().includes(q) || h.url.toLowerCase().includes(q));
    }}
  }}
}};

localStorage.setItem("browserspace-privacy-ack-v1", "1");
'''

# Save mock script for iframe injection
MOCK_JS_PATH = os.path.abspath("scripts/mock_inject.js")
with open(MOCK_JS_PATH, "w", encoding="utf-8") as f:
    f.write(client_mock_script)

print("Starting browser screenshot captures with Playwright...")

BROWSER_HTML_PATH = "file:///" + os.path.abspath("scripts/browser_mock.html").replace("\\", "/")

with sync_playwright() as p:
    browser = p.chromium.launch()
    # Official Chrome Web Store recommended 1280x800 resolution @ 2x retina
    context = browser.new_context(viewport={"width": 1280, "height": 800}, color_scheme="dark", device_scale_factor=2)
    page = context.new_page()

    # --- 1. Focus View (GitHub PR on left + BrowserSpace Focus on right) ---
    page.goto(BROWSER_HTML_PATH)
    page.wait_for_timeout(500)
    
    # Inject script into iframe
    iframe = page.frame_locator("#sidepanelFrame")
    page.evaluate(f'''() => {{
      const iframe = document.getElementById("sidepanelFrame");
      iframe.contentWindow.eval({json.dumps(client_mock_script)});
      iframe.contentWindow.localStorage.setItem("workspace-view", "focus");
      iframe.contentWindow.localStorage.setItem("browserspace_mock_active_ws", "ws-dev");
      iframe.contentWindow.location.reload();
    }}''')
    page.wait_for_timeout(1000)
    page.screenshot(path="docs/images/01-workspace-main.png")
    print("[OK] Captured 01-workspace-main.png (Browser + Sidepanel Focus View)")

    # --- 2. Grouped View (Figma on left + BrowserSpace Grouped View on right) ---
    page.evaluate('''() => {
      // Update browser left mock view
      document.getElementById("mockViewGithub").style.display = "none";
      document.getElementById("mockViewFigma").style.display = "flex";
      document.getElementById("mockViewVite").style.display = "none";
      document.getElementById("omniboxUrl").innerHTML = "<span>https://figma.com/</span><span class='dim'>file/browserspace-ui/design-system</span>";
      
      const tab1 = document.getElementById("tab1");
      const tab4 = document.getElementById("tab4");
      tab1.classList.remove("active");
      tab4.classList.add("active");

      const iframe = document.getElementById("sidepanelFrame");
      iframe.contentWindow.localStorage.setItem("workspace-view", "grouped");
      iframe.contentWindow.location.reload();
    }''')
    page.wait_for_timeout(1000)
    page.screenshot(path="docs/images/02-workspace-grouped.png")
    print("[OK] Captured 02-workspace-grouped.png (Browser + Sidepanel Grouped View)")

    # --- 3. Instant Search View ---
    page.evaluate('''() => {
      document.getElementById("mockViewGithub").style.display = "block";
      document.getElementById("mockViewFigma").style.display = "none";
      document.getElementById("mockViewVite").style.display = "none";
      document.getElementById("omniboxUrl").innerHTML = "<span>https://github.com/</span><span class='dim'>org/browserspace/pull/42</span>";
      
      const tab1 = document.getElementById("tab1");
      const tab4 = document.getElementById("tab4");
      tab1.classList.add("active");
      tab4.classList.remove("active");

      const iframe = document.getElementById("sidepanelFrame");
      iframe.contentWindow.localStorage.setItem("workspace-view", "focus");
      iframe.contentWindow.location.reload();
    }''')
    page.wait_for_timeout(800)
    # Type in search
    search_input = iframe.locator(".search-input-row input")
    search_input.fill("BrowserSpace")
    page.wait_for_timeout(700)
    page.screenshot(path="docs/images/03-workspace-search.png")
    print("[OK] Captured 03-workspace-search.png (Browser + Sidepanel Instant Search)")
    search_input.fill("")
    page.wait_for_timeout(300)

    # --- 4. Hibernation & Restore View ---
    page.evaluate('''() => {
      // Simulate closing primary blue tab group in browser
      document.getElementById("tgPrimary").style.opacity = "0.4";
      document.getElementById("tgPrimaryPill").innerHTML = "<span>🚀 核心项目开发 (已关闭)</span>";
      document.getElementById("omniboxUrl").innerHTML = "<span>chrome://</span><span class='dim'>newtab</span>";

      const iframe = document.getElementById("sidepanelFrame");
      iframe.contentWindow.localStorage.setItem("browserspace_mock_active_ws", "ws-docs");
      iframe.contentWindow.location.reload();
    }''')
    page.wait_for_timeout(1000)
    page.screenshot(path="docs/images/04-workspace-restore.png")
    print("[OK] Captured 04-workspace-restore.png (Browser + Sidepanel Hibernation & Restore)")

    # --- 5. Local Development Apps View (Vite Dev on Left + Apps on Right) ---
    page.evaluate('''() => {
      document.getElementById("tgPrimary").style.opacity = "1";
      document.getElementById("tgPrimaryPill").innerHTML = "<span>🚀 核心项目开发</span>";
      document.getElementById("mockViewGithub").style.display = "none";
      document.getElementById("mockViewFigma").style.display = "none";
      document.getElementById("mockViewVite").style.display = "flex";
      document.getElementById("omniboxUrl").innerHTML = "<span>http://localhost:5173/</span><span class='dim'>#dev</span>";

      const iframe = document.getElementById("sidepanelFrame");
      iframe.contentWindow.localStorage.setItem("browserspace_mock_active_ws", "ws-dev");
      iframe.contentWindow.location.reload();
    }''')
    page.wait_for_timeout(800)
    app_btn = iframe.locator("button.local-apps-pill")
    if app_btn.count() > 0:
        app_btn.click()
        page.wait_for_timeout(800)
        page.screenshot(path="docs/images/05-workspace-local-apps.png")
        print("[OK] Captured 05-workspace-local-apps.png (Browser + Local Apps Management)")

    # --- 6. Settings & Privacy Panel ---
    page.evaluate('''() => {
      document.getElementById("mockViewGithub").style.display = "block";
      document.getElementById("mockViewVite").style.display = "none";
      document.getElementById("omniboxUrl").innerHTML = "<span>https://github.com/</span><span class='dim'>org/browserspace/settings</span>";
      const iframe = document.getElementById("sidepanelFrame");
      iframe.contentWindow.location.reload();
    }''')
    page.wait_for_timeout(800)
    settings_tool = iframe.locator(".panel-footer button.icon-button").last
    settings_tool.click()
    page.wait_for_timeout(800)
    page.screenshot(path="docs/images/06-workspace-settings.png")
    print("[OK] Captured 06-workspace-settings.png (Browser + Sidepanel Settings Modal)")

    browser.close()
    print("Done! All 6 browser-linked screenshots captured successfully.")
