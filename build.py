"""Create two local packages using explicit file lists, no installs."""
from pathlib import Path
import json,hashlib,tarfile,zipfile,sys,io
root=Path(__file__).resolve().parent
meta=json.loads((root/'package.json').read_text(encoding='utf8'))
version=meta['version']
out=Path(sys.argv[1]) if len(sys.argv)>1 else root/'dist'
out.mkdir(parents=True,exist_ok=True)
def data(path):
    item=root/path
    if item.is_symlink() or not item.resolve().is_relative_to(root):
        raise ValueError(path)
    return item.read_bytes()
def encode(value):
    return (json.dumps(value,ensure_ascii=False,indent=2)+'\n').encode()
shared=['README.md','NOTICE.md','client.mjs','mcp.mjs']
server=shared+['cli-profile.mjs','index.mjs','server.mjs','broker.mjs','routes.mjs','core.mjs','codex.mjs',
    'dsh.mjs','workspace.mjs','external.mjs','panel.html','cordis.patch.yml',
    'config.example.json','package.json','dsh-skills/bridge-to-codex/SKILL.md']
tgz=out/f'dsh-ai-bridge-{version}.tgz'
with tarfile.open(tgz,'w:gz') as dest:
    for f in sorted(server):
        b=data(f)
        info=tarfile.TarInfo('package/'+f)
        info.size=len(b)
        dest.addfile(info,io.BytesIO(b))
with tarfile.open(tgz,'r:gz') as check:
    assert len(check.getnames())==len(server)
    for f in server: assert check.extractfile('package/'+f).read()==data(f)
legacy=json.loads(data('.codex-plugin/plugin.json'))
client_version=legacy['version']
modern={'$schema':'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    'name':legacy['name'],'description':legacy['description'],'version':client_version,
    'extensions':{'com.openai':{'requires_local_executor':True,'interface':legacy['interface']}}}
mcp=json.loads(data('.mcp.json'))
assert mcp.get('$schema')=='https://agent-plugins.org/schemas/1.0.0/mcp.schema.json'
assert mcp['mcpServers']['ai_bridge']['type']=='stdio'
market={'name':'ai-bridge-local','interface':{'displayName':'AI Bridge'},'plugins':[
    {'name':legacy['name'],'category':'Developer Tools','source':{'source':'local','path':'./plugin'},
     'policy':{'installation':'AVAILABLE','authentication':'ON_INSTALL'}}]}
client={'plugin/'+f:data(f) for f in shared+['skills/bridge-to-dsh/SKILL.md']}
client.update({'plugin/plugin.json':encode(modern),'plugin/mcp.json':encode(mcp),
    '.agents/plugins/marketplace.json':encode(market)})
z=out/f'codex-ai-bridge-{client_version}.zip'
with zipfile.ZipFile(z,'w') as dest:
    for f,b in client.items():
        dest.writestr(zipfile.ZipInfo(f),b,compress_type=zipfile.ZIP_DEFLATED)
with zipfile.ZipFile(z) as check:
    assert set(check.namelist())==set(client)
    for f,b in client.items(): assert check.read(f)==b
lines=[hashlib.sha256(f.read_bytes()).hexdigest()+'  '+f.name for f in (z,tgz)]
(out/'SHA256SUMS.txt').write_text('\n'.join(lines)+'\n',encoding='utf8')
print(*lines,sep='\n')
