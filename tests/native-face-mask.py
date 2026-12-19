import json
import sys
from PIL import Image, ImageChops

red, green, blue = Image.open(sys.argv[1]).convert("RGB").split()
bright = [channel.point(lambda n: 255 if n > 95 else 0) for channel in (red, green, blue)]
dark = [channel.point(lambda n: 255 if n < 40 else 0) for channel in (red, green, blue)]
combinations = {"front": (bright[0], dark[1], dark[2]),
                "back": (dark[0], bright[1], bright[2]),
                "edge": (dark[0], bright[1], dark[2]),
                "opposite": (dark[0], dark[1], bright[2])}
print(json.dumps({
    name: ImageChops.multiply(ImageChops.multiply(a, b), c).histogram()[255]
    for name, (a, b, c) in combinations.items()
}))

