# Rapikan transparansi hasil render: bayangan lantai yang tipis di seluruh gambar dihapus,
# dan bayangan memudar ke tepi gambar, supaya tidak tampak kotak di atas latar krem.
# Jalankan:  blender -b -P scripts/clay/clean-alpha.py -- <folder-png>
import bpy, sys, glob, numpy as np

folder = sys.argv[sys.argv.index('--') + 1]
for path in sorted(glob.glob(f'{folder}/*.png')):
    img = bpy.data.images.load(path)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    a = px[..., 3]
    # bayangan sangat tipis → hilang; sisanya diperkuat sedikit supaya tetap lembut
    a = np.clip((a - 0.06) / 0.94, 0, 1)
    # pudar di tepi (15% terluar)
    ys, xs = np.mgrid[0:h, 0:w]
    edge = np.minimum.reduce([xs, w - 1 - xs, ys, h - 1 - ys]) / (0.15 * min(w, h))
    a = a * np.clip(edge, 0, 1) ** 1.5
    px[..., 3] = a
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    print('cleaned', path.split('/')[-1], 'corner alpha was', float(px[0, 0, 3]))
