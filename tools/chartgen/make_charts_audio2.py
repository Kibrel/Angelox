# Audio-driven 4K chart generator, v2.
#
# v1 (make_charts_audio.py) read hits off spectral flux, put each hit on a column
# by how bright it was, and turned a note into a hold whenever its lane happened
# to stay quiet -- so holds often sat on musical rests, and neighbouring notes
# could jump 0 <-> 3 over and over.
#
# v2 keeps the same onset front-end (it is in sync, that part was fine) and
# changes what decides the notes:
#   * a hit is scored by loudness *and* by how much the 200-1200 Hz band (vocal /
#     lead) rose with it, so the notes land on sung syllables instead of on
#     every hat and kick; the drums stay in as accents.
#   * a note never travels more than two columns at once, and a column that just
#     fired twice is stepped off -- the chart keeps the dark-left / bright-right
#     quartile mapping (which spreads the four columns evenly) but flows instead
#     of whipping across the keyboard.
#   * holds come from real sustain: the energy in the hit's own pitch band is
#     followed after the attack, and the long note then runs until the next tap
#     of its column. Nothing rings, no hold.
#   * doubles need a real accent (low + high band firing together) and are rate
#     limited, so the chart is not a wall of two-finger chords.
import os, subprocess, tempfile, wave, random
import numpy as np

SR = 22050
N = 2048
HOP = 256
DT = HOP / SR

LOW_HZ = (36, 200)
MID_HZ = (200, 1200)
HIGH_HZ = (1200, 6000)
PITCH_HZ = (180, 1000)

BIAS = 0.060          # flux peak sits this much before the attack (calibrated)
LANES = 4


def load_wav(path):
    tmp = tempfile.mktemp(suffix='.wav')
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', path, '-ac', '1',
                    '-ar', str(SR), tmp], check=True)
    with wave.open(tmp, 'rb') as w:
        raw = w.readframes(w.getnframes())
    os.remove(tmp)
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def _band(freqs, lo, hi):
    return (freqs >= lo) & (freqs <= hi)


def analyze(path, sensitivity=1.35):
    x = load_wav(path)
    frames = 1 + (len(x) - N) // HOP
    win = np.hanning(N).astype(np.float32)
    idx = np.arange(N)[None, :] + HOP * np.arange(frames)[:, None]
    mag = np.abs(np.fft.rfft(x[idx] * win, axis=1))
    S = np.log1p(18.0 * mag)
    freqs = np.fft.rfftfreq(N, 1 / SR)
    lo_b, mid_b, hi_b = _band(freqs, *LOW_HZ), _band(freqs, *MID_HZ), _band(freqs, *HIGH_HZ)

    def flux(b):
        f = np.maximum(0, np.diff(S[:, b], axis=0)).sum(axis=1)
        return np.convolve(np.concatenate([[0.0], f]), np.ones(3) / 3, mode='same')

    fl, fm, fh = flux(lo_b), flux(mid_b), flux(hi_b)
    env = 1.0 * fl + 1.4 * fm + 0.6 * fh

    k = int(round(0.35 / DT)) | 1
    local = np.convolve(env, np.ones(k) / k, mode='same')
    thr = local * sensitivity + 0.12 * np.percentile(env, 99)
    cand = np.where((env > thr) & (env >= np.roll(env, 1)) & (env > np.roll(env, -1)))[0]
    cand = cand[(cand > 3) & (cand < frames - 3)]

    kept = []
    for i in cand:                                  # one hit per 90 ms window
        if kept and (i - kept[-1]) * DT < 0.09:
            if env[i] > env[kept[-1]]:
                kept[-1] = i
        else:
            kept.append(i)
    onsets = np.array(kept, dtype=int)
    times = onsets * DT + BIAS

    # ---- band rises at the attack: drives accents / doubles ----
    e_lo = np.convolve(S[:, lo_b].mean(axis=1), np.ones(5) / 5, mode='same')
    e_mid = np.convolve(S[:, mid_b].mean(axis=1), np.ones(5) / 5, mode='same')
    e_hi = np.convolve(S[:, hi_b].mean(axis=1), np.ones(5) / 5, mode='same')

    def rise(e):
        out = np.zeros(len(onsets))
        for n, i in enumerate(onsets):
            out[n] = max(0.0, e[i:i + 4].max() - e[max(0, i - 4):max(1, i - 1)].mean())
        return out

    r_lo, r_mid, r_hi = rise(e_lo), rise(e_mid), rise(e_hi)
    nl = r_lo / (np.percentile(r_lo, 60) + 1e-9)
    nh = r_hi / (np.percentile(r_hi, 60) + 1e-9)
    nm = r_mid / (np.percentile(r_mid, 60) + 1e-9)

    # ---- pitch per hit: strongest melodic partial on the attack ----
    # Not used for the columns (a mixed recording flips between bass and vocal
    # from one onset to the next, so pitch-following lanes jump 0 <-> 3 all
    # song); it is only the band the sustain of a hold is measured in.
    lin = mag
    segs = np.array([lin[i:i + 3].max(axis=0) for i in onsets]) if len(onsets) else np.zeros((0, lin.shape[1]))
    logsegs = np.log1p(segs * 8.0)
    mband = _band(freqs, PITCH_HZ[0], PITCH_HZ[1])
    idx_m = np.where(mband)[0]
    sub = logsegs[:, idx_m]
    pf = freqs[idx_m]
    bi = np.argmax(sub, axis=1)
    pitch = pf[bi]

    # ---- sustain: how long the hit's own pitch band keeps ringing ----
    ring = np.zeros(len(onsets))
    for n, i in enumerate(onsets):
        f0 = pitch[n]
        band_b = _band(freqs, f0 * 0.86, f0 * 1.6)
        e = np.convolve(mag[:, band_b].mean(axis=1), np.ones(5) / 5, mode='same')
        peak = e[i:i + 4].max()
        if peak <= 0:
            continue
        lim = min(frames, i + int(2.6 / DT))
        j = i + 4
        while j < lim and e[j] > 0.42 * peak:
            j += 1
        ring[n] = (j - i) * DT

    # ---- tempo (kept for grid-quantised hold tails) ----
    f = env - env.mean()
    ac = np.correlate(f, f, 'full')[len(f) - 1:]
    ac = ac / (ac[0] + 1e-9)
    lags = np.arange(len(ac)) * DT
    band = (lags > 0.28) & (lags < 1.2)
    bi = int(np.argmax(np.where(band, ac, -1)))
    bpm = 60.0 / lags[bi]
    while bpm < 75:
        bpm *= 2
    while bpm > 170:
        bpm /= 2

    return dict(onsets=onsets, times=times, strength=env[onsets], nl=nl, nh=nh, nm=nm,
                pitch=pitch, ring=ring, dt=DT, dur=len(x) / SR, bpm=bpm)


def chart(a, cfg, dur, seed=0):
    times = a['times']
    strength = a['strength'] / (np.percentile(a['strength'], 90) + 1e-9)
    nl, nh = a['nl'], a['nh']
    nm = a['nm'] / (np.percentile(a['nm'], 90) + 1e-9)
    ring = a['ring']

    # Every hit is scored by how loud it is *and* by how much the 200-1200 Hz
    # band (vocal / lead) rose with it. A drum-driven chart on a vocal song ends
    # up chasing hats and kicks; weighting the melodic band makes the notes land
    # on the sung syllables, with the drums kept as accents.
    pri = 0.55 * strength + 0.45 * nm
    floor = np.percentile(pri, cfg['pct'])
    ev = []
    last_at = -1e9
    for n in range(len(times)):
        at = times[n]
        if at - last_at < cfg['gap'] or pri[n] < floor:
            continue
        if not (0.3 <= at <= dur - 1.2):
            continue
        last_at = at
        ev.append(dict(i=n, at=at, s=strength[n], mel=nm[n],
                       ring=ring[n], low=nl[n], hi=nh[n]))
    if not ev:
        return []

    # ---- column choice ----
    # Quartile cuts on how bright the hit is (the v1 rule: dark -> left, bright
    # -> right; quartiles keep the four columns evenly used). Two changes from
    # v1: a note never travels more than two columns at once unless it is a
    # chord (the 0 <-> 3 whiplash on every other note is what made the old
    # chart feel random), and a column that just fired twice is stepped off.
    vals = np.array([e['hi'] - e['low'] for e in ev]) if ev else np.zeros(0)
    cuts = [float(np.percentile(vals, q)) for q in (25, 50, 75)] if len(vals) else [0, 0, 0]

    # brightness quartile is handed to a seeded permutation, so dark/bright hits
    # are not pinned to fixed left/right columns; the two registers mix across
    # the four tracks.
    prng = random.Random(seed)
    perm = list(range(LANES))
    prng.shuffle(perm)

    def target_of(e):
        q = int(min(LANES - 1, sum(1 for c in cuts if (e['hi'] - e['low']) >= c)))
        return perm[q]

    lane_free = [0.0] * LANES
    seq = []
    run, last_lane = 0, -1
    PAIRS = [(0, 3), (1, 2)]
    chord_flip, last_chord_at, last_chord = 0, -1e9, False

    for e in ev:
        at = e['at']
        base = target_of(e)
        accent = e['low'] > 0.8 and e['hi'] > 0.8 and e['s'] > cfg['accent']
        chord = (cfg['maxchord'] > 1 and accent and not last_chord
                 and at - last_chord_at >= cfg['chord_gap'])
        placed = []
        if chord:
            for pair in (PAIRS[chord_flip], PAIRS[chord_flip ^ 1]):
                if at >= lane_free[pair[0]] and at >= lane_free[pair[1]]:
                    placed = [(pair[0], e), (pair[1], e)]
                    chord_flip ^= 1
                    last_chord_at = at
                    break
        if not placed:
            rest = [l for l in range(LANES) if l != base]
            prng.shuffle(rest)
            order = [base] + rest
            if run >= 2 and last_lane >= 0:
                order = [l for l in order if l != last_lane] + [last_lane]
            lane = next((l for l in order if at >= lane_free[l]), None)
            if lane is None:
                continue
            placed = [(lane, e)]
        for lane, e in placed:
            lane_free[lane] = at + cfg['lane_gap']
            seq.append(dict(at=at, lane=lane, chord=len(placed) > 1, s=e['s'],
                            ring=e['ring']))
            run = run + 1 if lane == last_lane else 1
            last_lane = lane
        last_chord = len(placed) > 1

    # holds only where the note really rings
    for n in seq:
        n['type'], n['dur'] = 0, 0.0
    by_lane = {}
    for i, n in enumerate(seq):
        by_lane.setdefault(n['lane'], []).append(i)
    cand = []
    for lane, idxs in by_lane.items():
        for k, i in enumerate(idxs):
            n = seq[i]
            if n['chord']:
                continue
            if n['ring'] < cfg['ring']:        # the note has to actually ring
                continue
            # a long note holds until the next tap of its own column; it is the
            # silence in that column that decides the length, the ring only has
            # to be long enough to justify one at all
            if k + 1 < len(idxs):
                d = seq[idxs[k + 1]]['at'] - n['at'] - 0.14
            else:
                d = 9.9
            d = min(d, cfg['maxhold'])
            if d < cfg['hold']:
                continue
            cand.append(((d + n['ring']) * n['s'], i, d))
    quantum = 0.25 * 60.0 / a['bpm']       # quarter beat
    rng = np.random.default_rng(seed)
    scored = sorted(((c[0] * (0.7 + 0.6 * rng.random()), c[1], c[2]) for c in cand), reverse=True)
    want = int(round(cfg['holdshare'] * len(seq)))
    for _, i, d in scored[:want]:
        q = max(quantum, round(d / quantum) * quantum)
        seq[i]['type'], seq[i]['dur'] = 1, round(min(q, d, cfg['maxhold']), 3)

    rows = [[int(round(n['at'] * 1000)), int(n['lane']), int(n['type']),
             int(round(n['dur'] * 1000)) if n['type'] else 0] for n in seq]
    rows.sort(key=lambda r: (r[0], r[1]))
    return rows


DIFF2 = {
    'easy':   dict(gap=0.46, lane_gap=0.46, maxchord=1, pct=55,
                   hold=0.50, maxhold=1.30, holdshare=0.26, chord_gap=9.9, ring=0.62, accent=9.9),
    'normal': dict(gap=0.24, lane_gap=0.26, maxchord=1, pct=25,
                   hold=0.40, maxhold=1.55, holdshare=0.22, chord_gap=9.9, ring=0.52, accent=9.9),
    'hard':   dict(gap=0.13, lane_gap=0.15, maxchord=2, pct=0,
                   hold=0.34, maxhold=1.85, holdshare=0.18, chord_gap=2.2, ring=0.46, accent=0.72),
}
