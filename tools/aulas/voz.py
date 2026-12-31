"""Speaks tools/aulas/falas.cjs with Kokoro (Apache-2.0) and writes the parts and their lengths.

  python -I voz.py <folder with kokoro-v1.0.onnx and voices-v1.0.bin> <falas.json> <out folder> [pt en es]

falas.json comes from: node -p "JSON.stringify(require('./tools/aulas/falas.cjs').FALAS)"
"""
import hashlib, json, pathlib, re, sys
import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

model, script, out = (pathlib.Path(item) for item in sys.argv[1:4])
VOICES = {'pt': ('pf_dora', 'pt-br', 0.98), 'en': ('af_heart', 'en-us', 1.0), 'es': ('ef_dora', 'es', 1.0)}
# Names that the reader of each language would say wrongly.
SAY = {
    'pt': [('YouTube', 'Iutúbi'), ('TikTok', 'Tique Tóque'), ('Reels', 'Ríus'), ('MP4', 'ême pê quatro'), ('GIF', 'guífi'), ('webcam', 'uébi quém'), ('Teleprompter', 'Teleprômpiter'), ('zoom', 'zum'), ('Edit Master', 'Édit Máster'), ('Control F nove', 'Contrôl éfi nove')],
    'en': [('MP4', 'M P 4'), ('GIF', 'giff')],
    'es': [('YouTube', 'Yutúb'), ('TikTok', 'Tic Toc'), ('Reels', 'Rils'), ('MP4', 'eme pe cuatro'), ('GIF', 'guif'), ('webcam', 'uebcam'), ('Edit Master', 'Édit Máster'), ('zoom', 'zum')],
}
kokoro = Kokoro(str(model / 'kokoro-v1.0.onnx'), str(model / 'voices-v1.0.bin'))
out.mkdir(parents=True, exist_ok=True)

def speak(text, language):
    voice, code, speed = VOICES[language]
    for name, sound in SAY[language]:
        text = re.sub(rf'\b{re.escape(name)}\b', sound, text)
    file = out / f"{hashlib.sha256(f'{voice}{speed}{text}'.encode()).hexdigest()[:16]}.wav"
    if not file.exists():
        sound, rate = kokoro.create(text, voice=voice, speed=speed, lang=code)
        loud = np.flatnonzero(np.abs(sound) > 0.012)
        sound = sound[max(0, loud[0] - rate // 50):loud[-1] + rate // 12]
        edge = rate // 200
        sound[:edge] *= np.linspace(0, 1, edge); sound[-edge * 4:] *= np.linspace(1, 0, edge * 4)
        sf.write(file, sound, rate)
    return str(file), round(sf.info(file).duration, 3)

only = sys.argv[4:] or list(VOICES)
for language in only:
    index = list(VOICES).index(language)
    book = {lesson: [[speak(part.strip(), language) for part in line[index].split('|')] for line in lines] for lesson, lines in json.loads(script.read_text()).items()}
    (out / f'vozes.{language}.json').write_text(json.dumps(book))
    print(language, round(sum(length for lines in book.values() for line in lines for _, length in line)), 's')
