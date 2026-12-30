"""Speaks tools/aulas/falas.cjs with Kokoro (Apache-2.0) and writes the parts and their lengths.

  python -I voz.py <folder with kokoro-v1.0.onnx and voices-v1.0.bin> <falas.json> <out folder> [pt voice]
"""
import hashlib, json, pathlib, re, sys
import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

model, script, out = (pathlib.Path(item) for item in sys.argv[1:4])
VOICES = {'pt': (sys.argv[4] if len(sys.argv) > 4 else 'pf_dora', 'pt-br', 0.98), 'en': ('af_heart', 'en-us', 1.0), 'es': ('ef_dora', 'es', 1.0)}
# Names that the reader of each language would say wrongly.
SAY = {
    'pt': [('YouTube', 'Iutúbi'), ('TikTok', 'Tique Tóque'), ('Reels', 'Ríus'), ('MP4', 'ême pê quatro'), ('GIF', 'guífi'), ('webcam', 'uébi quém'), ('Teleprompter', 'Teleprômpiter'), ('zoom', 'zum'), ('Edit Master', 'Édit Máster'), ('Control F nove', 'Contrôl éfi nove')],
    'en': [('MP4', 'M P 4'), ('GIF', 'giff')],
    'es': [('YouTube', 'Yutúb'), ('TikTok', 'Tic Toc'), ('Reels', 'Rils'), ('MP4', 'eme pe cuatro'), ('GIF', 'guif'), ('webcam', 'uebcam'), ('Edit Master', 'Édit Máster'), ('zoom', 'zum')],
}
kokoro = Kokoro(str(model / 'kokoro-v1.0.onnx'), str(model / 'voices-v1.0.bin'))
out.mkdir(parents=True, exist_ok=True)

def speak(text, language, hurry=1.0):
    voice, code, speed = VOICES[language]
    for name, sound in SAY[language]:
        text = re.sub(rf'\b{re.escape(name)}\b', sound, text)
    speed = round(speed * hurry, 3)
    file = out / f"{hashlib.sha256(f'{voice}{speed}{text}'.encode()).hexdigest()[:16]}.wav"
    if not file.exists():
        sound, rate = kokoro.create(text, voice=voice, speed=speed, lang=code)
        loud = np.flatnonzero(np.abs(sound) > 0.012)
        sound = sound[max(0, loud[0] - rate // 50):loud[-1] + rate // 12]
        edge = rate // 200
        sound[:edge] *= np.linspace(0, 1, edge); sound[-edge * 4:] *= np.linspace(1, 0, edge * 4)
        sf.write(file, sound, rate)
    return str(file), round(sf.info(file).duration, 3)

book = {}
for lesson, lines in json.loads(script.read_text()).items():
    book[lesson] = []
    for line in lines:
        cut = [[part.strip() for part in text.split('|')] for text in line]
        assert len({len(parts) for parts in cut}) == 1, (lesson, line)
        parts = []
        for index in range(len(cut[0])):
            part = {'pt': speak(cut[0][index], 'pt')}
            for language, text in (('en', cut[1][index]), ('es', cut[2][index])):
                part[language] = speak(text, language)
                room = part['pt'][1] + 0.25
                if part[language][1] > room:  # The film follows the Portuguese voice: the others hurry a little.
                    part[language] = speak(text, language, min(1.18, part[language][1] / room))
            parts.append(part)
        book[lesson].append(parts)
(out / 'vozes.json').write_text(json.dumps(book))
late = [(lesson, i, l, p[l][1] - p['pt'][1]) for lesson, lines in book.items() for i, parts in enumerate(lines) for p in parts for l in ('en', 'es') if p[l][1] - p['pt'][1] > 0.6]
print(len(late), 'longer than the Portuguese', late)
