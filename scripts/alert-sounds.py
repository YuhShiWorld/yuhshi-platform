"""
YuhShi's own alert sounds (registers/push.v1.json sounds; build session M1). Every sound is made here from plain sine
waves and soft noise, so YuhShi owns them all: no recordings, no samples, nothing to license.

    python3 scripts/alert-sounds.py          # writes apps/app/src/sounds/*.wav
"""
import os
import wave

import numpy as np

RATE = 22050
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'apps', 'app', 'src', 'sounds')
# One family: the notes of a pentatonic scale on D, so any two sounds agree with each other.
D4, E4, G4, A4, B4, D5, E5, G5, A5 = 293.66, 329.63, 392.0, 440.0, 493.88, 587.33, 659.26, 783.99, 880.0


def time(seconds):
    return np.arange(int(RATE * seconds)) / RATE


def soft(x, rise=0.006, fall=0.06):
    """No click at either end."""
    n, m = max(1, int(RATE * rise)), max(1, int(RATE * fall))
    x = x.copy()
    x[:n] *= np.sin(np.linspace(0, np.pi / 2, n)) ** 2
    x[-m:] *= np.cos(np.linspace(0, np.pi / 2, m)) ** 2
    return x


def wood(f, seconds=0.9, hold=0.26):
    """A warm wooden bar: the note, and two quiet overtones that go first."""
    t = time(seconds)
    return soft(np.sin(2 * np.pi * f * t) * np.exp(-t / hold) + 0.22 * np.sin(2 * np.pi * f * 3.93 * t) * np.exp(-t / 0.05) + 0.1 * np.sin(2 * np.pi * f * 2 * t) * np.exp(-t / 0.14))


def tine(f, seconds=1.1):
    """A plucked metal tine, like a thumb piano's."""
    t = time(seconds)
    return soft(np.sin(2 * np.pi * f * t) * np.exp(-t / 0.34) + 0.3 * np.sin(2 * np.pi * f * 5.4 * t) * np.exp(-t / 0.035) + 0.16 * np.sin(2 * np.pi * f * 2.01 * t) * np.exp(-t / 0.2), 0.002)


def breath(f, seconds=0.75):
    """A flute-like breath with a slow, small waver."""
    t = time(seconds)
    phase = 2 * np.pi * f * t + 0.12 * np.sin(2 * np.pi * 5.2 * t) * np.minimum(1, t / 0.3)
    air = np.convolve(np.random.default_rng(7).standard_normal(len(t)), np.ones(9) / 9, 'same')
    return soft(np.sin(phase) + 0.18 * np.sin(2 * phase) + 0.05 * air, 0.07, 0.22)


def bell(f, seconds=1.5):
    t = time(seconds)
    return soft(sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / d) for r, a, d in ((1, 1, 0.5), (2.76, 0.3, 0.24), (5.4, 0.12, 0.09), (0.5, 0.25, 0.6))), 0.003, 0.2)


def drum(f, seconds=0.5):
    """A soft hand drum whose note bends down a little."""
    t = time(seconds)
    return soft(np.sin(2 * np.pi * (f * t + f * 0.35 * 0.05 * (1 - np.exp(-t / 0.05)))) * np.exp(-t / 0.13), 0.002)


def mix(*parts):
    """Notes placed in time: (start in seconds, how loud, sound)."""
    out = np.zeros(max(int(RATE * at) + len(x) for at, _, x in parts))
    for at, loud, x in parts:
        i = int(RATE * at)
        out[i:i + len(x)] += loud * x
    return out


SOUNDS = {
    # The four kinds. Live rises, a video is one light touch, an event walks up three steps, a message is two small taps.
    'live': mix((0, 0.8, wood(D4)), (0.15, 1, wood(A4)), (0.3, 0.7, wood(D5, 1.0, 0.34))),
    'video': mix((0, 1, wood(G4, 0.9, 0.3)), (0.05, 0.35, wood(D5, 0.8, 0.22))),
    'event': mix((0, 0.8, wood(G4)), (0.19, 0.9, wood(B4)), (0.38, 1, wood(E5, 1.0, 0.32))),
    'message': mix((0, 0.9, wood(E5, 0.5, 0.12)), (0.11, 1, wood(A4, 0.7, 0.2))),
    # For the at most five people whose Live comes through quiet hours.
    'tine': mix((0, 0.9, tine(D5)), (0.13, 1, tine(A4)), (0.26, 0.9, tine(E5))),
    'breath': mix((0, 0.8, breath(A4, 0.5)), (0.36, 1, breath(D5, 0.85))),
    'bell': bell(G4),
    'drum': mix((0, 1, drum(165)), (0.16, 0.6, drum(220)), (0.29, 0.9, drum(196)), (0.52, 1, drum(165, 0.6))),
}


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, x in SOUNDS.items():
        # Gentle on purpose, and equally loud to the ear: the same energy where each sound is loudest, never near the top.
        loudest = max(np.sqrt(np.mean(x[i:i + 2205] ** 2)) for i in range(0, max(1, len(x) - 2205), 441))
        x = x * (0.16 / loudest)
        x = x * min(1, 0.6 / np.max(np.abs(x)))
        with wave.open(os.path.join(OUT, f'yuhshi_{name}.wav'), 'wb') as f:
            f.setnchannels(1)
            f.setsampwidth(2)
            f.setframerate(RATE)
            f.writeframes((x * 32767).astype('<i2').tobytes())
        print(f'yuhshi_{name}.wav {len(x) / RATE:.2f} s')


if __name__ == '__main__':
    main()
