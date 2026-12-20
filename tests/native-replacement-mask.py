import json
import sys
from PIL import Image, ImageChops

mode = sys.argv[1]
if mode == "colors":
    image = Image.open(sys.argv[2]).convert("RGB")
    channels = image.split()
    result = {}
    for name, channel_index in (("red", 0), ("green", 1), ("blue", 2)):
        channel = channels[channel_index]
        others = ImageChops.lighter(channels[(channel_index + 1) % 3], channels[(channel_index + 2) % 3])
        bright = channel.point(lambda n: 255 if n > 95 else 0)
        saturated = others.point(lambda n: 255 if n < 40 else 0)
        mask = ImageChops.multiply(bright, saturated)
        box = mask.getbbox()
        if box is None:
            result[name] = {"pixels": 0, "bbox": None, "centroid": None}
            continue
        x0, y0, x1, y1 = box
        count = 0
        sum_x = 0
        sum_y = 0
        binary = mask.load()
        for y in range(y0, y1):
            for x in range(x0, x1):
                if binary[x, y]:
                    count += 1
                    sum_x += x
                    sum_y += y
        result[name] = {
            "pixels": count,
            "bbox": [x0, y0, x1, y1],
            "centroid": [sum_x / count + 0.5, sum_y / count + 0.5],
        }
    print(json.dumps(result))
elif mode == "silhouette":
    background = Image.open(sys.argv[2]).convert("RGB")
    image = Image.open(sys.argv[3]).convert("RGB")
    points = json.loads(sys.argv[4])
    diff = ImageChops.difference(image, background)
    r, g, b = diff.split()
    mask = ImageChops.lighter(ImageChops.lighter(r, g), b).point(lambda n: 255 if n > 14 else 0)
    box = mask.getbbox()
    binary = mask.load()
    width, height = image.size
    inside = {}
    for name, (x, y) in points.items():
        px, py = int(round(x)), int(round(y))
        inside[name] = 0 <= px < width and 0 <= py < height and binary[px, py] == 255
    print(json.dumps({
        "bbox": list(box) if box is not None else None,
        "pixels": mask.histogram()[255],
        "inside": inside,
    }))
else:
    raise SystemExit("Unknown mode: " + mode)
