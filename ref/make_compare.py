from PIL import Image, ImageDraw
import sys

shot = '/downloads/cloud-browser-20261212-132653.png'
ref = '/downloads/torgo-messenger/ref/ym8-im.jpg'
out = '/downloads/torgo-messenger/ref/compare-live-vs-ym8.png'

a = Image.open(shot).convert('RGB').crop((330, 70, 802, 476))   # our IM window
b = Image.open(ref).convert('RGB')                              # the reference IM window

H = 520
a = a.resize((int(a.width * H / a.height), H), Image.LANCZOS)
b = b.resize((int(b.width * H / b.height), H), Image.LANCZOS)

def label(im, text, h=24):
    o = Image.new('RGB', (im.width, im.height + h), 'white')
    o.paste(im, (0, h))
    ImageDraw.Draw(o).text((8, 7), text, fill=(20, 20, 20))
    return o

a = label(a, 'TorGo Messenger - live site (v=31)')
b = label(b, 'Yahoo Messenger 8.x - reference')
gap = 28
o = Image.new('RGB', (a.width + b.width + gap, max(a.height, b.height)), (235, 235, 235))
o.paste(a, (0, 0))
o.paste(b, (a.width + gap, 0))
o.save(out)
print(out, o.size)
