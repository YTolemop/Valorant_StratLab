"""Explain archived disagreements with fresh motion replays and matched USD probes."""
import json
from collections import Counter
from pathlib import Path

BASE = Path(__file__).resolve().parents[1] / "work/direction-audit"
LABELS = dict(steep="局部陡面", back="背向面", gap="直線中心缺樣", decor="裝飾面",
              head="上方交疊面", side="側面接觸")


def read(path):
    return json.loads(path.read_bytes())


def enrich(rows, write):
    key = lambda slug, item: (slug, item['group'], item['name'], item['j']*45)
    motion = {key(t['id'],t): t for t in read(BASE/'motion.json')}
    scans = {key(slug,t): t for slug in {r['map'] for r in rows} for t in read(BASE/(slug+'.json'))}
    selected = {(r['map'],r['group'],r['name'],r['heading']):r for r in rows if not r['agrees']}
    assert len(selected)==sum(not r['agrees'] for r in rows) and selected.keys()==motion.keys()==scans.keys()
    evidence=[]
    directions=[]
    for k,r in selected.items():
        m=motion[k]
        points=scans[k]['samples']
        assert len(points)==41 and scans[k]['i']==m['i']
        assert not r['unsupported'] and not r['sideHits'] and (r['highestVerticalHitCm'] or 0)<=43
        bad=[(i,q[0]) for i,q in enumerate(points) if q[0][0]!='ok']
        affected=[q[1][0] for q in points if q[1][0]!='ok']
        types=list(dict.fromkeys(s[0] for i,s in bad))
        side=[s for i,s in bad if s[0] in ('head','side')]
        gravel=[(i,s[0]) for i,s in enumerate(points) if len(s[0])>4 and isinstance(s[0][4],dict)]
        action='保留模擬通行'
        if not r['walk']:
            gaps=[s for s in m['probe'] if not s['floors'] and s['excluded'] and not s['volume']]
            assert not bad and gaps and m['restored']['pass'] and not any(s['volume'] for s in m['probe'])
            category='小地圖遮罩截斷'
            detail=f"直線 41 格均通過。{gaps[0]['cm']} cm 起出現被遮罩排除且無站立高度的格子。只補回遮罩排除且通過幾何檢查的地面後，前進 {m['restored']['forward']*100:.2f} cm。"
            action='保留邊界，需實機移動驗證'
        elif not bad:
            assert gravel
            i,s=gravel[0]
            category='碎石下層支撐'
            detail=f"{i*2.5:g} cm 處表層法線 Y 為 {s[4]['rawNy']}，下方 {(s[4]['rawY']-s[1])*100:.2f} cm 有支撐。現行探針已通過全部 41 格。"
        else:
            first=bad[0][0]*2.5
            detail=f"首次異常在 {first:g} cm。固定高度有 {len(bad)} 格異常，改用最近模擬腳高後有 {len(affected)} 格。"
            if not affected:
                category='跟隨腳高後通過'
            elif r['lateralCm']>.1:
                category='側移通過'
            elif len(types)>1:
                category='多種表面異常'
            else:
                category=LABELS[types[0]]
            detail+='固定高度命中'+'、'.join(LABELS[t] for t in types)+'。'
            if side:
                hit=side[0]
                detail+=f"首個{'側向' if hit[0]=='side' else '向上'}接觸為 {hit[-2]}，距射線基準 {hit[-1]*100:.2f} cm。"
        if r['walk']:
            assert all(q[2] is not None for q in points)
            if bad:
                i,hit=bad[0]
                if hit[0] in ('steep','back'):
                    detail+=f"首格法線 Y 為 {hit[2]}，低於 0.64。"
                if hit[0]=='side':
                    ys=[points[n][3] for n,h in bad if h[0]=='side']
                    detail+=f"首格直線地面高 {hit[1]} m，接觸區段對應腳高 {min(ys)} 至 {max(ys)} m。"
                radial=max(points[n][2] for n,h in bad)
                detail+=(f"異常格採用模擬腳高上下 15 cm 搜尋，最遠在半徑 {radial} cm 找到支撐。" if radial else "異常格用模擬腳高上下 15 cm 搜尋時，中心均有支撐。")
            detail+=f"模擬最大側移 {r['lateralCm']} cm，逐步支撐最遠距中心 {r['maxSupportRadiusCm']} cm。"
        if r['highestVerticalHitCm']:
            detail+=f"腳上方最高 {r['highestVerticalHitCm']} cm 有交疊面，未超過 43 cm 階高。"
        r.update(category=category,explanation=detail,action=action)
        directions.append(dict(**r,firstFixedCm=bad[0][0]*2.5 if bad else '',fixedFailures=len(bad),
            fixedTypes=','.join(types),followingFailures=len(affected),recastPass=not bad,
            restoredCm=round(m['restored']['forward']*100,2) if m.get('restored') else '',
            firstMissingFloorCm=next((s['cm'] for s in m['probe'] if not s['floors']),'')))
        for i,(a,b,radius,y) in enumerate(points):
            evidence.append(dict(map=k[0],group=k[1],name=k[2],heading=k[3],distanceCm=i*2.5,
                fixed=a[0],groundY=a[1],normalY=a[2],ground=a[3],obstacle=a[-2] if a[0] in ('side','head') else '',
                distanceToObstacleM=a[-1] if a[0] in ('side','head') else '',nearestFootY=y,
                following=b[0],followingGround=b[3],supportRadiusCm=radius))
    write('direction-audit.csv',directions)
    write('direction-samples.csv',evidence)
    counts=Counter(r['category'] for r in directions)
    unique=len({(r['map'],r['newXYZ'],r['heading']) for r in directions})
    print('direction audit',len(directions),unique,len(evidence),counts)
    same=sum(r['walk']==r['recastPass'] for r in directions)
    return f"兩組共 {len(directions)} 筆差異，按地圖、起點及方向去重後為 {unique} 條。現行直線探針重測後，另有 {same} 筆與模擬一致，仍有 {len(directions)-same} 筆判定不同。"+'、'.join(f'{c} {n} 筆' for c,n in counts.most_common())+'。'
