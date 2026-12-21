import json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from audio_env import onset_env
import paths as P

HERE = os.path.dirname(__file__)
WARP = json.load(open(os.path.join(HERE, 'warp.json'), encoding='utf-8'))
files = {sid: P.SONGS[sid]['mp3'] for sid in P.SONGS}
charts = json.load(open(os.path.join(P.BUILD, 'charts_final.json'), encoding='utf-8'))

for sid, c in charts.items():
    if WARP.get(sid, {}).get('source') == 'audio':
        # the notes are onset peaks already, snapping could pull them onto a
        # neighbour 80 ms away; only enforce the per-lane spacing
        for diff, ch in c['charts'].items():
            rows = sorted(ch['notes'], key=lambda r: (r[0], r[1]))
            lane_last, keep = {}, []
            min_gap = {'easy': 0.40, 'normal': 0.22, 'hard': 0.12}[diff]
            for r in rows:
                ll = lane_last.get(r[1], -1e9)
                if r[0] / 1000.0 - ll < min_gap:
                    continue
                lane_last[r[1]] = r[0] / 1000.0
                keep.append(r)
            ch['notes'] = keep
        print(sid, 'audio-driven, spacing only', {d: len(v['notes']) for d, v in c['charts'].items()})
        continue
    env, dt = onset_env(files[sid])
    # local onset peaks
    peaks = []
    for i in range(1, len(env) - 1):
        if env[i] > env[i - 1] and env[i] >= env[i + 1] and env[i] > 0:
            peaks.append((i * dt, float(env[i])))
    peaks = np.array(peaks)
    strong = peaks[peaks[:, 1] > np.percentile(peaks[:, 1], 55)]

    for diff, ch in c['charts'].items():
        snapped = []
        for t_ms, lane, typ, hold in ch['notes']:
            t = t_ms / 1000.0
            lo, hi = np.searchsorted(strong[:, 0], [t - 0.09, t + 0.09])
            seg = strong[lo:hi]
            if len(seg):
                k = int(np.argmax(seg[:, 1]))
                nt = float(seg[k, 0])
                if abs(nt - t) <= 0.09:
                    t = nt
            snapped.append([int(round(t * 1000)), lane, typ, hold])
        snapped.sort(key=lambda r: (r[0], r[1]))
        lane_last, keep = {}, []
        min_gap = {'easy': 0.40, 'normal': 0.22, 'hard': 0.12}[diff]
        for r in snapped:
            ll = lane_last.get(r[1], -1e9)
            if r[0] / 1000.0 - ll < min_gap:
                continue
            lane_last[r[1]] = r[0] / 1000.0
            keep.append(r)
        ch['notes'] = keep
    print(sid, {d: len(v['notes']) for d, v in c['charts'].items()})

json.dump(charts, open(os.path.join(P.BUILD, 'charts_final.json'), 'w', encoding='utf-8'), ensure_ascii=False)
print('snapped')
