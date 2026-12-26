#!/usr/bin/env python3
"""Check an installed Zirra Chat instance; standard library only."""
import json
import sys
import urllib.request

url = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:3000').rstrip('/') + '/api/health'
with urllib.request.urlopen(url, timeout=10) as response:
    data = json.load(response)
    print(json.dumps(data, ensure_ascii=False, indent=2))
    sys.exit(0 if data.get('status') == 'ok' else 1)
