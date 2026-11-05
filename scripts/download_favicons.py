# -*- coding: utf-8 -*-
import os
import urllib.request
import base64

FAV_DIR = os.path.abspath("docs/images/favicons")
os.makedirs(FAV_DIR, exist_ok=True)

# List of real popular domains
domains = {
    "github": "github.com",
    "linear": "linear.app",
    "figma": "figma.com",
    "notion": "notion.so",
    "google": "google.com",
    "chrome": "developer.chrome.com",
    "youtube": "youtube.com",
    "bilibili": "bilibili.com",
    "chatgpt": "chatgpt.com",
    "vite": "vite.dev",
    "fastapi": "fastapi.tiangolo.com",
    "mdn": "developer.mozilla.org",
    "vercel": "vercel.com",
    "x": "x.com"
}

headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}

fav_dict = {}

for name, domain in domains.items():
    file_path = os.path.join(FAV_DIR, f"{name}.png")
    # Fetch from Google S2 Favicon service (size 128 for crisp rendering)
    url = f"https://www.google.com/s2/favicons?domain={domain}&sz=128"
    try:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = resp.read()
            with open(file_path, "wb") as f:
                f.write(data)
            b64 = base64.b64encode(data).decode('utf-8')
            fav_dict[name] = f"data:image/png;base64,{b64}"
            print(f"Downloaded {name} ({len(data)} bytes)")
    except Exception as e:
        print(f"Failed {name}: {e}")

print(f"Total downloaded: {len(fav_dict)}")
