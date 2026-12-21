import json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from audio_env import onset_env
import paths as P

HERE = os.path.dirname(__file__)
WARP = json.load(open(os.path.join(HERE, 'warp.json'), encoding='utf-8'))
files = {sid: P.SONGS[sid]['mp3'] for sid in P.SONGS}
charts = json.load(open(os.path.join(P.BUILD, 'charts_raw.json'), encoding='utf-8'))

corrections = {}
for sid, c in charts.items():
    if WARP.get(sid, {}).get('source') == 'audio':
        # already generated straight off the recording: nothing to shift
        corrections[sid] = [[0.0, 0.0], [c['duration'], 0.0]]
        print(sid, 'audio-driven, no shift')
        continue
    env, dt = onset_env(files[sid])
    notes = np.array([r[0] for r in c['charts']['normal']['notes']]) / 1000.0
    dur = c['duration']
    WIN, STEP = 24.0, 8.0
    pts = []
    t0 = 0.0
    while t0 < dur:
        sel = notes[(notes >= t0) & (notes < t0 + WIN)]
        if len(sel) >= 10:
            shifts = np.arange(-0.3, 0.301, 0.01)
            best = (-1, 0)
            for s in shifts:
                idx = np.clip(((sel + s) / dt).astype(int), 1, len(env) - 1)
                v = float(np.median(np.maximum(env[idx - 1], env[idx])))
                if v > best[0]:
                    best = (v, s)
            pts.append([t0 + WIN / 2, best[1]])
        t0 += STEP
    if not pts:
        corrections[sid] = [[0.0, 0.0], [dur, 0.0]]
        continue
    xs = np.array([p[0] for p in pts])
    ys = np.array([p[1] for p in pts])
    slopes = []
    for i in range(len(xs)):
        for j in range(i + 1, len(xs)):
            if abs(xs[j] - xs[i]) > 30:
                slopes.append((ys[j] - ys[i]) / (xs[j] - xs[i]))
    b = float(np.median(slopes)) if slopes else 0.0
    a = float(np.median(ys - b * xs))
    a = float(np.clip(a, -0.12, 0.12))
    corrections[sid] = [[0.0, round(a, 3)], [float(dur), round(a + b * dur, 3)]]
    print(sid, 'shift model: start %+.3f end %+.3f  (slope %.5f)' % (a, a + b * dur, b))

def apply_corr(t, corr):
    (_, a0), (_, a1) = corr[0], corr[-1]
    dur = charts_cur['duration']
    return t + (a0 + (a1 - a0) * min(1.0, t / dur)) if dur else t + a0

for sid, c in charts.items():
    charts_cur = c
    corr = corrections[sid]
    for diff, ch in c['charts'].items():
        rows = []
        for t_ms, lane, typ, hold in ch['notes']:
            nt = max(0.0, apply_corr(t_ms / 1000.0, corr))
            rows.append([int(round(nt * 1000)), lane, typ, hold])
        rows.sort(key=lambda r: (r[0], r[1]))
        lane_last = {}
        keep = []
        min_gap = {'easy': 0.40, 'normal': 0.22, 'hard': 0.12}[diff]
        for r in rows:
            ll = lane_last.get(r[1], -1e9)
            if r[0] / 1000.0 - ll < min_gap:
                continue
            lane_last[r[1]] = r[0] / 1000.0
            keep.append(r)
        ch['notes'] = keep
    c['corrections'] = corr

json.dump(charts, open(os.path.join(P.BUILD, 'charts_final.json'), 'w', encoding='utf-8'), ensure_ascii=False)
print('ok', {sid: {d: len(v['notes']) for d, v in c['charts'].items()} for sid, c in charts.items()})
