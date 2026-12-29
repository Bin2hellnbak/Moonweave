"""Prepares a Unity WebGL build for Moonweave and adds it to the site.

    python tools/prepare-unity-build.py <unity build folder> <game> [--folder 20261208]

<unity build folder> is the folder Unity built into (the one with a Build folder inside).
<game> is the game's folder name under games/, e.g. darts-together or molopony.

It:
  1. Gzips the .data and .wasm files (or uses Unity's gzip as it is) and splits them into
     900 KB parts, which GitHub Pages serves as plain files. The site's player joins and unpacks them.
  2. Copies the loader, and the framework twice: framework.js as Unity made it, and
     framework-audio.js with the small changes the site's player needs (below).
  3. Copies StreamingAssets, if the build has any.
  4. Updates the game's webBuild in js/content.js (folder, part counts, download size, framework)
     and runs tools/build-pages.mjs.

Each build goes in a new folder (today's date, or --folder): players' devices keep a saved copy of
each build, so a folder's files must never change once it's published.
"""

import argparse
import datetime
import gzip
import pathlib
import re
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PART_SIZE = 900_000

# The changes the site's player (js/unity-player.js) needs in Unity's framework file. Each is an exact
# piece of Unity's code and what replaces it. If Unity changes that code, the tool stops and says which.
FRAMEWORK_CHANGES = [
    (
        'Audio unlock listeners are removed when the player leaves the game',
        '["touchstart","touchend","mousedown","click","keydown"].forEach(function(name){window.addEventListener(name,unlock,{capture:true,passive:true})});'
        'document.addEventListener("visibilitychange",function(){if(!document.hidden)resumeAll()});window.addEventListener("pageshow",resumeAll)}',
        'var audioEvents=["touchstart","touchend","mousedown","click","keydown"];var resumeWhenVisible=function(){if(!document.hidden)resumeAll()};'
        'audioEvents.forEach(function(name){window.addEventListener(name,unlock,{capture:true,passive:true})});'
        'document.addEventListener("visibilitychange",resumeWhenVisible);window.addEventListener("pageshow",resumeAll);'
        'Module.deinitializers.push(function(){audioEvents.forEach(function(name){window.removeEventListener(name,unlock,true)});'
        'document.removeEventListener("visibilitychange",resumeWhenVisible);window.removeEventListener("pageshow",resumeAll);if(tag)tag.remove()})}',
        False,  # only in games whose own plugin adds this audio unlock
    ),
    (
        'The on-screen keyboard appears inside the fullscreen player',
        'var container=document.body;var hasExistingMobileInput=!!mobile_input;',
        'var fullscreenRoot=document.fullscreenElement||document.webkitFullscreenElement;'
        'var container=fullscreenRoot&&fullscreenRoot.contains(Module.canvas)?fullscreenRoot:document.body;var hasExistingMobileInput=!!mobile_input;',
        True,
    ),
    (
        'The on-screen keyboard can be found by the player (class unity-mobile-input)',
        'if(!hasExistingMobileInput){inputContainer.style="width:100%;',
        'if(!hasExistingMobileInput){inputContainer.className="unity-mobile-input";inputContainer.style="width:100%;',
        True,
    ),
    (
        'Game audio uses the audio the player unlocked on the tap that opened the game (needed on iPhone)',
        'WEBAudio.audioContext=new AudioContext;',
        'WEBAudio.audioContext=Module.moonweaveAudioContext||new AudioContext;WEBAudio.contextIsRunning=WEBAudio.audioContext.state==="running";'
        'if(Module.moonweaveAudioElements)WEBAudio.audioCache.push.apply(WEBAudio.audioCache,Module.moonweaveAudioElements);'
        'Module.deinitializers.push(function(){var context=WEBAudio.audioContext;context.onstatechange=null;'
        'if(context.state!=="closed")context.close().catch(function(){})});',
        True,
    ),
]


def fail(message):
    sys.exit('Stopped: ' + message)


def read_unity_file(path):
    """The file's bytes, unpacked if Unity compressed it."""
    data = path.read_bytes()
    if path.suffix == '.br':
        try:
            import brotli
            return brotli.decompress(data)
        except ImportError:
            # Node (needed for build-pages.mjs anyway) can unpack Brotli itself.
            script = "process.stdout.write(require('zlib').brotliDecompressSync(require('fs').readFileSync(0)))"
            result = subprocess.run(['node', '-e', script], input=data, capture_output=True)
            if result.returncode != 0:
                fail(f"couldn't unpack {path.name}: {result.stderr.decode(errors='replace')[:300]}")
            return result.stdout
    if data[:2] == b'\x1f\x8b':
        return gzip.decompress(data)
    return data


def find(build, kind):
    matches = [p for p in build.iterdir() if re.search(rf'\.{kind}(\.gz|\.br|\.unityweb)?$', p.name)]
    if len(matches) != 1:
        fail(f'expected one {kind} file in {build}, found {[p.name for p in matches] or "none"}.')
    return matches[0]


def patch_darts_touch(code):
    """Unity 6.7 calls the touch callback directly even when it can suspend."""
    if 'var jspiPromising=' not in code:
        return code  # Older synchronous players.
    start = 'var touchEventHandlerFunc=e=>{'
    call = 'if(getWasmTableEntry(callbackfunc)(eventTypeId,touchEvent,userData))e.preventDefault()'
    if code.count(start) != 1 or code.count(call) != 1:
        fail('Unity touch handling changed. Check JSPI support before publishing Darts Together.')
    # Wrap once per registration. A null callback unregisters the handler.
    code = code.replace(start, 'var invokeTouch=callbackfunc?jspiPromising(callbackfunc):null;' + start)
    # A promise resolves too late to cancel the browser gesture. Only take over
    # gestures on the game canvas. Unity's synchronous fallback returns a boolean.
    return code.replace(call, (
        'var handled=invokeTouch(eventTypeId,touchEvent,userData);'
        'if(handled&&typeof handled.then==="function"){'
        'if(e.cancelable&&e.target===Module.canvas)e.preventDefault();'
        'handled.catch(LogErrorWithAdditionalInformation)'
        '}else if(handled)e.preventDefault()'
    ))


def patch_framework(code):
    for description, before, after, required in FRAMEWORK_CHANGES:
        count = code.count(before)
        if count == 1:
            code = code.replace(before, after)
            print(f'  Framework change: {description}')
        elif count == 0 and not required:
            print(f'  Framework change skipped (not used by this game): {description}')
        else:
            fail(f'Unity\'s framework code has changed, so this change couldn\'t be made: "{description}" '
                 f'(found {count} times). Ask Claude to update tools/prepare-unity-build.py.')
    return code


def write_parts(data, folder, name):
    """Gzips (unless already gzip) and splits into numbered 900 KB parts. Returns (parts, bytes)."""
    packed = data if data[:2] == b'\x1f\x8b' else gzip.compress(data, compresslevel=9)
    count = (len(packed) + PART_SIZE - 1) // PART_SIZE
    for index in range(count):
        (folder / f'{name}-{index + 1:02d}.part').write_bytes(packed[index * PART_SIZE:(index + 1) * PART_SIZE])
    return count, len(packed)


def update_content(game_url, values):
    path = ROOT / 'js' / 'content.js'
    with open(path, encoding='utf-8', newline='') as file:  # keep the file's own line endings
        text = file.read()
    start = text.find(f"url: '{game_url}'")
    if start < 0:
        fail(f"couldn't find the game with url '{game_url}' in js/content.js.")
    block_start = text.find('webBuild: {', start)
    block_end = text.find('}', block_start)
    if block_start < 0 or block_end < 0:
        fail(f"couldn't find webBuild for '{game_url}' in js/content.js.")
    block = text[block_start:block_end]
    for key, value in values.items():
        literal = f"'{value}'" if isinstance(value, str) else str(value)
        block, replaced = re.subn(rf'({key}:\s*)[^,\n]+', rf'\g<1>{literal}', block, count=1)
        if not replaced:
            fail(f"couldn't find webBuild.{key} for '{game_url}' in js/content.js.")
    with open(path, 'w', encoding='utf-8', newline='') as file:
        file.write(text[:block_start] + block + text[block_end:])


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('unity_build', type=pathlib.Path)
    parser.add_argument('game')
    parser.add_argument('--folder', default=datetime.date.today().strftime('%Y%m%d'))
    args = parser.parse_args()

    build = args.unity_build / 'Build'
    if not build.is_dir():
        fail(f'{build} not found. Give the folder Unity built into (the one containing Build).')
    game_dir = ROOT / 'games' / args.game
    if not game_dir.is_dir():
        fail(f'games/{args.game} not found.')
    out = game_dir / 'build' / args.folder
    if out.exists():
        fail(f'{out.relative_to(ROOT)} already exists. Builds must go in a new folder: pass --folder {args.folder}-2.')
    out.mkdir(parents=True)

    print(f'Preparing {args.unity_build} as games/{args.game}/build/{args.folder}/')
    shutil.copyfile(find(build, 'loader.js'), out / 'loader.js')
    framework = read_unity_file(find(build, 'framework.js')).decode('utf-8')
    (out / 'framework.js').write_text(framework, encoding='utf-8')
    patched = patch_framework(framework)
    if args.game == 'darts-together':
        patched = patch_darts_touch(patched)
    (out / 'framework-audio.js').write_text(patched, encoding='utf-8')
    data_parts, data_bytes = write_parts(read_unity_file(find(build, 'data')), out, 'data')
    wasm_parts, wasm_bytes = write_parts(read_unity_file(find(build, 'wasm')), out, 'wasm')
    print(f'  data: {data_parts} parts, wasm: {wasm_parts} parts, {(data_bytes + wasm_bytes) / 1e6:.1f} MB to download')

    streaming = args.unity_build / 'StreamingAssets'
    if streaming.is_dir():
        target = game_dir / 'StreamingAssets'
        if target.exists():
            shutil.rmtree(target)
        shutil.copytree(streaming, target)
        print('  Copied StreamingAssets')

    update_content(f'games/{args.game}/', {
        'folder': f'build/{args.folder}/',
        'dataParts': data_parts,
        'wasmParts': wasm_parts,
        'downloadBytes': data_bytes + wasm_bytes,
        'framework': f'framework-audio.js?v={args.folder}',
    })
    print('  Updated js/content.js')
    subprocess.run(['node', str(ROOT / 'tools' / 'build-pages.mjs')], check=True)


if __name__ == '__main__':
    main()
