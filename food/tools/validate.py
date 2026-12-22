#!/usr/bin/env python3
"""檢查店家資料是否正確：python3 tools/validate.py
會檢查：id 重複、必要欄位、座標範圍、類型是否在 typeOrder 裡、店名重複。"""
import json, sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
towns = json.loads((root / 'towns/index.json').read_text(encoding='utf-8'))
bad = 0
allids = set()
for t in towns:
    if not t.get('count', 1): continue
    p = root / 'towns' / t['id'] / 'stores.json'
    d = json.loads(p.read_text(encoding='utf-8'))
    ids, names = set(), set()
    order = d.get('typeOrder', [])
    for s in d['stores']:
        where = f"{t['id']}/{s.get('id')}"
        for k in ('id', 'name', 'type'):
            if not s.get(k): print(f'✗ {where} 缺少 {k}'); bad += 1
        if s['id'] in ids or s['id'] in allids: print(f'✗ {where} id 重複'); bad += 1
        allids.add(s['id'])
        if s['name'] in names: print(f'! {where} 店名重複：{s["name"]}')
        ids.add(s['id']); names.add(s['name'])
        if ('lat' in s) != ('lng' in s): print(f'✗ {where} 座標只有一半'); bad += 1
        if 'lat' in s and not (21 < s['lat'] < 26.5 and 118 < s['lng'] < 122.5):
            print(f'✗ {where} 座標不在台灣'); bad += 1
        if order and s['type'] not in order: print(f'! {where} 類型「{s["type"]}」不在 typeOrder')
    placed = sum('lat' in s for s in d['stores'])
    if t.get('count') is not None and t['count'] != len(d['stores']): print(f"✗ {t['id']} index.json 的 count 與實際家數不同"); bad += 1
    print(f"{t['name']}：{len(d['stores'])} 家，已標位置 {placed} 家")
sys.exit(1 if bad else 0)
