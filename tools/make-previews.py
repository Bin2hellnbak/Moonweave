"""Makes the link preview images shown when a Moonweave link is shared (Discord, WhatsApp, iMessage...).

    python tools/make-previews.py

Needs Python with Playwright (pip install playwright, then playwright install chromium).
Writes, in assets/previews/:
  moonweave.jpg      the homepage card: the Moonweave name and every game's cover
  <game>.jpg         one per game with a web build: its cover with a small Moonweave badge
  apple-touch-icon.png  the icon iPhones show for the site
Run it again after adding a game or changing a cover, then run tools/build-pages.mjs.
"""

import asyncio
import base64
import json
import pathlib
import re
import subprocess

from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'assets' / 'previews'
WIDTH, HEIGHT = 1200, 630

MOON = ('<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M25 21.8A12 12 0 0 1 10.2 7a12 12 0 1 0 14.8 14.8Z"/>'
        '<path class="spark" d="m23 3 1.2 3.8L28 8l-3.8 1.2L23 13l-1.2-3.8L18 8l3.8-1.2Z"/></svg>')

BASE_CSS = """
* { box-sizing: border-box; margin: 0; }
html, body { width: %dpx; height: %dpx; overflow: hidden; }
body { font-family: Inter, 'Segoe UI', Arial, sans-serif; -webkit-font-smoothing: antialiased; color: #f1edf9; background: #100e18; }
.moon { fill: #b49aff; }
.moon .spark { opacity: .65; }
""" % (WIDTH, HEIGHT)


def read_games():
    """Reads the game list from js/content.js (it's plain JavaScript, so let Node evaluate it)."""
    script = ("const vm=require('vm');const s={window:{}};"
              "vm.runInNewContext(require('fs').readFileSync('js/content.js','utf8'),s);"
              "process.stdout.write(JSON.stringify(s.window.MOONWEAVE))")
    return json.loads(subprocess.check_output(['node', '-e', script], cwd=ROOT))


def asset_url(path):
    """The image itself, embedded, so the page needs no file access."""
    file = ROOT / re.sub(r'\?.*$', '', path)
    kind = {'.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp'}.get(file.suffix, 'image/jpeg')
    return f'data:{kind};base64,' + base64.b64encode(file.read_bytes()).decode()


def game_slug(game):
    return game['url'].strip('/').split('/')[-1]


def home_html(site, games):
    covers = [g for g in games if g.get('cover')][:3]
    cards = ''.join(
        f'<div class="card card-{i}"><img src="{asset_url(g["cover"])}" alt=""></div>' for i, g in enumerate(covers))
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>{BASE_CSS}
body {{ background:
  radial-gradient(ellipse 60% 70% at 82% 8%, #7950cf3d, transparent 70%),
  radial-gradient(ellipse 50% 60% at 0% 110%, #7950cf26, transparent 70%), #100e18; }}
.copy {{ position: absolute; left: 76px; top: 0; bottom: 0; width: 600px; display: flex; flex-direction: column; justify-content: center; }}
.brand {{ display: flex; align-items: center; gap: 18px; }}
.brand svg {{ width: 66px; height: 66px; }}
.brand span {{ font-size: 76px; font-weight: 650; letter-spacing: -3px; }}
.tagline {{ margin-top: 22px; font-size: 36px; line-height: 1.25; letter-spacing: -.8px; color: #c9c1d6; font-weight: 450; }}
.tagline em {{ font-style: normal; color: #b49aff; }}
.pills {{ display: flex; gap: 10px; margin-top: 34px; }}
.pills span {{ white-space: nowrap; font-size: 19px; padding: 9px 16px; border: 1px solid #3a3150; border-radius: 999px; color: #b49aff; background: #b49aff14; }}
.url {{ position: absolute; left: 76px; bottom: 50px; font-size: 22px; font-weight: 600; letter-spacing: .2px; color: #a29aaf; }}
.card {{ position: absolute; width: 520px; aspect-ratio: 16/9; border-radius: 22px; overflow: hidden;
  border: 1px solid #ffffff26; box-shadow: 0 30px 70px #00000080, 0 0 0 8px #ffffff08; }}
.card img {{ width: 100%; height: 100%; object-fit: cover; display: block; }}
.card-0 {{ left: 650px; top: 58px; transform: rotate(-4deg); z-index: 2; }}
.card-1 {{ left: 735px; top: 318px; transform: rotate(5deg); z-index: 1; }}
.card-2 {{ left: 600px; top: 360px; transform: rotate(-9deg); z-index: 0; opacity: .8; }}
.orbit {{ position: absolute; border: 1.5px solid #2c263a; border-radius: 50%; }}
.orbit-1 {{ width: 700px; height: 280px; left: 640px; top: 175px; transform: rotate(-22deg); }}
.star {{ position: absolute; color: #b49aff; }}
</style></head><body>
<div class="orbit orbit-1"></div>
<span class="star" style="left:612px;top:40px;font-size:30px">✦</span>
<span class="star" style="left:1135px;top:30px;font-size:20px;color:#a29aaf">✦</span>
<span class="star" style="left:690px;top:560px;font-size:16px;opacity:.7">✦</span>
{cards}
<div class="copy">
  <div class="brand"><span class="moon">{MOON}</span><span>{site['name']}</span></div>
  <p class="tagline">A little space for games,<br><em>made to be played.</em></p>
  <div class="pills"><span>Free to play</span><span>In your browser</span><span>Phone &amp; computer</span></div>
</div>
<div class="url">moonweave.net</div>
</body></html>"""


def game_html(game):
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>{BASE_CSS}
.art {{ position: absolute; inset: 0; background: #192a24 url("{asset_url(game['cover'])}") center / cover no-repeat; }}
.shade {{ position: absolute; inset: 0; background: radial-gradient(ellipse 55% 45% at 100% 100%, #0000008c, transparent 75%); }}
.badge {{ position: absolute; right: 34px; bottom: 32px; display: flex; align-items: center; gap: 12px;
  padding: 12px 22px 12px 16px; border-radius: 999px; background: #100e18d9; border: 1px solid #ffffff24;
  box-shadow: 0 10px 30px #0006; }}
.badge svg {{ width: 34px; height: 34px; }}
.badge b {{ font-size: 24px; font-weight: 650; letter-spacing: -.4px; }}
.badge i {{ font-style: normal; font-size: 20px; color: #c9c1d6; font-weight: 500; }}
.badge .dot {{ width: 5px; height: 5px; border-radius: 50%; background: #b49aff; }}
</style></head><body>
<div class="art"></div><div class="shade"></div>
<div class="badge"><span class="moon">{MOON}</span><b>Moonweave</b><span class="dot"></span><i>Play free in your browser</i></div>
</body></html>"""


def icon_html():
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>{BASE_CSS}
html, body {{ width: 180px; height: 180px; }}
body {{ display: grid; place-items: center; background: radial-gradient(circle at 70% 20%, #7950cf55, transparent 70%), #100e18; }}
svg {{ width: 118px; height: 118px; }}
</style></head><body><span class="moon">{MOON}</span></body></html>"""


async def shoot(browser, html, path, size=(WIDTH, HEIGHT), quality=86):
    page = await browser.new_page(viewport={'width': size[0], 'height': size[1]})
    await page.set_content(html, wait_until='networkidle')
    await page.evaluate('document.fonts.ready')
    if path.suffix == '.png':
        await page.screenshot(path=str(path))
    else:
        await page.screenshot(path=str(path), type='jpeg', quality=quality)
    await page.close()
    print(f'Made {path.relative_to(ROOT)} ({path.stat().st_size // 1024} KB)')


async def main():
    site = read_games()
    games = [g for g in site['games'] if g.get('webBuild')]
    OUT.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch()
        await shoot(browser, home_html(site, games), OUT / 'moonweave.jpg')
        for game in games:
            await shoot(browser, game_html(game), OUT / f'{game_slug(game)}.jpg')
        await shoot(browser, icon_html(), OUT / 'apple-touch-icon.png', size=(180, 180))
        await browser.close()


if __name__ == '__main__':
    asyncio.run(main())
