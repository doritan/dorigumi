from pathlib import Path
from PIL import Image, ImageChops
import json
import sys

phase = sys.argv[1]
if not phase or any(c not in 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-' for c in phase):
    raise ValueError('Use a simple output phase name')
root = Path('.cache/performance')
results = []
for original in sorted((root / 'baseline').glob('*.png')):
    current = root / phase / original.name
    before = Image.open(original).convert('RGBA')
    after = Image.open(current).convert('RGBA')
    assert before.size == after.size, f'Screenshot dimensions changed: {original.name}'
    pixels_equal = before.size == after.size and ImageChops.difference(before, after).convert('RGB').getbbox() is None
    diff = ImageChops.difference(before, after).convert('RGB')
    pixels = diff.get_flattened_data() if hasattr(diff, 'get_flattened_data') else diff.getdata()
    changes = [max(pixel) for pixel in pixels if max(pixel)]
    ratio = len(changes) / (before.width * before.height)
    max_delta = max(changes, default=0)
    dom_equal = original.with_suffix('.html').read_text() == current.with_suffix('.html').read_text()
    results.append({'name': original.stem, 'pixels_equal': pixels_equal, 'dom_equal': dom_equal,
                    'changed_pixel_ratio': ratio, 'max_channel_delta': max_delta})
print(json.dumps({'phase': phase, 'results': results}, indent=2))
assert results and all(row['dom_equal'] and (row['pixels_equal'] or row['changed_pixel_ratio'] < 0.0001 and row['max_channel_delta'] <= 12) for row in results)
