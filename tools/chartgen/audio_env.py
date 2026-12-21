import numpy as np, subprocess, tempfile, wave, os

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
    idx = np.arange(N)[None, :] + HOP * np.arange(frames)[:, None]
    S = np.abs(np.fft.rfft(x[idx] * win, axis=1))
    flux = np.maximum(0, np.diff(S, axis=0)).sum(axis=1)
    flux = np.convolve(flux, np.ones(3) / 3, mode='same')
    return flux, HOP / SR
