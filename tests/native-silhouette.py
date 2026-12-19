import json
import sys
from PIL import Image, ImageChops

background = Image.open(sys.argv[1]).convert("RGB")
results = {}
for path in sys.argv[2:]:
    image = Image.open(path).convert("RGB")
    diff = ImageChops.difference(image, background)
    r, g, b = diff.split()
    mask = ImageChops.lighter(ImageChops.lighter(r, g), b).point(lambda n: 255 if n > 14 else 0)
    x0, y0, x1, y1 = mask.getbbox()
    w, h = image.size
    results[path] = {
        "bounds": [x0, y0, x1, y1], "center": [(x0+x1)/(2*w), (y0+y1)/(2*h)],
        "height": (y1-y0)/h, "foreground_pixels": mask.histogram()[255],
    }
print(json.dumps(results,indent=2))

