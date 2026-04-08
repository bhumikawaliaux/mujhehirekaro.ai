#!/usr/bin/env python3
"""Dev server with no-cache headers for mujhehirekaro.ai"""
import http.server
import os
import sys

# Always serve from the directory where this script lives
os.chdir(os.path.dirname(os.path.abspath(__file__)))

class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8888
print(f"Serving from {os.getcwd()} on http://localhost:{port} (no-cache)")
http.server.HTTPServer(('', port), NoCacheHandler).serve_forever()
