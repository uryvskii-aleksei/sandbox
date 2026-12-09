"""Оригинальная партитура «До восхода». Python с NumPy, аргумент — путь к выходному WAV."""
import sys
import wave

import numpy as np

RATE = 32000
BEAT = 60 / 64
BAR = 4 * BEAT
LENGTH = round(32 * BAR * RATE)
rng = np.random.default_rng(731201)
mix = np.zeros((LENGTH, 2), dtype=np.float32)
room = np.zeros_like(mix)


def time_axis(duration):
    return np.arange(round(duration * RATE), dtype=np.float64) / RATE


def freq(note):
    return 440 * 2 ** ((note - 69) / 12)


def envelope(t, attack, release):
    return (np.minimum(1, t / attack) * np.minimum(1, (t[-1] - t) / release)) ** 1.3


def drift(t, spacing, depth):
    times = np.arange(0, t[-1] + spacing * 2, spacing)
    return np.interp(t, times, rng.uniform(-depth, depth, len(times)))


def band_noise(t, center, width):
    spectrum = np.fft.rfft(rng.normal(size=len(t)))
    bins = np.fft.rfftfreq(len(t), 1 / RATE)
    noise = np.fft.irfft(spectrum * np.exp(-0.5 * ((bins - center) / width) ** 2), n=len(t))
    return noise / max(0.01, noise.std())


def place(at, signal, level, pan, wet):
    start = round(at * RATE) % LENGTH
    stereo = (level * signal[:, None] * np.sqrt([(1 - pan) / 2, (1 + pan) / 2])).astype('float32')
    n = min(len(signal), LENGTH - start)
    for dest, gain in [(mix, 1), (room, wet)]:
        dest[start:start+n] += stereo[:n] * gain
        if n < len(stereo):
            dest[:len(stereo)-n] += stereo[n:] * gain


def bowed(at, note, duration, level, pan):
    t = time_axis(duration)
    base = freq(note)
    phase = np.cumsum(base * (1 + drift(t, .26, .0024))) * (2*np.pi/RATE)
    pressure = .73 + .17*np.sin(t*1.9+rng.uniform(0, 6)) + drift(t,.43,.09)
    sound = np.zeros_like(t)
    for h in range(1, 15):
        gain = (1 + .38*np.exp(-((h*base-430)/170)**2)) / h**1.32
        sound += gain * pressure**(h/7) * np.sin(h*phase+rng.uniform(0, 6))
    sound += .033 * band_noise(t, 910, 510) * pressure
    place(at, sound*pressure*envelope(t,.85,1.20),level,pan,.39)


def voice(at, note, duration, level, pan, alto=True):
    t = time_axis(duration)
    base = freq(note)
    opening = np.sin(np.pi*t/duration)**.75
    pitch = -.57*np.exp(-t/.23) + drift(t,.32,.045) + .085*opening*np.sin(t*2*np.pi*4.7)
    phase = np.cumsum(base*2**(pitch/12)) * (2*np.pi/RATE)
    # Синтез гласной с меняющимися формантами и воздушным приступом.
    formants = [(340+330*opening,90,1.14),(870+270*opening,125,.91),(2450,230,.22)]
    sound = np.zeros_like(t)
    for h in range(1, 1+min(30, int(5000/base))):
        color = .59 if h==1 else .05/h
        for center, width, weight in formants:
            color += weight*np.exp(-.5*((h*base-center*(1 if alto else .86))/width)**2)
        sound += color / h**.66 * np.sin(h*phase-.25*h)
    air = band_noise(t, 2150, 750)*(.016+.043*np.exp(-t/.40))
    place(at,(sound+air)*envelope(t,.39,.84),level,pan,.62)


def string_strike(at, note, level, pan):
    t=time_axis(2.75)
    base=freq(note)
    sound=sum(np.sin(2*np.pi*base*t*k*np.sqrt(1+.0018*k*k)+k*.33)
              * np.exp(-t*(1.9+.36*k))/k**.98 for k in range(1,11))
    sound+=.17*band_noise(t,1700,780)*np.exp(-t*45)
    place(at,sound*envelope(t,.006,.13),level,pan,.58)


def drum(at, low, level, pan):
    t=time_axis(2.15 if low else .83)
    f=48 if low else 92
    sweep=2*np.pi*f*(t+.10*(1-np.exp(-t/.07)))
    skin=sum(g*np.sin(r*sweep) * np.exp(-t*decay)
             for r,g,decay in [(1,1,2.2),(1.59,.57,4.6),(2.18,.31,7.7),(3.87,.12,12)])
    hit=band_noise(t,530 if low else 1150,420)*np.exp(-t*23)
    place(at,(skin+.43*hit)*envelope(t,.008,.15),level,pan,.48)


# Четыре восьмитактовых раздела: предрассветный ветер, путь, хор над грядой, затихание.
pedals=[34,34,30,32, 34,37,32,29, 34,32,37,29, 30,32,29,34]
phrases=[
    [(1.1,58,3.6),(5.35,65,1.8)], [(0.35,63,2.3),(3.1,61,3.5)],
    [(1.6,65,2.0),(4.25,68,3.1)], [(0.7,66,2.6),(4.3,61,2.8)],
    [(0.55,70,3.4),(4.8,68,2.1)], [(0.3,65,2.7),(3.7,63,3.9)],
    [(1.2,61,4.5)], [(0.9,58,4.8)]
]
for bar in range(32):
    at=bar*BAR
    act=bar//8
    root=pedals[bar//2]
    if bar%2==0:
        bowed(at-.32,root,2*BAR+.65,.24,-.22)
        bowed(at-.17,root+.065,2*BAR+.51,.13,.31)
        bowed(at+.15,root+19,1.85*BAR,.08 if act==0 else .13,.49)
        mist=time_axis(2*BAR+.28)
        place(at,band_noise(mist,370+(bar%6)*60,180)*envelope(mist,2.6,2.4),.023,-.55,.70)
    if bar%2==0 and (act!=3 or bar==30):
        motif=(bar//2+(2 if act==1 else 0))%len(phrases)
        for offset,note,beats in phrases[motif]:
            start=at+offset*BEAT
            voice(start,note,beats*BEAT,.195,-.12)
            if act==2 or (act==1 and bar%4==2):
                voice(start+.12,note-7-.06,beats*BEAT*.95,.092,.48,False)
                voice(start+.22,note+.09,beats*BEAT*.87,.063,-.56)
    if act in (1,2) or bar%4==0:
        drum(at+.07,True,.29 if act==2 else .205,-.12)
    if act==2 or (act==1 and bar%2):
        drum(at+2.72*BEAT,False,.17,.32)
        if bar%2: drum(at+3.50*BEAT,True,.14,-.39)
    if act in (1,2) or bar%4==2:
        for offset,pitch,pan in [(1.38,12,-.53),(3.22,19,.49)]:
            string_strike(at+BEAT*offset,root+pitch,.12 if act==2 else .083,pan)
    if act==2 and bar%2:
        bowed(at+.5,root+24,3*BEAT,.096,-.34)

# Рассеянная стереореверберация с ранними отражениями. Хвост возвращается в начало цикла.
def reverb(channel):
    t=time_axis(3.65)
    diffuse=np.convolve(rng.normal(size=len(t)),np.ones(9)/9,mode='same')
    impulse=diffuse*np.exp(-t*2.4)*(1-np.exp(-t*33))*.012
    for delay,gain in [(.052,.21),(.093,.14),(.144,.10),(.232,.07)]:
        impulse[round((delay+rng.uniform(0,.009))*RATE)] += gain
    block=65536
    fft_size=1<<(block+len(t)-2).bit_length()
    ir=np.fft.rfft(impulse,fft_size)
    result=np.zeros(LENGTH+len(t))
    for start in range(0,LENGTH,block):
        data=channel[start:start+block]
        tail=np.fft.irfft(np.fft.rfft(data,fft_size)*ir,n=fft_size)[:len(data)+len(t)-1]
        result[start:start+len(tail)] += tail
    result[:len(t)] += result[LENGTH:]
    return result[:LENGTH]

for ch in range(2):
    mix[:,ch] += reverb(.78*room[:,ch]+.22*room[:,1-ch])
mix=np.tanh(mix*1.5)
mix *= .87/np.max(np.abs(mix))
with wave.open(sys.argv[1], 'wb') as out:
    out.setparams((2,2,RATE,0,'NONE',''))
    out.writeframes((mix*32767).astype('<i2').tobytes())
