"""Regenerates the precache list and version of sw.js from the files on disk: python3 tools/build_sw.py"""
import hashlib, os, re
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
files = ['./', 'index.html', 'manifest.webmanifest']
for d in ('src', 'vendor', 'assets/icons'):
    for base, _, names in os.walk(os.path.join(ROOT, d)):
        for n in sorted(names):
            if n.endswith(('.js', '.css', '.png', '.webp', '.json')):
                files.append(os.path.relpath(os.path.join(base, n), ROOT).replace(os.sep, '/'))
files += sorted('assets/players/' + n for n in os.listdir(os.path.join(ROOT, 'assets', 'players'))) if os.path.isdir(os.path.join(ROOT, 'assets', 'players')) else []
h = hashlib.sha1()
for f in files[1:]:
    p = os.path.join(ROOT, f)
    if os.path.isfile(p): h.update(open(p, 'rb').read())
sw = open(os.path.join(ROOT, 'sw.js')).read()
sw = re.sub(r"const VERSION = '[^']*';", f"const VERSION = 'sevens-{h.hexdigest()[:10]}';", sw)
sw = re.sub(r'const PRECACHE = \[[^\]]*\];', 'const PRECACHE = [\n' + ',\n'.join(f"  '{f}'" for f in files) + '\n];', sw, flags=re.S)
open(os.path.join(ROOT, 'sw.js'), 'w').write(sw)
print(len(files), 'files,', 'version', h.hexdigest()[:10])
