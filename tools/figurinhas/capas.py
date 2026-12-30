"""The sheet of still pictures shown in the panel: one for each line of src/core/gifs.js, ten in a row."""
import re,pathlib
from PIL import Image
root=pathlib.Path('.'); ids=re.findall(r"\['([0-9a-f]{4,5})', '[a-z]+', ", (root/'src/core/gifs.js').read_text()); print(len(ids))
W=10; sheet=Image.new('RGBA',(W*96,-(-len(ids)//W)*96))
for n,i in enumerate(ids):
    im=Image.open(root/f'src-tauri/figurinhas/{i}.webp'); best=None
    # the frame with most to see among those of the middle
    if i=='1f440': im.seek(0); best=(1,im.convert('RGBA').resize((96,96),Image.LANCZOS))
    for f in [] if best else range(im.n_frames//4, im.n_frames*3//4+1):
        im.seek(f); a=im.convert('RGBA').resize((96,96),Image.LANCZOS); s=sum(a.getchannel('A').resize((24,24)).getdata())
        if best is None or s>best[0]*1.02: best=(s,a)
    sheet.paste(best[1],(n%W*96,n//W*96))
sheet.save(root/'src/assets/figurinhas.webp',quality=70,alpha_quality=60,method=6); print((root/'src/assets/figurinhas.webp').stat().st_size)
