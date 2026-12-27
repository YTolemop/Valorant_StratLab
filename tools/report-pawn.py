"""After recheck-pawn.ts, compare POV ticks to the exported player volumes."""
import csv
import json
import runpy
from html import escape
from pathlib import Path

root = Path(__file__).resolve().parents[1]
out = root / 'outputs'
work = root / 'work/pawn-review'
collision = runpy.run_path(str(root / 'tools/review-pawn.py'))
clips = {
    'bind A Teleporter': ('E4ErzxERKX8', 896, '14:56–15:03 A 傳送門特效、B 出口及開門連續畫面'),
    'pearl B Ramp': ('Kf6aq3_BBJo', 467, '7:47–7:50 從 B Club 移至 B Ramp，途中轉向'),
    'pearl B Tunnel': ('v9Xj1u2b7PQ', 376, '6:16–6:17 牆角定點投擲'),
    'sunset Mid Bottom': ('SDT2i6bilzQ', 289, '4:49–4:50 花台和木箱旁探頭'),
    'lotus C Mound': ('7LJ3D5o63WA', 226, '3:46 沙丘俯視'),
    'split Mid Mail': ('HZfNMCzdNcQ', 386, '6:26–6:27 從箱旁轉向面板'),
    'icebox B Yellow': ('dcvWadfNG6c', 246, '4:06 黃色貨櫃旁探頭，版本可能不同'),
    'fracture B Tower': ('0UQJT9y52-M', 972, '16:12–16:28 B 塔內視角'),
    'corrode A Yard': ('5x5PP5luYSA', 602, '10:02–10:03 定點投擲'),
    'haven C Long': ('8GpO4vpXWk8', 399, '6:39 仰視'),
    'ascent A Rafters': ('Ejz3T8TTSKA', 214, '3:34 俯視'),
    'abyss A Main': ('1rlZKKaIkS4', 338, '5:38 HUD 地名'),
    'abyss Mid Top': ('1rlZKKaIkS4', 592, '9:52 HUD 地名'),
}


def url(code, sec):
    return f'https://www.youtube.com/watch?v={code}&t={sec}s' if code else ''


def key(r):
    return r['id'], r['group'], r['name'], r['j'] * 45


with (out / 'pawn-review.csv').open(encoding='utf-8-sig') as f:
    before = {(r['map'], r['group'], r['name'], int(r['heading'])): r
              for r in csv.DictReader(f)}
after = json.loads((work / 'after.json').read_text())
changes = json.loads((work / 'changes.json').read_text())
assert len(before) == len(after) == 179 and set(before) == set(map(key, after))
check = {key(r): r for r in changes + after}
samples = 0
for slug in sorted({k[0] for k in check}):
    objects = list(collision['volumes'](slug))
    assert objects
    for k, r in check.items():
        if k[0] != slug:
            continue
        for i, p in enumerate(r['path']):
            hits = list(collision['contact'](objects, *p))
            if hits:
                raise ValueError((k, i, hits))
            samples += 1


def details(r, old):
    if r['portal']:
        return '觸發 A → B 傳送，前進量只計觸發前'
    if r['invalid']:
        return {'A Teleporter': '舊點在門內，改至門前',
                'Attacker Side Spawn': '舊點與牆重疊，改至坡旁',
                'Defender Side Arches': '舊點在拱頂內，改至下層'}[r['name']]
    if old['walk'] == 'False':
        return '補上 B Ramp 連續地面，保留牆體'
    if abs(float(old['start'].split('/')[1]) - r['feet']['y']) > .025:
        return '依碰撞面修正腳底高度'
    if r['lateral'] > .001:
        return '沿牆滑動，存在側移'
    return '原點直行，取樣未撞到匯出碰撞體'


rows = []
for r in sorted(after, key=lambda t: (before[key(t)]['walk'], key(t))):
    slug, group, name, angle = key(r)
    a = before[key(r)]
    code, sec, note = clips.get(slug + ' ' + name, ('', 0, ''))
    rows.append([slug, name, str(angle)+'°', '原點組' if group == 'point-fix' else '標籤組',
                 '通過' if a['walk'] == 'True' else '遮罩阻擋',
                 '傳送' if r['portal'] else '通過' if r['pass'] else '受阻',
                 details(r, a), a['start'], ' / '.join(f'{v:.3f}' for v in r['path'][0]),
                 round(100*r['forward'], 1), round(100*r['lateral'], 1),
                 a['body'], a['liveHits'], 0, a['video'], url(code, sec), note, '未取得'])
fields = ['地圖','地名','方向','組別','原判定','重測','判讀','原起點 XYZ','重測起點 XYZ',
          '前進 cm','最大側移 cm','原接觸物','原重疊次數','新重疊次數','區域影片','補充影片','畫面內容','同點同向遊戲軌跡']
with (out/'walkability-179.csv').open('w', encoding='utf-8-sig', newline='') as f:
    csv.writer(f).writerows([fields] + rows)


def link(href, label):
    return f'<a href="{escape(href)}" target="_blank" rel="noopener">{escape(label)}</a>' if href else ''


passed, blocked, portal = [sum(row[5] == status for row in rows) for status in ('通過','受阻','傳送')]
html = f"""<!doctype html><html lang="zh-Hant"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>行走複驗 · 179 個方向</title>
<style>body{{font:16px/1.6 system-ui;color:#172f3a;margin:3vw;background:#f3f6f6}}
a{{color:#006965}}table{{border-collapse:collapse;background:white;width:100%;font-size:14px}}
td,th{{text-align:left;padding:10px;border-bottom:1px solid #dae5e7;white-space:nowrap}}
th{{position:sticky;top:0;background:#153743;color:white}}tr:hover{{background:#e6f7f3}}
input,button{{padding:8px;margin:4px;font:inherit}}button{{cursor:pointer}}b{{color:#996010}}
</style><h1>行走複驗 · 179 個方向</h1>
<h2>戰術板模擬　{passed} 通過　{blocked} 受阻　{portal} 傳送</h2>
<p>13 張地圖，59 個地名。兩組重複測點保留，原始座標和方向去重後共 162 組。
{sum(r['invalid'] for r in after)} 筆舊站位無效，改點結果只適用於新站位。
<b>同起點、同方向的遊戲端軌跡確認 0 / 179。</b>影片可看地標或動作，版本可能不同。</p>
<p>站立慢走最多 60 次更新，前進至少 100 cm、最大側移不超過 15 cm 且落地才算通過。
座標以公尺表示，Y 為高度，0° 朝 +X，90° 朝 +Z。
在 4,800 組模擬中，針對本表及判定變動或換點的 {len(check)} 組共檢查 {samples:,} 個位置，
半徑 31 cm、高 2 m、略過腳底 43 cm 的圓柱與匯出的玩家碰撞體無重疊。未涵蓋取樣間隙或遊戲動態物件。</p>
<p>另見 {link(url('m3iYl37Iv2g',34),'Bind 出口開門（剪接）')}、
{link(url('GR2Nw_KNQu4',27),'Pearl B Ramp 靜態視角')}。
Breeze {link(url('QRKCJZDMe6Y',1026),'石牆片段')}無法定位拱門，
Summit {link(url('rRu2vb0b2Oo',78),'B Site')}地名不符，兩段均排除。
<a href="walkability-179.csv">下載完整 CSV</a></p>
<input placeholder="搜尋地圖、地名或角度" oninput="filterRows(this.value)" id="q">
<button onclick="choose('遮罩阻擋')">原遮罩阻擋</button><button onclick="choose('受阻')">重測受阻</button>
<button onclick="choose('舊點')">更換起點</button><button onclick="choose('')">全部</button> <span id="count">179</span> 筆
<div style="overflow:auto;max-height:68vh"><table><thead><tr>"""
html += ''.join(f'<th>{s}</th>' for s in fields[:11]+['區域影片','補充影片'])+'</tr></thead><tbody>'
for row in rows:
    cells = [escape(str(v)) for v in row[:11]] + [link(row[14], '觀看'),link(row[15],row[16])]
    html += '<tr>'+''.join(f'<td>{s}</td>' for s in cells)+'</tr>'
html += """</tbody></table></div><script>
function filterRows(q){let n=0;for(const r of document.querySelectorAll('tbody tr')){
r.hidden=!r.textContent.toLowerCase().includes(q.trim().toLowerCase());if(!r.hidden)n++}
document.getElementById('count').textContent=n}
function choose(q){document.getElementById('q').value=q;filterRows(q)}
</script></html>"""
(out/'walkability-179.html').write_text(html, encoding='utf8')
print(len(check), samples, passed, blocked, portal)
