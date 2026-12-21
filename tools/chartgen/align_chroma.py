import numpy as np, subprocess, tempfile, wave, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from midi_parse import build
import paths as P

SR = 22050
FRAME = 0.0464  # 1024 samples
N = 2048
HOP = 1024

def audio_chroma(path):
    tmp = tempfile.mktemp(suffix='.wav')
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), tmp], check=True)
    with wave.open(tmp, 'rb') as w:
        raw = w.readframes(w.getnframes())
    os.remove(tmp)
    x = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    frames = 1 + (len(x) - N) // HOP
    win = np.hanning(N).astype(np.float32)
    # precompute pitch class per bin
    freqs = np.fft.rfftfreq(N, 1 / SR)
    pc = np.full(len(freqs), -1, dtype=np.int32)
    valid = (freqs >= 70) & (freqs <= 1400)
    midi = np.zeros(len(freqs))
    midi[valid] = 69 + 12 * np.log2(freqs[valid] / 440.0)
    pcs = np.round(midi).astype(int) % 12
    pc[valid] = pcs[valid]
    C = np.zeros((frames, 12), dtype=np.float32)
    for i in range(frames):
        seg = x[i * HOP:i * HOP + N] * win
        mag = np.abs(np.fft.rfft(seg))
        for k in range(12):
            C[i, k] = mag[pc == k].sum()
    C /= (np.linalg.norm(C, axis=1, keepdims=True) + 1e-9)
    return C, len(x) / SR

def midi_chroma(notes, dur):
    frames = int(dur / FRAME) + 2
    C = np.zeros((frames, 12), dtype=np.float32)
    for n in notes:
        i0 = max(0, int(n['t'] / FRAME))
        i1 = min(frames, int((n['t'] + max(n['d'], 0.05)) / FRAME))
        C[i0:i1 + 1, n['p'] % 12] += min(n['v'] / 100.0, 1.2)
    C /= (np.linalg.norm(C, axis=1, keepdims=True) + 1e-9)
    return C

def align(Ca, Cm, scales, max_off=6.0):
    LA = len(Ca)
    maxlag = int(max_off / FRAME) + 2
    L = LA + maxlag + 4
    best = (-1, 1, 0)
    for s in scales:
        n = int(len(Cm) * s)
        idx = np.clip((np.arange(n) / s).astype(int), 0, len(Cm) - 1)
        M = Cm[idx]
        score = np.zeros(2 * maxlag + 1)
        for k in range(12):
            F = np.fft.rfft(Ca[:, k], L) * np.conj(np.fft.rfft(M[:, k], L))
            c = np.fft.irfft(F, L)
            lags = np.arange(-maxlag, maxlag + 1)
            score += c[lags % L]
        scores = score / n
        # smooth over +-2 frames
        scores = np.convolve(scores, np.ones(5) / 5, mode='same')
        i = int(np.argmax(scores))
        lag = int(np.arange(-maxlag, maxlag + 1)[i])
        off = -lag * FRAME
        if scores[i] > best[0]:
            best = (float(scores[i]), float(s), float(off))
    return best

import os
for sid, s in P.SONGS.items():
    mid, mp3 = s['mid'], s['mp3']
    meta, notes, _, _ = build(mid)
    Ca, adur = audio_chroma(mp3)
    Cm = midi_chroma(notes, meta['lastNoteEnd'] + 2)
    print(os.path.basename(mid), 'frames', len(Ca), round(adur, 1))
    ratio = adur / meta['lastNoteEnd']
    for lo, hi in [(0.6, 2.4), (ratio - 0.03, ratio + 0.03)]:
        scales = np.arange(lo, hi, 0.002)
        print('  range %.2f-%.2f -> chroma %.3f scale %.3f off %.2f' % (lo, hi, *align(Ca, Cm, scales)))
