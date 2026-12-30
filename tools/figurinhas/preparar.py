"""Makes the animated stickers smaller. Originals: Noto Animated Emoji, by Google, CC BY 4.0,
https://fonts.gstatic.com/s/e/notoemoji/latest/<code>/512.webp, saved in ./originais. Needs Pillow."""
import pathlib,sys
from PIL import Image, ImageSequence
src=pathlib.Path('originais'); out=pathlib.Path('src-tauri/figurinhas'); out.mkdir(exist_ok=True)
tot=0
for f in sorted(src.glob('*.webp')):
    if f.stat().st_size<2000: continue
    im=Image.open(f); n=getattr(im,'n_frames',1)
    if n<2: print('parada',f.name); continue
    frames=[];times=[];carry=0
    for i in range(n):
        im.seek(i); d=im.info.get('duration',33)
        # every second frame is enough for a sticker, with the time of both
        if n>18 and i%2: times[-1]+=d; continue
        frames.append(im.convert('RGBA').resize((320,320),Image.LANCZOS)); times.append(d)
    o=out/f"{f.stem.replace('_fe0f','')}.webp"; frames[0].save(o,save_all=True,append_images=frames[1:],duration=times,loop=0,quality=50,alpha_quality=30,method=6)
    tot+=o.stat().st_size; print(f.stem,n,len(frames),round(sum(times)/1000,2),o.stat().st_size//1024,'KB')
print('total',round(tot/1e6,1),'MB')
