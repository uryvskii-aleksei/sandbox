"""Синтез оригинальных тем. Python с NumPy: render-score.py <тема> <путь.wav>."""
import argparse
import wave

import numpy as np

# Темп, доли в такте, число тактов, тоника и воспроизводимый разброс исполнения.
SCORES = {
    "windward": (62, 4, 24, 50, 721),
    "stone-echo": (68, 3, 32, 45, 113),
    "caravan": (76, 5, 24, 48, 451),
    "red-horizon": (108, 4, 24, 38, 871),
}
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("score", choices=SCORES)
parser.add_argument("wav")
args = parser.parse_args()
tempo, meter, bars, tonic, seed = SCORES[args.score]
rate = 32000
beat = 60 / tempo
length = round(bars * meter * beat * rate)
rng = np.random.default_rng(seed)
mix = np.zeros((length, 2), dtype=np.float32)
tau = 2 * np.pi


def breath(t, frequency, width):
    bins = np.fft.rfftfreq(len(t), 1 / rate)
    spectrum = np.fft.rfft(rng.normal(size=len(t)))
    v = np.fft.irfft(spectrum * np.exp(-0.5 * ((bins - frequency) / width) ** 2), len(t))
    return v / max(.001, v.std())


def glide(t, spacing, depth):
    points = np.arange(0, t[-1] + spacing * 2, spacing)
    return np.interp(t, points, rng.normal(0, depth, len(points)))


def note(at, pitch, beats, instrument, level, pan):
    duration = max(.18, beats * beat)
    t = np.arange(round(duration * rate)) / rate
    hz = 440 * 2 ** ((pitch - 69) / 12)
    freq = hz * (1 + glide(t, .21, .0017))
    # Плавное вступление вибрато и атака дыхания меняются с длиной фразы.
    freq *= 1 + .0029 * np.sin(tau * 4.6 * t) * np.minimum(1, t / .65)
    phase = tau * np.cumsum(freq) / rate
    if instrument == "flute":
        air = breath(t, 1080, 510)
        attack, release = .23, .38
        body = np.sin(phase) + .16 * np.sin(phase * 2 + .22) + .065 * np.sin(phase * 3)
        body += air * (.029 + .072 * np.exp(-t * 7))
    elif instrument == "reed":
        attack, release = .21, .31
        body = sum(np.sin(h * phase) * (.66 / h if h % 2 else .28 / h)
                   * (1 + .85 * np.exp(-((h * hz - 780) / 320) ** 2))
                   for h in range(1, 14))
        body += breath(t, 1100, 590) * .04
    elif instrument == "lute":
        attack, release = .009, .22
        body = np.zeros_like(t)
        pluck = rng.uniform(.145, .245)
        for h in range(1, 17):
            gain = np.sin(h * np.pi * pluck) / h ** 1.12
            body += gain * np.cos(h * phase * np.sqrt(1 + .00019 * h*h)) * np.exp(-t*(1.4+.32*h))
        body += .11 * breath(t, 2300, 910) * np.exp(-t * 50)
    else:
        attack, release = min(.42, duration / 4), min(.55, duration / 3)
        pressure = .84 + .09 * np.sin(2.7 * t + pitch) + glide(t, .36, .032)
        body = np.zeros_like(t)
        for h in range(1, 17):
            resonance = 1 + .74 * np.exp(-((h * hz - 380) / 125) ** 2)
            body += np.sin(h * phase + h*.22) * resonance * pressure**(h/5) / h**1.28
        body += .036 * breath(t, 940, 470)
    env = np.minimum(1, t / attack) * np.minimum(1, (t[-1] - t) / release)
    body *= env * (1 + .034 * np.sin(t * 3.4 + pitch) + glide(t, .4, .019))
    place(at, body, level, pan)


def place(at, signal, level, pan):
    start = round(at * beat * rate) % length
    stereo = signal[:, None] * (level * np.sqrt([(1 - pan)/2, (1 + pan)/2]))
    size = min(len(signal), length-start)
    mix[start:start+size] += stereo[:size]
    if size < len(signal):
        mix[:len(signal)-size] += stereo[size:]


def drum(at, pitch, level, pan):
    t = np.arange(rate * 2) / rate
    phase = tau * pitch * (t + .084 * (1 - np.exp(-t / .095)))
    body = sum(g * np.sin(r * phase) * np.exp(-decay*t)
               for r,g,decay in [(1,1,2.8),(1.51,.51,4.8),(2.31,.32,7.2),(3.88,.12,12)])
    body += .42 * breath(t, 700, 520) * np.exp(-t * 29)
    place(at, body * np.minimum(1,t/.007) * np.minimum(1,(t[-1]-t)/.08), level, pan)


# Фразы для деревянных духовых. Смещения и длительности указаны в долях.
WIND = [[(.5,7,2.2),(3.4,3,1.5),(6,5,1.6)], [(1,2,2.5),(4.7,0,2.4)],
        [(.3,10,1.7),(2.5,7,2.8),(6.1,5,1.2)], [(1.2,3,2),(4.1,2,1.2),(6,0,1.9)]]
STONE = [[(.5,12,1.35),(2.25,14,.63),(3.1,15,1.9)],[(.85,10,2),(3.5,7,1.65)],
         [(.25,17,1.25),(2,15,1.2),(3.65,10,1.8)],[(.8,14,1.25),(2.4,12,2.6)]]
ROAD = [[(.45,5,1.4),(2.5,7,1.7),(6.2,3,2.5)],[(1.25,0,2.4),(5.7,2,2.5)],
        [(.8,10,2.0),(4.2,7,1.3),(6.4,5,2.1)],[(1.6,3,2.2),(5.65,0,2.8)]]
for bar in range(bars):
    start = bar * meter
    section = bar // 8
    chord = [0,-5,-2,-7,0,-2,-5,0][(bar // 2) % 8]
    root = tonic + chord
    if args.score == "red-horizon":
        if bar % 2 == 0:
            note(start, root, 7.9, "bow", .18, -.38)
            note(start+.15, root+7.015, 7.6, "bow", .105, .44)
        for offset, accent in [(0,.31),(1.51,.16),(2.77,.24),(3.48,.13)]:
            drum(start+offset+rng.uniform(-.017,.017), 55 if accent > .2 else 94, accent, -.16 if accent>.2 else .34)
        for i, interval in enumerate([0,7,3,2,0,7,5,3]):
            if i == 6 and bar%2 == 0:
                continue
            note(start+i*.5+.018, root+12+interval, .38, "bow", .13 if i%3==0 else .078, -.24)
        if bar % 4 == 2:
            note(start+.4, tonic+19, 2.5, "reed", .23, .13)
            note(start+3.05, tonic+15, 3.9, "reed", .19, .14)
        if section and bar%2:
            drum(start+3.74, 109, .14, .39)
        continue
    if bar % 2 == 0:
        note(start-.08, root-12, 2*meter+.18, "bow", .185, -.34)
        note(start+.21, root-5+.035, 2*meter-.48, "bow", .092, .47)
        phrases, lead = {"windward": (WIND,"reed"), "stone-echo": (STONE,"flute"),
                         "caravan": (ROAD,"flute")}[args.score]
        # Между фразами остаются такты, в которых слышен ответ струн.
        if bar%8 != 6 or section == 1:
            for offset, interval, duration in phrases[(bar//2 + section)%4]:
                # Тихие духовые входят в среднем регистре, чуть позади струн.
                register = -5 if args.score == "stone-echo" else 0
                note(start+offset, tonic+interval+register, duration, lead,
                     .175 if lead == "reed" else .135, .12)
    if args.score == "windward":
        if bar%2:
            note(start+.37, root+7, 2.4, "lute", .18, -.46)
            note(start+2.57, root+12, 1.9, "lute", .135, .38)
        if bar%4==2:
            drum(start+.06, 52, .135, -.18)
    elif args.score == "stone-echo":
        for offset, interval, side in [(.14,12,-.51),(1.58,19,.42),(2.39,15,-.25)]:
            if bar%4!=3 or offset<1:
                note(start+offset, root+interval, 2.35, "lute", .18, side)
        if bar%8==4:
            drum(start, 78, .088, .18)
    else:
        for offset, interval in [(.08,0),(1.55,7),(3.2,12)]:
            note(start+offset, root+interval, 2.1, "lute", .185, -.22 if interval==0 else .38)
        if bar%2==0:
            drum(start+.02, 59, .18, -.15)
        if bar%4==1:
            drum(start+3.21, 93, .105, .36)

# Ранние отражения и затухающий хвост в циклическом буфере сохраняют пространство на стыке.
for ch in range(2):
    source = .8 * mix[:,ch] + .2 * mix[:,1-ch]
    delay = np.arange(round(rate*2.25)) / rate
    impulse = np.convolve(rng.normal(size=len(delay)), np.ones(9)/9, mode="same")
    impulse *= .009 * np.exp(-delay*2.7) * (1 - np.exp(-delay*38))
    for lag, gain in [(.043,.14),(.087,.115),(.149,.075),(.243,.05)]:
        impulse[round((lag+rng.uniform(0,.006))*rate)] += gain
    fft_size = 1 << (len(impulse)+65535).bit_length()
    filt = np.fft.rfft(impulse, fft_size)
    wet = np.zeros(length+len(impulse))
    for start in range(0, length, 65536):
        chunk = source[start:start+65536]
        response = np.fft.irfft(np.fft.rfft(chunk,fft_size) * filt,n=fft_size)[:len(chunk)+len(impulse)-1]
        wet[start:start+len(response)] += response
    mix[:,ch] += wet[:length]
    mix[:len(impulse),ch] += wet[length:]
mix = np.tanh(1.35 * mix)
mix *= min(.90 / np.max(np.abs(mix)), (.153 if args.score=="red-horizon" else .116)/np.sqrt(np.mean(mix**2)))
with wave.open(args.wav, "wb") as out:
    out.setparams((2,2,rate,0,"NONE",""))
    out.writeframes((mix*32767).astype("<i2").tobytes())
