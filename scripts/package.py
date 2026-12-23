#!/usr/bin/env python3
"""Package only distributable sources/assets. Uses Python's standard library only."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from hashlib import sha256
import json
import re
import shutil
import sys

root = Path(__file__).resolve().parent.parent
version = json.loads((root / 'package.json').read_text())['version']
name = f'Servixa-Raw-Materials-ERP-v{version}'
if not (root / 'dist/sw.js').is_file():
    raise SystemExit('Run npm run build before packaging.')
site = root / 'site'
if site.exists():
    shutil.rmtree(site)
shutil.copytree(root / 'dist', site)
archive = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root.parent / (name + '.zip')
roots = ['src', 'api', 'public', 'site', 'tests', 'scripts', 'docs', '.github']
files = [root / f for f in ['README.md', 'package.json', 'package-lock.json', 'vite.config.js',
                            'index.html', 'vercel.json', '.gitignore', '.editorconfig', '.prettierrc.json']]
for directory in roots:
    files.extend(f for f in (root / directory).rglob('*') if f.is_file())
files = sorted(files)
manifest = []
with ZipFile(archive, 'w', ZIP_DEFLATED, compresslevel=9) as output:
    for path in files:
        rel = path.relative_to(root)
        if path.is_symlink() or any(x in rel.parts for x in ['node_modules', '__pycache__', '.cache', '.git', 'dist']):
            raise RuntimeError(f'Unexpected nondistributable path: {rel}')
        if path.suffix in ['.pem', '.key', '.p12', '.servixa', '.servixa-license'] or path.name.startswith('.env'):
            raise RuntimeError(f'Excluded sensitive file: {rel}')
        data = path.read_bytes()
        if re.search(rb'(?m)^-----BEGIN (?:EC |RSA |OPENSSH )?PRIVATE KEY-----', data):
            raise RuntimeError(f'Private key material detected in {rel}')
        output.write(path, f'{name}/{rel.as_posix()}')
        manifest.append(f'{sha256(data).hexdigest()}  {rel.as_posix()}')
    output.writestr(f'{name}/SOURCE-MANIFEST.sha256', '\n'.join(manifest)+'\n')
with ZipFile(archive) as check:
    assert check.testzip() is None, 'ZIP CRC mismatch'
    for key in ['README.md', 'src/core/commands.js', 'src/db/index.js', 'site/sw.js',
                'site/index.html', 'site/manifest.webmanifest', 'tests/browser.mjs', 'package-lock.json']:
        assert f'{name}/{key}' in check.namelist()
hash_value = sha256(archive.read_bytes()).hexdigest()
archive.with_suffix('.zip.sha256').write_text(f'{hash_value}  {archive.name}\n')
print(f'{archive}\n{len(files)+1} files · {archive.stat().st_size:,} bytes\nSHA-256: {hash_value}\nZIP CRC: verified')
