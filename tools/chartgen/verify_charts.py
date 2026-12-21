# Validate/prune chart notes against real audio onsets.
import json, os, sys, subprocess, tempfile, wave
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import paths as P
HERE = os.path.dirname(__file__)

SR = 22050
N = 1024
HOP = 220  # 10ms

def onset_env(path):
    tmp = tempfile.mktemp(suffix='.wav')
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), tmp], check=True)
    with wave.open(tmp, 'rb') as w:
        raw = w.readframes(w.getnframes())
    os.remove(tmp)
    x = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    frames = 1 + (len(x) - N) // HOP
    win = np.hanning(N).astype(np.float32)
    # vectorized STFT magnitude
    idx = np.arange(N)[None, :] + HOP * np.arange(frames)[:, None]
    S = np.abs(np.fft.rfft(x[idx] * win, axis=1))
    flux = np.maximum(0, np.diff(S, axis=0)).sum(axis=1)
    # normalize
    flux = np.convolve(flux, np.ones(3) / 3, mode='same')
    return flux, HOP / SR

def analyze(mp3, notes_ms):
    env, dt = onset_env(mp3)
    times = np.arange(len(env)) * dt
    scores, offsets = [], []
    for t in notes_ms:
        i = int(t / 1000 / dt)
        lo, hi = max(0, i - 15), min(len(env), i + 15)
        seg = env[lo:hi]
        if len(seg) == 0:
            continue
        k = int(np.argmax(seg))
        scores.append(float(seg[k]))
        offsets.append((lo + k) * dt - t / 1000)
    scores = np.array(scores)
    offsets = np.array(offsets)
    return scores, offsets, env

charts = json.load(open(os.path.join(P.BUILD, 'charts_final.json'), encoding='utf-8'))
files = {sid: P.SONGS[sid]['mp3'] for sid in P.SONGS}
for sid, c in charts.items():
    for diff in ('easy', 'normal', 'hard'):
        notes = [r[0] for r in c['charts'][diff]['notes']]
        scores, offs, env = analyze(files[sid], notes)
        print(sid, diff, 'n', len(scores),
              'onset score p10/50/90', [round(float(np.percentile(scores, p)), 1) for p in (10, 50, 90)],
              'offset ms p10/50/90', [round(float(np.percentile(offs, p)) * 1000) for p in (10, 50, 90)],
              'frac with no onset', round(float((scores < np.percentile(scores, 20)).mean()), 2))
