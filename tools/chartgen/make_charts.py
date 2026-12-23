# Generate rhythm-game charts from MIDI notes warped onto the MP3 timeline.
# 4-key fixed-lane (4K) output: the pitch range is cut into quartiles, low notes
# land on the left column and high notes on the right, sustained notes become
# holds whenever the lane stays free for their length.
import json, os, sys, math, random
sys.path.insert(0, os.path.dirname(__file__))
from midi_parse import build
import paths as P

LANES = 4

HERE = os.path.dirname(__file__)
WARP = json.load(open(os.path.join(HERE, 'warp.json'), encoding='utf-8'))

SONGS = [
    dict(id='badapple', mid=P.SONGS['badapple']['mid'],
         title='Bad Apple!!', artist='Touhou Project', mp3name='badapple.mp3',
         diff_levels={'easy': 3, 'normal': 6, 'hard': 9}),
    dict(id='bones', mid=P.SONGS['bones']['mid'],
         title='Bones', artist='Imagine Dragon', mp3name='bones.mp3',
         diff_levels={'easy': 3, 'normal': 6, 'hard': 9}),
    dict(id='huangtangyao', mid=P.SONGS['huangtangyao']['mid'],
         title='荒唐谣', artist='DOUDOU', mp3name='huangtangyao.mp3',
         diff_levels={'easy': 3, 'normal': 6, 'hard': 9}),
    dict(id='badapple_orig', mid=P.SONGS['badapple_orig']['mid'],
         title='Bad Apple!! (Original)', artist='Touhou Project',
         mp3name='badapple_orig.mp3',
         diff_levels={'easy': 4, 'normal': 7, 'hard': 9},
         # dense fan arrangement: pick the group's middle-register note instead
         # of the top pitch, so the bass/guitar registers still reach the lanes
         pick='median',
         diff_cfg={'hard': {'gap': 0.18}},
         # the recording opens on a drum-only intro before the melody enters:
         # lay the kick/clap/crash hits down as intro taps
         intro_drums=True),
    dict(id='leyixiaolao', mid=P.SONGS['leyixiaolao']['mid'],
         title='乐意效劳', artist='こっちのけんと', mp3name='leyixiaolao.mp3',
         diff_levels={'easy': 4, 'normal': 7, 'hard': 9},
         # wide stacked chords: take the group's middle-register note so the
         # low register reaches the lanes instead of every stack going high
         pick='median'),
    dict(id='huanleansi', mid=P.SONGS['huanleansi']['mid'],
         title='欢欢乐乐安乐死', artist='ぺぽよ', mp3name='huanleansi.mp3',
         diff_levels={'easy': 4, 'normal': 7, 'hard': 9},
         # dense six-note stacks: pick the group median so the register spreads
         pick='median'),
]

# gap      : min spacing between two consecutive onsets (audio seconds, any lane)
# lane_gap : min spacing between two taps in the same lane
# hold     : note length (in audio seconds) from which a hold may start
# maxhold  : hard cap on hold length
# holdshare: share of the notes that may become holds (audio-driven songs only)
DIFF = {
    'easy':   dict(gap=0.46, lane_gap=0.46, maxchord=1, hold=0.50, maxhold=1.30, holdshare=0.30),
    'normal': dict(gap=0.24, lane_gap=0.26, maxchord=1, hold=0.38, maxhold=1.55, holdshare=0.26),
    'hard':   dict(gap=0.12, lane_gap=0.15, maxchord=2, hold=0.32, maxhold=1.80, holdshare=0.22),
}

def warp_fn(song_id):
    w = WARP[song_id]
    pts = w['points']
    gscale, goff = w['gscale'], w['goff']

    def fn(t_midi):
        a = t_midi * gscale + goff
        # interpolate drift delta by audio time
        if not pts:
            return a
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        if a <= xs[0]:
            d = ys[0]
        elif a >= xs[-1]:
            d = ys[-1]
        else:
            for i in range(len(xs) - 1):
                if xs[i] <= a <= xs[i + 1]:
                    k = (a - xs[i]) / max(1e-6, xs[i + 1] - xs[i])
                    d = ys[i] + k * (ys[i + 1] - ys[i])
                    break
        return a + d
    return fn


# GM percussion keys kept as intro taps, mapped to a synthetic pitch so the
# quartile lane placer spreads the role across the columns. Shaker/conga/hat
# noise stays out of the chart.
GM_DRUM = {
    35: 'kick', 36: 'kick', 38: 'snare', 39: 'clap', 40: 'snare',
    49: 'crash',
}
DRUM_PITCH = {'kick': 30, 'snare': 50, 'clap': 50, 'crash': 70}


def load_notes(mid, song=None):
    meta, notes, _, _ = build(mid)
    # GM percussion is channel 10 (index 9): drum hits are rhythm, not melody,
    # and must not be pitched onto the four lanes
    melody = [n for n in notes if n['ch'] != 9]
    if not song or not song.get('intro_drums'):
        return meta, melody
    first = min((n['t'] for n in melody), default=1e9)
    out = list(melody)
    for n in notes:
        if n['ch'] != 9 or n['t'] >= first:
            continue
        role = GM_DRUM.get(n['p'])
        if role not in DRUM_PITCH:
            continue
        out.append(dict(n, p=DRUM_PITCH[role], d=0.02, role=role))
    return meta, out


def dedupe(notes):
    out = []
    for n in sorted(notes, key=lambda n: (n['t'], n['p'])):
        dup = False
        for m in out[-6:]:
            if abs(m['t'] - n['t']) < 0.035 and m['p'] == n['p']:
                dup = True
                break
        if not dup:
            out.append(dict(n))
    return out


def group_chords(notes, tol=0.045):
    groups = []
    for n in sorted(notes, key=lambda n: n['t']):
        if groups and n['t'] - groups[-1][0]['t'] <= tol:
            groups[-1].append(n)
        else:
            groups.append([n])
    return groups


def chart_for(notes, dur, diff, hold_thresh=None):
    cfg = dict(DIFF[diff])
    for k, v in (SONGS_CUR.get('diff_cfg', {}).get(diff) or {}).items():
        cfg[k] = v
    hs = cfg['hold'] if hold_thresh is None else hold_thresh
    groups = group_chords(notes)
    wf = warp_fn(SONGS_CUR['id'])

    # pitch no longer maps to a fixed left/right column: a per-song seeded
    # permutation scrambles the quartile -> lane assignment, so the melody's
    # low register and high register are not pinned to two fixed tracks.
    rng = random.Random(sum(ord(c) for c in SONGS_CUR['id']))
    perm = list(range(LANES))
    rng.shuffle(perm)

    # 1. onsets on the audio timeline; hard keeps a second note for real chords
    events = []
    last_at = -1e9
    for g in groups:
        at = wf(g[0]['t'])
        if at - last_at < cfg['gap']:
            continue
        if SONGS_CUR.get('pick', 'high') == 'median':
            # group representative: the pitch nearest the group median, so a
            # stacked chord does not always hand the lane to its top note
            mp = sorted(n['p'] for n in g)[len(g) // 2]
            g2 = sorted(g, key=lambda n: (-n['v'], abs(n['p'] - mp)))
        else:
            g2 = sorted(g, key=lambda n: (-n['v'], -n['p']))
        seen, keep = set(), []
        for n in g2:
            if n['p'] in seen:
                continue
            seen.add(n['p'])
            keep.append(dict(at=at, p=n['p'], d=n['d'], v=n['v'], role=n.get('role')))
            if len(keep) >= cfg['maxchord']:
                break
        keep.sort(key=lambda n: n['p'])
        events.append(keep)
        last_at = at

    events = [e for e in events if 0.3 <= e[0]['at'] <= dur - 1.2]

    # column by pitch rank over the notes this difficulty keeps: ranks are
    # handed out per occurrence, so a repeated pitch still walks across the
    # columns; the quartile itself is then handed to the shuffled permutation.
    ps = sorted(n['p'] for ev in events for n in ev)
    total = max(1, len(ps))
    buckets = {}
    for i, p in enumerate(ps):
        buckets.setdefault(p, []).append(i)
    used = {}

    def lane_of(p):
        lst = buckets.get(p)
        if not lst:
            return 0
        k = used.get(p, 0)
        used[p] = k + 1
        rank = lst[min(k, len(lst) - 1)]
        q = min(LANES - 1, LANES * rank // total)
        return perm[q]

    # 2. lanes: a chord puts its low note on the outer left column and its high
    #    note on the outer right one (inner columns for close intervals, and the
    #    pairs alternate so one hand is not hammered all song);
    #    single notes follow the pitch quartiles and step off a lane that just
    #    fired twice, so nothing turns into a lane jack
    lane_free = [0.0] * LANES
    seq = []
    run, last_lane = 0, -1
    prev_at, prev_chord = -1e9, False
    chord_flip, last_chord_at = 0, -1e9
    PAIRS = [(0, 3), (1, 2)]
    # intro drum taps place by role: kick/crash on the outer columns, clap/snare
    # on the inner ones, alternating sides so neither hand is hammered
    ROLE_PREF = {'kick': [0, 3], 'clap': [1, 2], 'snare': [1, 2], 'crash': [0, 3]}
    role_flip = {r: 0 for r in ROLE_PREF}
    for ev in events:
        at = ev[0]['at']
        drum = bool(ev[0].get('role'))
        # the loudest note carries the melody; that pitch decides the column when
        # the chord cannot be played (both hands busy, or too close to the last)
        loud = max(ev, key=lambda n: (n['v'], n['p']))
        base = lane_of(loud['p'])
        # a chord is an accent, not the default: at most one every 0.6s
        chord = (len(ev) > 1 and at - prev_at >= 0.26 and not prev_chord
                 and at - last_chord_at >= 0.9)

        placed = []
        if chord and drum and len(ev) == 2:
            lo, hi = ev[0], ev[-1]
            sides = [(0, 1), (3, 2)]
            pair = sides[chord_flip]
            if at >= lane_free[pair[0]] and at >= lane_free[pair[1]]:
                if rng.random() < 0.5:
                    placed = [(pair[0], lo), (pair[1], hi)]
                else:
                    placed = [(pair[0], hi), (pair[1], lo)]
                chord_flip ^= 1
                last_chord_at = at
        elif chord:
            lo, hi = ev[0], ev[-1]
            pairs = [PAIRS[chord_flip], PAIRS[chord_flip ^ 1]]
            for pair in pairs:
                if at >= lane_free[pair[0]] and at >= lane_free[pair[1]]:
                    if rng.random() < 0.5:
                        placed = [(pair[0], lo), (pair[1], hi)]
                    else:
                        placed = [(pair[0], hi), (pair[1], lo)]
                    chord_flip ^= 1
                    last_chord_at = at
                    break
        if not placed:
            if drum:
                pref = ROLE_PREF[loud['role']][role_flip[loud['role']]]
                order = sorted(range(LANES), key=lambda l: (abs(l - pref), l))
            else:
                rest = [l for l in range(LANES) if l != base]
                rng.shuffle(rest)
                order = [base] + rest
            if run >= 2 and last_lane >= 0:
                order = [l for l in order if l != last_lane] + [last_lane]
            lane = None
            for l in order:
                if at >= lane_free[l]:
                    lane = l
                    break
            if lane is None:
                continue
            placed = [(lane, loud)]
            if drum:
                role_flip[loud['role']] ^= 1

        for lane, n in placed:
            lane_free[lane] = at + cfg['lane_gap']
            seq.append(dict(at=at, lane=lane, p=n['p'], d=n['d'], v=n['v'],
                            chord=len(placed) > 1))
            run = run + 1 if lane == last_lane else 1
            last_lane = lane
        prev_at, prev_chord = at, len(placed) > 1

    # 3. holds: a sustained note becomes a long note while its lane stays clear
    for n in seq:
        n['type'], n['dur'] = 0, 0.0
    by_lane = {}
    for i, n in enumerate(seq):
        by_lane.setdefault(n['lane'], []).append(i)
    gscale = WARP[SONGS_CUR['id']]['gscale']
    for lane, idxs in by_lane.items():
        for k, i in enumerate(idxs):
            n = seq[i]
            if n['chord']:
                continue                          # chords stay taps, both hands are busy
            d = min(n['d'] * gscale, cfg['maxhold'])
            if d < hs:
                continue
            if k + 1 < len(idxs):
                nxt = seq[idxs[k + 1]]['at']
                if nxt < n['at'] + d + 0.12:
                    d = nxt - n['at'] - 0.12      # keep the tail clear of the next tap
            if d >= hs:
                n['type'], n['dur'] = 1, round(d, 3)

    out = []
    for n in seq:
        out.append([int(round(n['at'] * 1000)), int(n['lane']), int(n['type']),
                    int(round(n['dur'] * 1000)) if n['type'] else 0])
    out.sort(key=lambda r: (r[0], r[1]))
    return out


chart_files = {}
for s in SONGS:
    SONGS_CUR = s
    globals()['SONGS_CUR'] = s
    src = WARP[s['id']].get('source', 'midi')
    dur = WARP[s['id']]['duration']
    if src == 'audio':
        engine = WARP[s['id']].get('engine', 'audio')
        if engine == 'audio2':
            import make_charts_audio2 as ac2
            an = ac2.analyze(P.SONGS[s['id']]['mp3'],
                             sensitivity=WARP[s['id']].get('sensitivity', 1.35))
            charts = {}
            for diff in ('easy', 'normal', 'hard'):
                arr = ac2.chart(an, ac2.DIFF2[diff], dur,
                                seed=sum(ord(ch) for ch in s['id']))
                charts[diff] = {'level': s['diff_levels'][diff], 'notes': arr}
                lanes = [sum(1 for r in arr if r[1] == l) for l in range(LANES)]
                print(s['id'], diff, 'notes', len(arr), 'density %.2f/s' % (len(arr) / dur),
                      'holds', sum(1 for r in arr if r[2]),
                      'lanes', lanes, 'last', round(arr[-1][0] / 1000, 1))
            bpm = an['bpm']
            chart_files[s['id']] = {
                'id': s['id'], 'title': s['title'], 'artist': s['artist'], 'audio': s['mp3name'],
                'duration': round(dur, 3), 'bpm': round(bpm, 1),
                'charts': charts,
            }
            continue
        import make_charts_audio as audiochart
        an = audiochart.analyze(P.SONGS[s['id']]['mp3'],
                                sensitivity=WARP[s['id']].get('sensitivity', 1.35))
        charts = {}
        # onset timestamps sit a few tens of ms before the spectral-flux peak,
        # so audio charts take the same constant goff correction
        agoff = WARP[s['id']].get('goff', 0.0) * 1000.0
        for diff in ('easy', 'normal', 'hard'):
            cfg = dict(DIFF[diff])
            arr = audiochart.chart(an, cfg, dur, cfg['hold'], cfg['holdshare'],
                                   seed=sum(ord(ch) for ch in s['id']))
            if agoff:
                arr = [[r[0] + agoff] + list(r[1:]) for r in arr]
            charts[diff] = {'level': s['diff_levels'][diff], 'notes': arr}
            lanes = [sum(1 for r in arr if r[1] == l) for l in range(LANES)]
            print(s['id'], diff, 'notes', len(arr), 'density %.2f/s' % (len(arr) / dur),
                  'holds', sum(1 for r in arr if r[2]),
                  'lanes', lanes, 'last', round(arr[-1][0] / 1000, 1))
        bpm = an['bpm']
    else:
        meta, notes = load_notes(s['mid'], s)
        notes = dedupe(notes)
        charts = {}
        for diff in ('easy', 'normal', 'hard'):
            arr = chart_for(notes, dur, diff)
            # long notes are part of the design: relax the threshold until they show up
            thresh = DIFF[diff]['hold']
            tries = 0
            while sum(1 for r in arr if r[2]) < 4 and tries < 5:
                thresh -= 0.05
                tries += 1
                arr = chart_for(notes, dur, diff, hold_thresh=max(0.20, thresh))
            charts[diff] = {'level': s['diff_levels'][diff], 'notes': arr}
            lanes = [sum(1 for r in arr if r[1] == l) for l in range(LANES)]
            dens = len(arr) / dur
            print(s['id'], diff, 'notes', len(arr), 'density %.2f/s' % dens,
                  'holds', sum(1 for r in arr if r[2]),
                  'lanes', lanes, 'last', round(arr[-1][0] / 1000, 1))
        bpm = round(meta['bpm'] / WARP[s['id']]['gscale'], 1)
    chart_files[s['id']] = {
        'id': s['id'], 'title': s['title'], 'artist': s['artist'], 'audio': s['mp3name'],
        'duration': round(dur, 3), 'bpm': bpm,
        'charts': charts,
    }

for sid, data in chart_files.items():
    n_notes = {k: len(v['notes']) for k, v in data['charts'].items()}
    print(sid, 'total', n_notes)
json.dump(chart_files, open(os.path.join(P.BUILD, 'charts_raw.json'), 'w', encoding='utf-8'), ensure_ascii=False)
print('written build/charts_raw.json')

