"""Build or verify the three AI Bridge archives without installing anything."""
import argparse
import gzip
import hashlib
import io
import json
from pathlib import Path
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parent


def data(name):
    item = ROOT / name
    if item.is_symlink() or not item.resolve().is_relative_to(ROOT):
        raise ValueError(name)
    return item.read_bytes()


def encode(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode()


def packages():
    meta = json.loads(data('package.json'))
    version = meta['version']
    legacy = json.loads(data('.codex-plugin/plugin.json'))
    mcp = json.loads(data('.mcp.json'))
    if legacy['version'] != version or mcp['mcpServers']['ai_bridge']['type'] != 'stdio':
        raise ValueError('Check Codex version and MCP transport')
    modern = {
        '$schema': 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
        'name': legacy['name'], 'description': legacy['description'], 'version': version,
        'extensions': {'com.openai': {'requires_local_executor': True, 'interface': legacy['interface']}}
    }
    market = {'name': 'ai-bridge-local', 'interface': {'displayName': 'AI Bridge'}, 'plugins': [
        {'name': legacy['name'], 'category': 'Developer Tools',
         'source': {'source': 'local', 'path': './plugin'},
         'policy': {'installation': 'AVAILABLE', 'authentication': 'ON_INSTALL'}}
    ]}
    shared = ['README.md', 'NOTICE.md', 'client.mjs']
    service = {name: data(name) for name in shared + [
        'daemon.mjs', 'server.mjs', 'chat-store.mjs', 'store.mjs', 'scheduler.mjs',
        'platform.mjs', 'model-routing.mjs', 'broker.mjs', 'routes.mjs', 'core.mjs', 'cli-profile.mjs',
        'codex.mjs', 'worker.mjs', 'native.mjs', 'dsh.mjs', 'workspace.mjs', 'external.mjs',
        'panel.html', 'config.example.json', 'start.cmd', 'login-start.ps1'
    ]}
    codex = {'plugin/' + name: data(name) for name in shared + ['mcp.mjs', 'skills/bridge-to-dsh/SKILL.md']}
    codex.update({'plugin/plugin.json': encode(modern), 'plugin/mcp.json': encode(mcp),
                  '.agents/plugins/marketplace.json': encode(market)})
    dsh = {'package/' + name: data(name) for name in shared + [
        'package.json', 'index.mjs', 'worker.mjs', 'native.mjs', 'mcp.mjs', 'dsh.mjs', 'core.mjs',
        'cordis.patch.yml', 'dsh-skills/bridge-to-codex/SKILL.md'
    ]}
    if set(dsh) != {'package/' + name for name in meta['files'] + ['package.json']}:
        raise ValueError('DSH file list differs from package.json')
    return {
        f'ai-bridge-service-{version}.zip': ('service', service),
        f'codex-ai-bridge-{version}.zip': ('codex', codex),
        f'dsh-ai-bridge-{version}.tgz': ('dsh', dsh)
    }


def build(path, files):
    if path.suffix == '.zip':
        with zipfile.ZipFile(path, 'w') as archive:
            for name, blob in sorted(files.items()):
                archive.writestr(zipfile.ZipInfo(name), blob, compress_type=zipfile.ZIP_DEFLATED)
    else:
        with gzip.GzipFile(path, 'wb', mtime=0) as compressed:
            with tarfile.open(fileobj=compressed, mode='w') as archive:
                for name, blob in sorted(files.items()):
                    info = tarfile.TarInfo(name)
                    info.size = len(blob)
                    archive.addfile(info, io.BytesIO(blob))


def verify(path, expected):
    if path.suffix == '.zip':
        with zipfile.ZipFile(path) as archive:
            names = archive.namelist()
            actual = {name: archive.read(name) for name in names}
    else:
        with tarfile.open(path, 'r:gz') as archive:
            if not all(member.isfile() for member in archive):
                raise ValueError(f'Unexpected entry in {path}')
            names = archive.getnames()
            actual = {name: archive.extractfile(name).read() for name in names}
    if len(names) != len(expected) or actual != expected:
        raise ValueError(f'Archive differs from source: {path}')
    return actual


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path, nargs='?', default=ROOT / 'dist')
    parser.add_argument('--verify-into', type=Path, help='Verify existing archives into a new directory')
    args = parser.parse_args()
    if not args.verify_into:
        args.out.mkdir(parents=True, exist_ok=True)
    contents = {}
    lines = []
    for name, (role, files) in packages().items():
        path = args.out / name
        if not args.verify_into:
            build(path, files)
        contents[role] = verify(path, files)
        lines.append(hashlib.sha256(path.read_bytes()).hexdigest() + '  ' + name)
    manifest = args.out / 'SHA256SUMS.txt'
    sums = ('\n'.join(lines) + '\n').encode()
    if args.verify_into:
        if manifest.read_bytes() != sums:
            raise ValueError('Checksum mismatch')
        args.verify_into.mkdir(parents=True, exist_ok=False)
        for role, files in contents.items():
            for name, blob in files.items():
                path = args.verify_into / role / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(blob)
    else:
        manifest.write_bytes(sums)
    print(*lines, sep='\n')


if __name__ == '__main__':
    main()
