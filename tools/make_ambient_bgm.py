# สร้างดนตรีบรรเลง Ambient เบา ๆ ความยาว 80 วินาที -> bgm_ambient.wav (ใช้แทนชั่วคราวจนกว่าจะวาง bgm.mp3 ของจริงในโฟลเดอร์โปรเจกต์)
# ใช้: python tools/make_ambient_bgm.py   (ต้องมี numpy)
import numpy as np, wave, os
SR = 44100; DUR = 80; BPM = 72; beat = 60 / BPM; bar = beat * 4
t = np.arange(int(SR * DUR)) / SR; L = np.zeros_like(t); R = np.zeros_like(t)
n2f = lambda n: 440 * 2 ** ((n - 69) / 12)
prog = [[48, 55, 64, 71], [45, 52, 60, 67], [41, 48, 57, 64], [43, 50, 59, 66]]   # Cmaj7 Am7 Fmaj7 G(add)
def env(n, a, r):
    e = np.ones(n); a = min(a, n // 2); r = min(r, n // 2)
    e[:a] = np.linspace(0, 1, a) ** 2; e[-r:] *= np.linspace(1, 0, r) ** 2; return e
bars = int(DUR / bar) + 1
for b in range(bars):
    ch = prog[b % 4]; s0 = int(b * bar * SR); n = int(bar * 1.35 * SR); s1 = min(len(t), s0 + n); n = s1 - s0
    if n <= 0: break
    tt = np.arange(n) / SR; e = env(n, int(1.2 * SR), int(1.6 * SR))
    for i, m in enumerate(ch):   # แพด: ไซน์ + ไซน์ detune เบา ๆ
        f = n2f(m); v = (np.sin(2 * np.pi * f * tt) + 0.6 * np.sin(2 * np.pi * f * 1.003 * tt + i) + 0.25 * np.sin(2 * np.pi * 2 * f * tt)) * e * 0.05
        pan = 0.35 + 0.1 * i; L[s0:s1] += v * (1 - pan); R[s0:s1] += v * pan
    for k in range(8):   # อาร์เปจจิโอระฆังนุ่ม
        m = ch[[0, 2, 3, 1, 2, 3, 1, 2][k]] + 12; a0 = s0 + int(k * beat / 2 * SR); a1 = min(len(t), a0 + int(1.6 * SR))
        if a0 >= len(t): break
        tt2 = np.arange(a1 - a0) / SR; f = n2f(m)
        v = (np.sin(2 * np.pi * f * tt2) + 0.3 * np.sin(2 * np.pi * 3 * f * tt2) * np.exp(-tt2 * 6)) * np.exp(-tt2 * 2.6) * np.minimum(1, tt2 * 200) * 0.045
        p = 0.3 if k % 2 else 0.7; L[a0:a1] += v * (1 - p); R[a0:a1] += v * p
def verb(x):   # ห้องเสียงแบบหน่วงหลายชั้น (ง่ายและเบา)
    y = x.copy()
    for d, g in [(0.113, 0.35), (0.197, 0.28), (0.271, 0.22), (0.389, 0.16), (0.53, 0.1)]:
        k = int(d * SR); y[k:] += x[:-k] * g
    return y
L, R = verb(L), verb(R[::-1])[::-1] * 0 + verb(R)
mx = max(np.abs(L).max(), np.abs(R).max()); L /= mx / 0.8; R /= mx / 0.8
fade = int(3 * SR); for_ = np.linspace(0, 1, fade); L[:fade] *= for_; R[:fade] *= for_; L[-fade:] *= for_[::-1]; R[-fade:] *= for_[::-1]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'bgm_ambient.wav')
with wave.open(out, 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((np.stack([L, R], 1) * 32767).astype('<i2').tobytes())
print('สร้างแล้ว:', os.path.abspath(out))
