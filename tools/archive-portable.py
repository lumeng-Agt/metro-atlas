"""Archive the verified portable build, preserving local player saves in place."""
from pathlib import Path
import hashlib
import json
import zipfile

root = Path(__file__).resolve().parent.parent
pack = root / 'release-pack'
target = pack / 'ShenzhenSubwayBuilder'
version = json.loads((root / 'package.json').read_text(encoding='utf-8'))['version']
manifest = target / 'resources/app/package.json'
assert json.loads(manifest.read_text(encoding='utf-8'))['version'] == version
archive = pack / f'ShenzhenSubwayBuilder-v{version}-win-x64.zip'
assert archive.resolve().parent == pack.resolve()
readme = pack / '开始之前.txt'
readme.write_text(
    f'跟着深圳一起决定 · v{version}\n\n'
    '完整解压后，双击「开始游戏.cmd」，或打开 ShenzhenSubwayBuilder 文件夹直接运行 ShenzhenSubwayBuilder.exe。\n'
    '无需安装、无需 Node、无需服务器，全程离线。请保留整个文件夹。\n\n'
    '主菜单第一入口：跟着深圳建地铁 · 1992—2026 建设史主线。\n'
    '主菜单第二入口：平行深圳 · 自由规划沙盒。原版存档格式继续兼容。\n'
    '章节胶囊打开时间轴；右上切换日夜、搜索和菜单；Space暂停，1/2/3切换倍速。\n'
    '历史进度自动保存；自由沙盒通过游戏内「存档中心」管理完整城市。\n', encoding='utf-8-sig')

files = [pack / '开始游戏.cmd', readme]
files += sorted(p for p in target.rglob('*') if p.is_file()
                and not any(part in {'.runtime', 'saves'} for part in p.relative_to(target).parts))
for file in files:
    assert file.resolve().is_relative_to(pack.resolve())
temporary = archive.with_suffix('.zip.tmp')
with zipfile.ZipFile(temporary, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for file in files:
        z.write(file, file.relative_to(pack).as_posix())
with zipfile.ZipFile(temporary) as z:
    assert z.testzip() is None, 'Archive CRC failure'
    names = z.namelist()
    assert '开始游戏.cmd' in names
    assert 'ShenzhenSubwayBuilder/ShenzhenSubwayBuilder.exe' in names
    assert not any('/.runtime/' in name or '/saves/' in name for name in names)
    assert json.loads(z.read('ShenzhenSubwayBuilder/resources/app/package.json'))['version'] == version
    for file in (root / 'dist/assets').iterdir():
        assert hashlib.sha256(file.read_bytes()).digest() == hashlib.sha256(
            z.read('ShenzhenSubwayBuilder/resources/app/dist/assets/' + file.name)).digest()
temporary.replace(archive)
report = dict(version=version, archive=str(archive), bytes=archive.stat().st_size,
              files=len(files), sha256=hashlib.sha256(archive.read_bytes()).hexdigest(),
              crcVerified=True, compiledAssetsMatch=True, excludesLocalSaves=True)
(root / 'docs/screenshots/v2.0/archive-verification.json').write_text(
    json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(report, ensure_ascii=False, indent=2))
