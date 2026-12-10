"""YuhShi sound family: the sonic stamp and one gift sound per collection (approved 2026-12-01).

Run from the repo root: python3 scripts/giving/sounds.py [out-dir]   (needs numpy and ffmpeg)
Writes AAC (.m4a) and Opus (.ogg) files; the WAV masters are identical on every run,
while AAC and Opus bytes may differ by ffmpeg version. Changing a sound needs the owner's approval.

Every sound is built from the same two parts: a soft passport-stamp thump and a
warm two-note chime a fifth apart (E and B). Collections vary the chime, never
the stamp, so all of them are heard as YuhShi. Peak level -3 dBFS, no sound
longer than 2.5 s (tails included), gentle fade so nothing clicks.
"""
import numpy as np, wave, os, subprocess, sys, tempfile

SR = 44100
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "..", "packages", "gifts", "assets", "sounds")

def env(n, a=0.005, d=0.6):
    t = np.arange(n) / SR
    e = np.minimum(t / a, 1.0) * np.exp(-t / d)
    return e

def tone(freq, dur, d=0.5, glide=None, amp=1.0):
    n = int(SR * dur)
    t = np.arange(n) / SR
    f = freq if glide is None else freq * (glide / freq) ** (t / dur)
    ph = 2 * np.pi * np.cumsum(f) / SR
    # warm: fundamental, soft octave, a touch of fifth above
    w = np.sin(ph) + 0.18 * np.sin(2 * ph) + 0.06 * np.sin(3 * ph)
    e = env(n, 0.006, d)
    rel = int(n * 0.35)                      # every note fades fully before it ends
    e[-rel:] *= 0.5 * (1 + np.cos(np.linspace(0, np.pi, rel)))
    return amp * w * e

def stamp(dur=0.22):
    n = int(SR * dur)
    t = np.arange(n) / SR
    body = np.sin(2 * np.pi * (140 * np.exp(-t * 9)) * t) * np.exp(-t / 0.05)
    rng = np.random.default_rng(7)
    noise = rng.standard_normal(n)
    k = np.ones(24) / 24
    paper = np.convolve(noise, k, "same") * np.exp(-t / 0.012) * 0.35
    sig = body + paper
    rel = int(n * 0.3)
    sig[-rel:] *= 0.5 * (1 + np.cos(np.linspace(0, np.pi, rel)))
    return sig

LEAD, TAIL = 0.06, 0.4   # a breath of silence before (phones start audio late) and a full tail after

def mix(length, *parts):
    end = max(start + len(sig) / SR for start, sig in parts)
    out = np.zeros(int(SR * (LEAD + end + TAIL)))
    parts = [(start + LEAD, sig) for start, sig in parts]
    for start, sig in parts:
        i = int(SR * start)
        j = min(len(out), i + len(sig))
        out[i:j] += sig[: j - i]
    fade = int(SR * 0.04)
    out[-fade:] *= np.linspace(1, 0, fade)
    fin = int(SR * 0.003)
    out[:fin] *= np.linspace(0, 1, fin)
    return out / np.max(np.abs(out)) * 10 ** (-3 / 20)

E5, B5, E6, Gs6, B6, A5, Cs6 = 659.26, 987.77, 1318.5, 1661.2, 1975.5, 880.0, 1108.7

K = 0.4  # the stamp is a soft kick; the chime after it always carries the sound
Gs5 = 830.61
SOUNDS = {
    "sonic-stamp": mix(1.0, (0, stamp() * K), (0.10, tone(E5, 0.9, 0.42, amp=1.2)), (0.24, tone(B5, 0.9, 0.42, amp=1.0))),
    "gift-thanks": mix(0.7, (0, stamp(0.14) * K * .7), (0.10, tone(B5, 0.9, 0.36, amp=1.4))),
    "gift-sparks": mix(1.0, (0, stamp() * K), (0.10, tone(E6, .7, .3, amp=.7)), (0.20, tone(Gs6, .7, .3, amp=.65)), (0.30, tone(B6, .9, .38, amp=.65))),
    # Treasures (owner, 2026-12-08): a bright glint, B then E an octave up, with a soft shimmer above.
    "gift-treasures": mix(1.1, (0, stamp() * K), (0.10, tone(B5, .8, .34, amp=.8)), (0.22, tone(E6, .9, .4, amp=.75) + tone(B6, .9, .4, amp=.25))),
    "gift-human-connection": mix(1.3, (0, stamp() * K), (0.12, tone(E5, 1.2, .5, amp=1.1) + tone(Gs5, 1.2, .5, amp=.9))),
    "gift-color-fusion": mix(1.3, (0, stamp() * K), (0.10, tone(E5, 1.2, .5, glide=B5, amp=.85))),
    "gift-momentum": mix(1.3, (0, stamp() * K), (0.10, tone(E5, .6, .3, amp=.7)), (0.20, tone(Gs5, .6, .3, amp=.7)), (0.30, tone(B5, .6, .3, amp=.7)), (0.42, tone(E6, .9, .4, amp=.7))),
    "gift-rare-worlds": mix(1.8, (0, stamp() * K), (0.05, tone(E5 / 2, 1.7, .9, amp=.35) + tone(B5 / 2, 1.7, .9, amp=.25)), (0.14, tone(E5, 1.3, .55, amp=.75)), (0.30, tone(B5, 1.2, .5, amp=.65)), (0.50, tone(E6, 1.0, .45, amp=.45))),
}

def write(out=OUT, keep_wav=False):
    os.makedirs(out, exist_ok=True)
    tmp = out if keep_wav else tempfile.mkdtemp()
    sizes = {}
    for name, sig in SOUNDS.items():
        wav = os.path.join(tmp, name + ".wav")
        with wave.open(wav, "w") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes((sig * 32767).astype("<i2").tobytes())
        for ext, args in (("m4a", ["-c:a", "aac", "-b:a", "64k"]), ("ogg", ["-c:a", "libopus", "-b:a", "40k"])):
            dst = os.path.join(out, f"{name}.{ext}")
            r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-map_metadata", "-1", "-fflags", "+bitexact", *args, dst])
            if r.returncode != 0:
                raise SystemExit(f"ffmpeg failed for {dst}")
            sizes[f"{name}.{ext}"] = os.path.getsize(dst)
    return sizes

if __name__ == "__main__":
    print(write())
