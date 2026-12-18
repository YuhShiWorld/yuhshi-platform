"""YuhShi music library: original instrumental tracks made here, owned by CruxOmni, cleared for every use.

Run from the repo root: python3 scripts/create/music.py [out-dir]   (needs numpy and ffmpeg)
Writes one AAC file (.m4a) per track to apps/app/public/sounds/library. The WAV masters are identical on every run;
AAC bytes may differ by ffmpeg version. Every track is listed in registers/create.v1.json (editor.video.library)
with its length; tests check the two agree.

Why made here: L22 says no music that is not cleared for export. Tracks written by YuhShi need no licence, can be
saved with the Orbit Mark, shared out and used in YuhMarket templates, and never trigger a claim on another platform.
Each track is 30 seconds, loops cleanly (its last bar leads back into its first), peaks under -1.5 dBTP and sits at
-16 LUFS (ffmpeg loudnorm, the same measure as Even volume), so it mixes under a voice at 100%. Named after times of day and seasons, like the filters (never people
or places), and never the same name as a filter.
"""
import numpy as np, os, subprocess, sys, tempfile, wave

SR = 44100
SECONDS = 30
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "..", "apps", "app", "public", "sounds", "library")

NOTE = {n: i for i, n in enumerate(["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"])}


def hz(name, octave):
    return 440.0 * 2 ** ((NOTE[name] + 12 * (octave + 1) - 69) / 12)


def adsr(n, a, d, s, r):
    e = np.full(n, s, dtype=np.float64)
    ai, di, ri = int(a * SR), int(d * SR), int(r * SR)
    ai = min(ai, n)
    e[:ai] = np.linspace(0, 1, ai, endpoint=False) if ai else e[:ai]
    dj = min(n, ai + di)
    e[ai:dj] = np.linspace(1, s, dj - ai, endpoint=False) if dj > ai else e[ai:dj]
    ri = min(ri, n)
    if ri:
        e[-ri:] *= np.linspace(1, 0, ri)
    return e


def osc(freq, n, kind="sine", phase=0.0):
    t = np.arange(n) / SR
    ph = 2 * np.pi * freq * t + phase
    if kind == "sine":
        return np.sin(ph)
    if kind == "warm":  # soft saw: a few falling harmonics
        return sum(np.sin(k * ph) / k ** 1.6 for k in range(1, 7))
    if kind == "pluck":
        return np.sin(ph) + 0.35 * np.sin(2 * ph) * np.exp(-t * 6) + 0.12 * np.sin(3 * ph) * np.exp(-t * 9)
    if kind == "kalimba":
        return np.sin(ph) + 0.25 * np.sin(5.4 * ph) * np.exp(-t * 30)
    if kind == "organ":
        return np.sin(ph) + 0.5 * np.sin(2 * ph) + 0.25 * np.sin(4 * ph)
    raise ValueError(kind)


def lowpass(x, cutoff):
    a = np.exp(-2 * np.pi * cutoff / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i in range(len(x)):  # one pole; short buffers only
        acc = (1 - a) * x[i] + a * acc
        y[i] = acc
    return y


def note(freq, dur, kind, a=0.005, d=0.2, s=0.6, r=0.15, amp=1.0, cutoff=None):
    n = int(dur * SR)
    x = osc(freq, n, kind) * adsr(n, a, d, s, r) * amp
    return lowpass(x, cutoff) if cutoff else x


def kick(amp=1.0):
    n = int(0.35 * SR)
    t = np.arange(n) / SR
    f = 50 + 90 * np.exp(-t * 28)
    return amp * np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9)


def snare(rng, amp=1.0):
    n = int(0.22 * SR)
    t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    noise = noise - lowpass(noise, 1200)
    return amp * (0.6 * noise * np.exp(-t * 22) + 0.4 * np.sin(2 * np.pi * 190 * t) * np.exp(-t * 30))


def hat(rng, amp=1.0, open_=False):
    n = int((0.18 if open_ else 0.05) * SR)
    t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    noise = noise - lowpass(noise, 6000)
    return amp * noise * np.exp(-t * (14 if open_ else 70))


def shaker(rng, amp=1.0):
    n = int(0.09 * SR)
    t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    noise = noise - lowpass(noise, 4000)
    return amp * noise * np.sin(np.pi * t / t[-1]) ** 2


def conga(freq, amp=1.0):
    n = int(0.25 * SR)
    t = np.arange(n) / SR
    f = freq * (1 + 0.4 * np.exp(-t * 40))
    return amp * np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 14)


def place(buf, sig, at):
    i = int(at * SR)
    if i >= len(buf):
        return
    j = min(len(buf), i + len(sig))
    buf[i:j] += sig[: j - i]


def wrap_place(buf, sig, at):
    """Places a sound; whatever runs past the end comes back in at the start, so the track loops cleanly."""
    i = int(at * SR) % len(buf)
    j = min(len(buf), i + len(sig))
    buf[i:j] += sig[: j - i]
    rest = sig[j - i:]
    if len(rest):
        buf[: len(rest)] += rest


def reverb(x, rng, seconds=1.6, mix=0.22):
    n = int(seconds * SR)
    t = np.arange(n) / SR
    ir = rng.standard_normal(n) * np.exp(-t * 4.5 / seconds)
    ir = lowpass(ir, 5000)
    ir /= np.sqrt(np.sum(ir ** 2))
    size = 1 << int(np.ceil(np.log2(len(x) + n)))
    wet = np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(ir, size), size)[: len(x) + n]
    # The tail past the end comes back in at the start (loop).
    wet[: n] += wet[len(x):len(x) + n]
    return x * (1 - mix) + wet[: len(x)] * mix * 3


def chord_tones(root, quality, octave):
    steps = {"maj": [0, 4, 7], "min": [0, 3, 7], "maj7": [0, 4, 7, 11], "min7": [0, 3, 7, 10], "sus2": [0, 2, 7], "add9": [0, 4, 7, 14]}[quality]
    base = NOTE[root] + 12 * (octave + 1)
    return [440.0 * 2 ** ((base + s - 69) / 12) for s in steps]


def track(spec):
    rng = np.random.default_rng(spec["seed"])
    n = SR * SECONDS
    L = np.zeros(n)
    R = np.zeros(n)
    beat = 60 / spec["bpm"]
    bar = beat * 4
    bars = int(SECONDS // bar)
    prog = spec["chords"]
    scale = spec["scale"]
    motif = [scale[i % len(scale)] for i in rng.integers(0, len(scale), 8)]
    rhythm = spec["melody"]
    for b in range(bars + 1):
        start = b * bar
        root, quality = prog[b % len(prog)]
        # Pad: the chord held across the bar, a little wide.
        for k, f in enumerate(chord_tones(root, quality, spec["padOctave"])):
            s = note(f, bar + 0.4, spec["pad"], a=0.25, d=0.5, s=0.7, r=0.5, amp=spec["padLevel"], cutoff=spec["padCut"])
            pan = 0.35 + 0.3 * (k % 2)
            wrap_place(L, s * (1 - pan), start)
            wrap_place(R, s * pan, start)
        # Bass: root on the beats the groove asks for.
        for step, length in spec["bass"]:
            f = hz(root, spec["bassOctave"])
            s = note(f, beat * length, "warm", a=0.004, d=0.12, s=0.5, r=0.06, amp=spec["bassLevel"], cutoff=420)
            wrap_place(L, s, start + step * beat)
            wrap_place(R, s, start + step * beat)
        # Melody: the same short motif every other bar, so it is easy to remember and stays under a voice.
        if b % 2 == 1 or spec.get("melodyEveryBar"):
            for k, (step, length) in enumerate(rhythm):
                name, octave = motif[k % len(motif)]
                s = note(hz(name, octave), beat * length, spec["lead"], a=0.003, d=0.25, s=0.25, r=0.1, amp=spec["leadLevel"])
                pan = 0.5 + 0.25 * np.sin(k)
                wrap_place(L, s * (1 - pan), start + step * beat)
                wrap_place(R, s * pan, start + step * beat)
        # Drums.
        for step in spec["kick"]:
            s = kick(spec["kickLevel"])
            wrap_place(L, s, start + step * beat)
            wrap_place(R, s, start + step * beat)
        for step in spec["snare"]:
            s = snare(rng, spec["snareLevel"])
            wrap_place(L, s * 0.9, start + step * beat)
            wrap_place(R, s, start + step * beat)
        for step in spec["hats"]:
            s = hat(rng, spec["hatLevel"] * (0.7 + 0.3 * rng.random()))
            wrap_place(L, s * 0.7, start + step * beat)
            wrap_place(R, s, start + step * beat)
        for step in spec.get("shaker", []):
            s = shaker(rng, spec["hatLevel"] * 0.5)
            wrap_place(L, s, start + step * beat)
            wrap_place(R, s * 0.6, start + step * beat)
        for step, pitch in spec.get("congas", []):
            s = conga(pitch, spec["congaLevel"])
            wrap_place(L, s * 0.5, start + step * beat)
            wrap_place(R, s, start + step * beat)
    L = reverb(L, rng, mix=spec["wet"])
    R = reverb(R, np.random.default_rng(spec["seed"] + 1), mix=spec["wet"])
    out = np.stack([L, R])
    # Gentle limiting, then -1 dBFS peak.
    out = np.tanh(out / np.max(np.abs(out)) * 1.4)
    out *= 10 ** (-1 / 20) / np.max(np.abs(out))
    return out


PENTA_MINOR = lambda root, o: [(n, o + (1 if NOTE[n] < NOTE[root] else 0)) for n in [root] + [list(NOTE)[(NOTE[root] + s) % 12] for s in (3, 5, 7, 10)]]
PENTA_MAJOR = lambda root, o: [(n, o + (1 if NOTE[n] < NOTE[root] else 0)) for n in [root] + [list(NOTE)[(NOTE[root] + s) % 12] for s in (2, 4, 7, 9)]]

TRACKS = [
    {
        "id": "sunrise-run", "seed": 11, "bpm": 112,
        "chords": [("C", "add9"), ("G", "maj"), ("A", "min7"), ("F", "maj7")],
        "scale": PENTA_MAJOR("C", 5), "melody": [(0, 0.5), (0.5, 0.5), (1.5, 1), (2.5, 0.5), (3, 1)],
        "pad": "warm", "padOctave": 4, "padLevel": 0.05, "padCut": 2200,
        "bass": [(0, 0.5), (1.5, 0.5), (2, 0.5), (3.5, 0.5)], "bassOctave": 2, "bassLevel": 0.5,
        "lead": "pluck", "leadLevel": 0.16,
        "kick": [0, 1, 2, 3], "kickLevel": 0.8, "snare": [1, 3], "snareLevel": 0.35,
        "hats": [x / 2 for x in range(8)], "hatLevel": 0.12, "wet": 0.18,
    },
    {
        "id": "slow-afternoon", "seed": 23, "bpm": 82,
        "chords": [("D", "min7"), ("G", "maj7"), ("C", "maj7"), ("A", "min7")],
        "scale": PENTA_MINOR("D", 5), "melody": [(0, 1), (1.5, 0.5), (2, 1.5)],
        "pad": "organ", "padOctave": 4, "padLevel": 0.045, "padCut": 1400,
        "bass": [(0, 1.5), (2.5, 1)], "bassOctave": 2, "bassLevel": 0.45,
        "lead": "kalimba", "leadLevel": 0.14,
        "kick": [0, 2.5], "kickLevel": 0.7, "snare": [1, 3], "snareLevel": 0.25,
        "hats": [0.5, 1.5, 2.5, 3.5], "hatLevel": 0.08, "wet": 0.28,
    },
    {
        "id": "golden-hour", "seed": 37, "bpm": 104,
        "chords": [("A", "min7"), ("D", "min7"), ("G", "maj"), ("C", "maj7")],
        "scale": PENTA_MINOR("A", 5), "melody": [(0, 0.5), (0.75, 0.5), (1.5, 0.5), (2.25, 0.75), (3.25, 0.5)],
        "pad": "warm", "padOctave": 4, "padLevel": 0.04, "padCut": 1800,
        "bass": [(0, 0.75), (0.75, 0.25), (2, 0.75), (3, 0.5)], "bassOctave": 2, "bassLevel": 0.5,
        "lead": "kalimba", "leadLevel": 0.15,
        "kick": [0, 1.5, 2, 3.5], "kickLevel": 0.75, "snare": [1, 3], "snareLevel": 0.22,
        "hats": [], "shaker": [x / 4 for x in range(16)], "hatLevel": 0.1,
        "congas": [(0.75, 220), (1.25, 180), (2.75, 220), (3.25, 260)], "congaLevel": 0.3, "wet": 0.2,
    },
    {
        "id": "rainy-season", "seed": 41, "bpm": 70,
        "chords": [("E", "min7"), ("C", "maj7"), ("G", "sus2"), ("D", "add9")],
        "scale": PENTA_MINOR("E", 5), "melody": [(0, 2), (2.5, 1.5)],
        "pad": "warm", "padOctave": 4, "padLevel": 0.06, "padCut": 1100,
        "bass": [(0, 4)], "bassOctave": 2, "bassLevel": 0.3,
        "lead": "sine", "leadLevel": 0.12,
        "kick": [], "kickLevel": 0, "snare": [], "snareLevel": 0,
        "hats": [], "hatLevel": 0.05, "shaker": [1, 3], "wet": 0.4,
    },
    {
        "id": "late-night", "seed": 53, "bpm": 90,
        "chords": [("F", "min7"), ("D#", "maj7"), ("C#", "maj7"), ("C", "min7")],
        "scale": PENTA_MINOR("F", 5), "melody": [(0.5, 0.5), (1, 1), (2.5, 0.5), (3, 1)],
        "pad": "organ", "padOctave": 3, "padLevel": 0.05, "padCut": 1200,
        "bass": [(0, 1), (1.75, 0.25), (2, 1)], "bassOctave": 2, "bassLevel": 0.5,
        "lead": "pluck", "leadLevel": 0.12,
        "kick": [0, 2.75], "kickLevel": 0.75, "snare": [1, 3], "snareLevel": 0.3,
        "hats": [x / 2 for x in range(8)], "hatLevel": 0.07, "wet": 0.3,
    },
    {
        "id": "dry-season", "seed": 67, "bpm": 120,
        "chords": [("G", "maj"), ("C", "maj"), ("D", "maj"), ("C", "maj")],
        "scale": PENTA_MAJOR("G", 5), "melody": [(0, 0.5), (0.5, 0.25), (0.75, 0.75), (2, 0.5), (2.5, 0.5), (3, 0.5)], "melodyEveryBar": True,
        "pad": "warm", "padOctave": 4, "padLevel": 0.03, "padCut": 2400,
        "bass": [(0, 0.5), (1, 0.5), (2, 0.5), (2.75, 0.25), (3, 0.5)], "bassOctave": 2, "bassLevel": 0.45,
        "lead": "pluck", "leadLevel": 0.14,
        "kick": [0, 1, 2, 3], "kickLevel": 0.8, "snare": [1, 3], "snareLevel": 0.3,
        "hats": [x / 2 + 0.5 for x in range(0, 8, 2)], "shaker": [x / 4 for x in range(16)], "hatLevel": 0.09,
        "congas": [(0.5, 240), (1.5, 200), (2.25, 240), (2.5, 280), (3.5, 200)], "congaLevel": 0.35, "wet": 0.15,
    },
    # More by mood (owner, 2026-12-15 follow-up: "more library tracks by mood"; built 2026-12-18).
    {
        "id": "first-light", "seed": 71, "bpm": 76,
        "chords": [("F", "maj7"), ("A", "min7"), ("D", "min7"), ("C", "add9")],
        "scale": PENTA_MAJOR("F", 5), "melody": [(0, 1.5), (2, 1), (3, 1)],
        "pad": "warm", "padOctave": 4, "padLevel": 0.06, "padCut": 1600,
        "bass": [(0, 2), (2, 2)], "bassOctave": 2, "bassLevel": 0.35,
        "lead": "sine", "leadLevel": 0.13,
        "kick": [], "kickLevel": 0, "snare": [], "snareLevel": 0,
        "hats": [], "hatLevel": 0.04, "shaker": [0.5, 1.5, 2.5, 3.5], "wet": 0.45,
    },
    {
        "id": "noon-heat", "seed": 79, "bpm": 128,
        "chords": [("E", "min7"), ("C", "maj"), ("G", "maj"), ("D", "maj")],
        "scale": PENTA_MINOR("E", 5), "melody": [(0, 0.25), (0.5, 0.25), (1, 0.5), (1.75, 0.25), (2, 0.5), (3, 0.5)], "melodyEveryBar": True,
        "pad": "warm", "padOctave": 4, "padLevel": 0.03, "padCut": 2600,
        "bass": [(0, 0.5), (0.75, 0.25), (1.5, 0.5), (2, 0.5), (2.75, 0.25), (3.5, 0.5)], "bassOctave": 2, "bassLevel": 0.5,
        "lead": "pluck", "leadLevel": 0.15,
        "kick": [0, 1, 2, 3], "kickLevel": 0.85, "snare": [1, 3], "snareLevel": 0.35,
        "hats": [x / 2 for x in range(8)], "shaker": [x / 4 for x in range(16)], "hatLevel": 0.11,
        "congas": [(0.25, 260), (1.25, 220), (2.5, 260), (3.25, 300)], "congaLevel": 0.3, "wet": 0.12,
    },
    {
        "id": "evening-breeze", "seed": 83, "bpm": 88,
        "chords": [("G", "maj7"), ("E", "min7"), ("C", "maj7"), ("D", "sus2")],
        "scale": PENTA_MAJOR("G", 5), "melody": [(0, 1), (1.5, 0.5), (2, 1), (3.5, 0.5)],
        "pad": "organ", "padOctave": 4, "padLevel": 0.04, "padCut": 1500,
        "bass": [(0, 1.5), (2, 1.5)], "bassOctave": 2, "bassLevel": 0.4,
        "lead": "kalimba", "leadLevel": 0.15,
        "kick": [0, 2], "kickLevel": 0.6, "snare": [3], "snareLevel": 0.2,
        "hats": [1, 3], "hatLevel": 0.06, "wet": 0.3,
    },
    {
        "id": "harvest-moon", "seed": 89, "bpm": 116,
        "chords": [("C", "maj"), ("A", "min7"), ("F", "maj"), ("G", "maj")],
        "scale": PENTA_MAJOR("C", 5), "melody": [(0, 0.5), (0.5, 0.5), (1, 0.5), (2, 0.5), (2.5, 0.5), (3, 1)], "melodyEveryBar": True,
        "pad": "warm", "padOctave": 4, "padLevel": 0.04, "padCut": 2400,
        "bass": [(0, 0.5), (1, 0.5), (2, 0.5), (3, 0.5)], "bassOctave": 2, "bassLevel": 0.5,
        "lead": "kalimba", "leadLevel": 0.16,
        "kick": [0, 1, 2, 3], "kickLevel": 0.75, "snare": [1, 3], "snareLevel": 0.3,
        "hats": [], "shaker": [x / 4 for x in range(16)], "hatLevel": 0.1,
        "congas": [(0.5, 240), (1, 200), (1.5, 240), (2.5, 280), (3, 200), (3.5, 240)], "congaLevel": 0.35, "wet": 0.16,
    },
    {
        "id": "early-hours", "seed": 97, "bpm": 84,
        "chords": [("A", "min7"), ("F", "maj7"), ("C", "maj7"), ("G", "sus2")],
        "scale": PENTA_MINOR("A", 5), "melody": [(0.5, 0.5), (1.5, 0.5), (2.5, 0.5), (3.5, 0.5)],
        "pad": "organ", "padOctave": 3, "padLevel": 0.035, "padCut": 1300,
        "bass": [(0, 1), (2, 1)], "bassOctave": 2, "bassLevel": 0.32,
        "lead": "sine", "leadLevel": 0.12,
        "kick": [0, 2], "kickLevel": 0.5, "snare": [1, 3], "snareLevel": 0.15,
        "hats": [x / 2 for x in range(8)], "hatLevel": 0.05, "wet": 0.22,
    },
    {
        "id": "long-rains", "seed": 101, "bpm": 66,
        "chords": [("D", "min7"), ("A#", "maj7"), ("F", "maj7"), ("C", "add9")],
        "scale": PENTA_MINOR("D", 5), "melody": [(0, 2.5), (3, 1)],
        "pad": "warm", "padOctave": 4, "padLevel": 0.065, "padCut": 1000,
        "bass": [(0, 4)], "bassOctave": 2, "bassLevel": 0.3,
        "lead": "sine", "leadLevel": 0.11,
        "kick": [], "kickLevel": 0, "snare": [], "snareLevel": 0,
        "hats": [], "hatLevel": 0.04, "shaker": [2], "wet": 0.45,
    },
]


def write(out, name):
    pcm = (out.T * 32767).astype("<i2")
    with tempfile.TemporaryDirectory() as tmp:
        wav = os.path.join(tmp, "m.wav")
        with wave.open(wav, "wb") as f:
            f.setnchannels(2)
            f.setsampwidth(2)
            f.setframerate(SR)
            f.writeframes(pcm.tobytes())
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11,alimiter=limit=0.7:attack=1:release=50:level=false", "-ar", str(SR), "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", os.path.join(OUT, f"{name}.m4a")], check=True)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    only = sys.argv[2:] or None
    for spec in TRACKS:
        if only and spec["id"] not in only:
            continue
        write(track(spec), spec["id"])
        print(spec["id"])
