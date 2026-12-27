"""Build only in a temporary directory with synthetic public values."""
import os, shutil, subprocess, tempfile, json
from pathlib import Path
with tempfile.TemporaryDirectory() as tmp:
    root=Path(tmp)
    for f in ["pages.mjs","owner.js","owner.css","index.html","_headers","browser_test.py"]:
        shutil.copy(f,root)
    (root/"node_modules").symlink_to(Path("node_modules").resolve())
    env=dict(PATH=os.environ["PATH"],CF_PAGES_BRANCH="pages/owner",OWNER_ORIGIN="https://owner-fixture.pages.dev",
             FIREBASE_WEB_API_KEY="AIza"+"x"*35,FIREBASE_WEB_APP_ID="1:123:web:abcdef")
    for changes in [{"CF_PAGES_BRANCH":"main"},{"OWNER_ORIGIN":"https://alias.owner-fixture.pages.dev"},
                    {"FIREBASE_WEB_API_KEY":""},{"FIREBASE_WEB_APP_ID":"invalid"},{}]:
        result=subprocess.run(["node","pages.mjs"],cwd=root,env=env|changes,capture_output=True)
        assert (result.returncode==0)==(not changes)
    out=root/"dist"
    assert {f.name for f in out.iterdir()}=={"config.json","index.html","owner.css","owner.js","404.html","_headers"}
    assert set(json.loads((out/"config.json").read_text()))=={"origin","apiKey","appId"}
    subprocess.run(["python3","browser_test.py"],cwd=root,check=True)
