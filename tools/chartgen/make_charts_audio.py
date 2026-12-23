# Audio-driven 4K chart generator.
#
# Some songs ship with a MIDI that is a different arrangement and cannot be time
# aligned to the recording (chroma correlation stays at the noise floor). For
# those, the chart is read straight off the audio: hits come from spectral flux,
# a hit that fires both halves of the spectrum becomes an outer double note,
# everything else is placed on one of four columns by how bright the hit is, and
# holds are the hits that then sit alone in their lane for a while.
import os, subprocess, tempfile, wave, random
import numpy as np

SR = 22050
N = 2048
HOP = 256
DT = HOP / SR

LOW_HZ = (36, 230)     # kick / bass / low piano
HIGH_HZ = (230, 5200)  # melody / vocal / snare body

# A hit reaches the flux peak about one window early (the frame only has to
# overlap the attack to light up). Calibrated on synthetic clicks: the raw
# 2048-sample envelope reports hits ~0.072 s early, the attack sits 0.012 s
# later than the corrected time.
BIAS = 0.060


def load_wav(path):
    tmp = tempfile.mktemp(suffix='.wav')
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', path, '-ac', '1',
                    '-ar', str(SR), tmp], check=True)
    with wave.open(tmp, 'rb') as w:
        raw = w.readframes(w.getnframes())
    os.remove(tmp)
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def analyze(path, sensitivity=1.35):
    x = load_wav(path)
    frames = 1 + (len(x) - N) // HOP
    win = np.hanning(N).astype(np.float32)
    idx = np.arange(N)[None, :] + HOP * np.arange(frames)[:, None]
    S = np.abs(np.fft.rfft(x[idx] * win, axis=1))
    S = np.log1p(18.0 * S)                        # compress: quiet detail still counts
    freqs = np.fft.rfftfreq(N, 1 / SR)
    lo_bins = (freqs >= LOW_HZ[0]) & (freqs <= LOW_HZ[1])
    hi_bins = (freqs > HIGH_HZ[0]) & (freqs <= HIGH_HZ[1])

    flux = np.concatenate([[0.0], np.maximum(0, np.diff(S, axis=0)).sum(axis=1)])
    flux = np.convolve(flux, np.ones(3) / 3, mode='same')

    e_lo = np.convolve(S[:, lo_bins].mean(axis=1), np.ones(5) / 5, mode='same')
    e_hi = np.convolve(S[:, hi_bins].mean(axis=1), np.ones(5) / 5, mode='same')

    # adaptive peak picking
    k = int(round(0.35 / DT)) | 1
    local = np.convolve(flux, np.ones(k) / k, mode='same')
    thr = local * sensitivity + 0.12 * np.percentile(flux, 99)
    cand = np.where((flux > thr) & (flux >= np.roll(flux, 1)) & (flux > np.roll(flux, -1)))[0]
    cand = cand[(cand > 2) & (cand < frames - 2)]

    kept = []
    for i in cand:                                # one hit per 90 ms window
        if kept and (i - kept[-1]) * DT < 0.09:
            if flux[i] > flux[kept[-1]]:
                kept[-1] = i
        else:
            kept.append(i)
    onsets = np.array(kept, dtype=int)

    # how far each half of the spectrum rose at the hit
    rise_lo = np.zeros(len(onsets))
    rise_hi = np.zeros(len(onsets))
    for n, i in enumerate(onsets):
        after = slice(i, min(frames, i + 4))
        before = slice(max(0, i - 4), max(1, i - 1))
        rise_lo[n] = max(0.0, e_lo[after].max() - e_lo[before].mean())
        rise_hi[n] = max(0.0, e_hi[after].max() - e_hi[before].mean())

    nl = rise_lo / (np.percentile(rise_lo, 60) + 1e-9)
    nh = rise_hi / (np.percentile(rise_hi, 60) + 1e-9)
    brightness = nh - nl

    # tempo: autocorrelation of the onset envelope, folded into 75-160 bpm
    f = flux - flux.mean()
    ac = np.correlate(f, f, 'full')[len(f) - 1:]
    ac = ac / (ac[0] + 1e-9)
    lags = np.arange(len(ac)) * DT
    band = (lags > 0.28) & (lags < 1.2)
    best = np.argmax(np.where(band, ac, -1))
    bpm = 60.0 / lags[best]
    while bpm < 75:
        bpm *= 2
    while bpm > 160:
        bpm /= 2

    return dict(onsets=onsets, times=onsets * DT + BIAS, strength=flux[onsets], brightness=brightness,
                nl=nl, nh=nh, dt=DT, frames=frames, dur=len(x) / SR, bpm=bpm)


def chart(a, cfg, dur, hold_thresh, hold_share, seed=0):
    dt = a['dt']
    times, bright = a['times'], a['brightness']
    nl, nh = a['nl'], a['nh']
    strength = a['strength'] / (np.percentile(a['strength'], 90) + 1e-9)

    # a hit that fires both halves of the spectrum is a double note (hard only);
    # the rest get a column from their brightness quartile
    single = [not (cfg['maxchord'] > 1 and nl[n] > 0.75 and nh[n] > 0.75)
              for n in range(len(times))]
    vals = np.array([bright[n] for n in range(len(times)) if single[n]])
    LANES = 4
    cuts = ([float(np.percentile(vals, 25)), float(np.percentile(vals, 50)),
             float(np.percentile(vals, 75))] if len(vals) else [0.0, 0.0, 0.0])

    # brightness quartile no longer pins to a fixed column: shuffle the
    # quartile -> lane mapping with the song seed so dark/bright hits spread
    # across the four tracks instead of segregating left/right.
    prng = random.Random(seed)
    perm = list(range(LANES))
    prng.shuffle(perm)

    def lane_of(v):
        q = int(min(LANES - 1, sum(1 for c in cuts if v >= c)))
        return perm[q]

    ev, last_at = [], -1e9
    chord_flip, last_chord_at = 0, -1e9
    PAIRS = [(0, 3), (1, 2)]
    for n, at in enumerate(times):
        if at - last_at < cfg['gap']:
            continue
        last_at = at
        if not single[n] and at - last_chord_at >= 0.8:
            pair = PAIRS[chord_flip]
            ev.append(dict(at=at, lane=pair[0], chord=True, strength=strength[n]))
            ev.append(dict(at=at, lane=pair[1], chord=True, strength=strength[n]))
            chord_flip ^= 1
            last_chord_at = at
        else:
            ev.append(dict(at=at, lane=lane_of(bright[n]),
                           chord=False, strength=strength[n]))

    ev = [e for e in ev if 0.3 <= e['at'] <= dur - 1.4]

    # per-lane spacing; a note whose column is still busy moves to the closest
    # free column instead of being thrown away
    lane_free = [0.0] * LANES
    run, last_lane = 0, -1
    seq = []
    for e in ev:
        at, lane = e['at'], e['lane']
        if e['chord']:
            # the partner column is the mirrored one (0<->3, 1<->2)
            if at < lane_free[lane] or at < lane_free[3 - lane]:
                e = dict(e, chord=False)          # 对方手也忙：收成单音
        if at < lane_free[lane]:
            rest = [l for l in range(LANES) if l != lane]
            prng.shuffle(rest)
            order = [lane] + rest
            if run >= 2 and last_lane >= 0:
                order = [l for l in order if l != last_lane] + [last_lane]
            alt = next((l for l in order if at >= lane_free[l]), None)
            if alt is None:
                continue
            e = dict(e, lane=alt)
            lane = alt
        lane_free[lane] = at + cfg['lane_gap']
        seq.append(e)
        run = run + 1 if lane == last_lane else 1
        last_lane = lane

    # holds: a hit whose lane then stays quiet long enough. Candidates are ranked
    # by how much rest they carry, and only the best share of them become holds,
    # otherwise the chart would be nothing but long notes.
    cand = []
    by_lane = {}
    for i, n in enumerate(seq):
        by_lane.setdefault(n['lane'], []).append(i)
    ats = [n['at'] for n in seq]
    for lane, idxs in by_lane.items():
        for k, i in enumerate(idxs):
            n = seq[i]
            if n['chord']:
                continue
            rest = (seq[idxs[k + 1]]['at'] - n['at']) if k + 1 < len(idxs) else 9.9
            # hold until the music moves on: the next hit anywhere, but never
            # into the next tap of its own lane
            j = i + 1
            while j < len(ats) and ats[j] - n['at'] < 0.3:
                j += 1
            nxt_any = ats[j] - n['at'] if j < len(ats) else 9.9
            d = min(nxt_any - 0.12, rest - 0.14, cfg['maxhold'])
            if d < hold_thresh:
                continue
            cand.append((min(rest, 2.0) * n['strength'], i, d))
    quantum = 0.5 * 60.0 / a['bpm']           # half a beat: hold ends land on the grid
    rng = np.random.default_rng(seed)
    scored = [(c[0] * (0.5 + 0.9 * rng.random()), c[1], c[2]) for c in cand]
    scored.sort(reverse=True)
    want = int(round(hold_share * len(seq)))
    for _, i, d in scored[:want]:
        q = max(quantum, round(d / quantum) * quantum)
        seq[i]['type'], seq[i]['dur'] = 1, round(min(q, d), 3)
    for n in seq:
        n.setdefault('type', 0)
        n.setdefault('dur', 0.0)

    rows = [[int(round(n['at'] * 1000)), int(n['lane']), int(n['type']),
             int(round(n['dur'] * 1000)) if n['type'] else 0] for n in seq]
    rows.sort(key=lambda r: (r[0], r[1]))
    return rows
