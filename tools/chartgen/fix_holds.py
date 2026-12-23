# Final safety pass on the generated charts.
#  * a long note must end well before the next tap of the same lane (= one key
#    can't be tapped while it is still held), so trim the tail or drop the tap
#  * two taps of one lane need at least 0.10s of air between them
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import paths as P

LANES = 4
MIN_HOLD = 0.24      # a hold trimmed below this is not worth keeping
AIR = 0.10           # clear space after a hold / between two taps

charts = json.load(open(os.path.join(P.BUILD, 'charts_final.json'), encoding='utf-8'))

for sid, c in charts.items():
    dur_ms = int(c['duration'] * 1000)
    for diff, ch in c['charts'].items():
        rows = sorted(ch['notes'], key=lambda r: (r[0], r[1]))
        out = []
        lane_idx = [-1] * LANES
        lane_free = [-1e9] * LANES
        per_time = {}
        for t_ms, lane, typ, hold in rows:
            lane = max(0, min(LANES - 1, int(lane)))
            t = t_ms / 1000.0
            if per_time.get(t_ms, 0) >= 2:                  # four-key charts stop at a double
                continue
            h = (max(0, int(hold)) / 1000.0) if typ else 0.0
            if t < lane_free[lane]:
                prev = out[lane_idx[lane]] if lane_idx[lane] >= 0 else None
                if prev is not None and prev[2] == 1:
                    want = t - AIR - prev[0] / 1000.0
                    if want >= MIN_HOLD:
                        prev[3] = int(round(want * 1000))   # trim the tail
                        lane_free[lane] = t
                    else:
                        continue                            # the hold masks this tap
                else:
                    continue                                # two taps too close
            h_ms = min(int(round(h * 1000)), max(0, dur_ms - t_ms)) if typ else 0
            out.append([t_ms, lane, 1 if h_ms > 0 else 0, h_ms])
            per_time[t_ms] = per_time.get(t_ms, 0) + 1
            lane_idx[lane] = len(out) - 1
            lane_free[lane] = t + (h_ms / 1000.0 + AIR if h_ms else AIR)
        out.sort(key=lambda r: (r[0], r[1]))
        ch['notes'] = out
        print(sid, diff, 'notes', len(out), 'holds', sum(1 for r in out if r[2]))

json.dump(charts, open(os.path.join(P.BUILD, 'charts_final.json'), 'w', encoding='utf-8'), ensure_ascii=False)
print('holds fixed')
