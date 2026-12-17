# Reads a recording on this laptop's AI chip with icL Scribe's engine. Nothing leaves this computer.
# argv: the icL Scribe folder, a 16 kHz wav, and 1 to tell the voices apart. Prints one line of JSON at a time.
import sys, re
sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1])
import numpy as np
from pathlib import Path
from app import engine as E
from app.media import load_pcm

def plain(text):
    """The model sometimes drops every full stop and capital for a whole stretch."""
    return len(text.split()) > 14 and len(re.findall(r'[.!?]', text)) * 30 < len(text.split())

class Ears(E.Transcriber):
    def __init__(self):
        super().__init__()
        inner = self.model.decode
        def decode(cross, language, beam=1, temperature=0.0, rng=None):
            r = inner(cross, language, beam=beam, temperature=temperature, rng=rng)
            if temperature or not plain(r['text']): return r
            for b in (3, 1, 4):
                if b == beam: continue
                t = inner(cross, language, beam=b)
                # Only a reading that is just as complete and just as sure may take its place.
                if t['complete'] and not plain(t['text']) and not self._poor(t) and t['logprob'] > r['logprob'] - 0.35 and len(t['text'].split()) >= 0.93 * len(r['text'].split()): return t
            return r
        self.model.decode = decode

def main(wav, voices):
    audio = load_pcm(Path(wav)).astype(np.float32) / 32768.0
    windows = E.make_windows(E.find_speech(audio))
    words = []
    if windows:
        E.say(stage='start'); ears = Ears(); ears.beam = 5
        for i, w in enumerate(windows):
            words += ears.window(audio, w['a'], w['b'], w['speech'], 'en')
            E.say(window=i, progress=(i + 1) / len(windows))
    if voices and words:
        E.say(stage='voices'); last = [0.0]
        def prog(f):
            if f - last[0] >= 0.05: last[0] = f; E.say(stage='voices', progress=f)
        from app.speakers import who_spoke
        E.assign_speakers(words, who_spoke(audio, 0, prog))
        # The first word of a sentence belongs with the rest of that sentence, and so does the last one.
        ends = lambda w: bool(E.SENTENCE_END.search(w['w']))
        for i in range(1, len(words) - 1):
            a, b, c = words[i - 1], words[i], words[i + 1]
            if ends(a) and not ends(b) and b.get('spk') == a.get('spk') != c.get('spk'): b['spk'] = c.get('spk')
            elif ends(b) and not ends(a) and b.get('spk') == c.get('spk') != a.get('spk'): b['spk'] = a.get('spk')
    E.say(result=[{k: x[k] for k in ('start', 'end', 'speaker', 'text')} for x in E.build_segments(words)])

sys.stdout.reconfigure(encoding='utf-8')
main(sys.argv[2], sys.argv[3] == '1')