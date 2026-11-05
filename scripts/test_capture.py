import os
import sys
import time
import json
import threading
from http.server import HTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

PORT = 9988
DIST_DIR = os.path.abspath("dist/extension")
DOCS_IMG_DIR = os.path.abspath("docs/images")
os.makedirs(DOCS_IMG_DIR, exist_ok=True)

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIST_DIR, **kwargs)
    def log_message(self, format, *args):
        pass # Suppress server logging

def start_server():
    server = HTTPServer(("127.0.0.1", PORT), Handler)
    server.serve_forever()

t = threading.Thread(target=start_server, daemon=True)
t.start()
print(f"Static server started at http://127.0.0.1:{PORT}")

# Test connecting with Playwright
with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 380, "height": 720}, device_scale_factor=2)
    page.goto(f"http://127.0.0.1:{PORT}/sidepanel.html")
    page.wait_for_timeout(1000)
    page.screenshot(path="docs/images/test_init.png")
    print("Screenshot saved to docs/images/test_init.png")
    browser.close()
