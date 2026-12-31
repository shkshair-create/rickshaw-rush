#!/usr/bin/env python3
"""Shrink the JPEG/PNG textures inside a .glb by re-encoding them as WebP.

Usage: python3 -I tools/shrink-glb.py [--max 1024] [--quality 80] file.glb [...]

Each embedded JPEG or PNG image is resized so its longest side is at most --max
pixels and saved as WebP (EXT_texture_webp, the same way rickshaw.glb is stored).
The file is rewritten only when it gets smaller. Files that use meshopt
compression are skipped: their buffer offsets would need rewriting too.
Requires Pillow.
"""
import io
import json
import struct
import sys

from PIL import Image


def read_glb(path):
    data = open(path, 'rb').read()
    magic, version, total = struct.unpack('<4sII', data[:12])
    if magic != b'glTF' or version != 2:
        raise ValueError('not a glb 2.0 file')
    chunks = []
    off = 12
    while off < total:
        clen, ctype = struct.unpack('<II', data[off:off + 8])
        chunks.append((ctype, data[off + 8:off + 8 + clen]))
        off += 8 + clen
    j = json.loads(chunks[0][1].decode('utf8'))
    binc = chunks[1][1] if len(chunks) > 1 else b''
    return j, binc


def write_glb(path, j, binc):
    jb = json.dumps(j, separators=(',', ':')).encode('utf8')
    jb += b' ' * ((4 - len(jb) % 4) % 4)
    binc += b'\0' * ((4 - len(binc) % 4) % 4)
    total = 12 + 8 + len(jb) + 8 + len(binc)
    out = struct.pack('<4sII', b'glTF', 2, total)
    out += struct.pack('<II', len(jb), 0x4E4F534A) + jb
    out += struct.pack('<II', len(binc), 0x004E4942) + binc
    open(path, 'wb').write(out)


def shrink(path, max_side, quality):
    j, binc = read_glb(path)
    exts = set(j.get('extensionsUsed', []))
    if 'EXT_meshopt_compression' in exts:
        return 'skipped (meshopt-compressed)'
    if any('uri' in b for b in j.get('buffers', [])):
        return 'skipped (external buffer)'
    images = j.get('images', [])
    if not images:
        return 'no images'
    bvs = j['bufferViews']
    new_bytes = {}  # bufferView index -> new bytes
    for idx, im in enumerate(images):
        if 'bufferView' not in im or im.get('mimeType') not in ('image/jpeg', 'image/png'):
            continue
        bv = bvs[im['bufferView']]
        raw = binc[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
        img = Image.open(io.BytesIO(raw))
        img = img.convert('RGBA' if 'A' in img.mode else 'RGB')
        if max(img.size) > max_side:
            s = max_side / max(img.size)
            img = img.resize((round(img.size[0] * s), round(img.size[1] * s)), Image.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, 'WEBP', quality=quality, method=6)
        if len(buf.getvalue()) >= len(raw):
            continue
        new_bytes[im['bufferView']] = (idx, buf.getvalue())
    if not new_bytes:
        return 'nothing smaller'
    # Rebuild the binary chunk with the new image bytes, keeping everything else in place.
    out = bytearray()
    for bi, bv in enumerate(bvs):
        if bi in new_bytes:
            payload = new_bytes[bi][1]
        else:
            o = bv.get('byteOffset', 0)
            payload = binc[o:o + bv['byteLength']]
        while len(out) % 4:
            out += b'\0'
        bv['byteOffset'] = len(out)
        bv['byteLength'] = len(payload)
        out += payload
    # Other buffer-bound data (accessors) points at bufferViews, so it moves with them.
    j['buffers'][0]['byteLength'] = len(out)
    for bi, (idx, _) in new_bytes.items():
        images[idx]['mimeType'] = 'image/webp'
        tex_ids = [t for t, tex in enumerate(j.get('textures', [])) if tex.get('source') == idx]
        for t in tex_ids:
            tex = j['textures'][t]
            tex.pop('source', None)
            tex.setdefault('extensions', {})['EXT_texture_webp'] = {'source': idx}
    for e in ('EXT_texture_webp',):
        if e not in exts:
            j.setdefault('extensionsUsed', []).append(e)
        if e not in j.get('extensionsRequired', []):
            j.setdefault('extensionsRequired', []).append(e)
    write_glb(path, j, bytes(out))
    return 'converted %d images' % len(new_bytes)


def main(argv):
    max_side, quality, files = 1024, 80, []
    i = 0
    while i < len(argv):
        if argv[i] == '--max':
            max_side = int(argv[i + 1]); i += 2
        elif argv[i] == '--quality':
            quality = int(argv[i + 1]); i += 2
        else:
            files.append(argv[i]); i += 1
    for f in files:
        before = __import__('os').path.getsize(f)
        result = shrink(f, max_side, quality)
        after = __import__('os').path.getsize(f)
        print(f, before, '->', after, result)


if __name__ == '__main__':
    main(sys.argv[1:])
