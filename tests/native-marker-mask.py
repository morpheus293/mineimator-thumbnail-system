import json
import sys
from PIL import Image, ImageChops

image = Image.open(sys.argv[1]).convert("RGB")
channels = image.split()
points = []
for i, channel in enumerate(channels):
    others = ImageChops.lighter(channels[(i+1)%3], channels[(i+2)%3])
    bright = channel.point(lambda n: 255 if n > 95 else 0)
    saturated = others.point(lambda n: 255 if n < 40 else 0)
    mask = ImageChops.multiply(bright, saturated)
    box = mask.getbbox()
    if box is None:
        raise RuntimeError(f"Color marker {i} was missing")
    x, y, right, bottom = box
    if right-x > 30 or bottom-y > 30:
        raise RuntimeError(f"Color marker {i} was ambiguous: {box}")
    points.append([(x+right)/2, (y+bottom)/2])
print(json.dumps(points))

