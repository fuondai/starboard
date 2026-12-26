"""Runs the browser tests. Build first: npm run build."""
import subprocess
import sys
from pathlib import Path

here = Path(__file__).parent
for script in ("flow.py", "languages.py", "votes.py", "filter.py", "undo.py", "solo.py", "degraded.py"):
    print(f"== {script}", flush=True)
    code = subprocess.call([sys.executable, str(here / script)])
    if code:
        sys.exit(code)
