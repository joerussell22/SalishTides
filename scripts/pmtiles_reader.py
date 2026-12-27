"""PMTiles v3 and Mapbox Vector Tile reading with the standard library only.

The archive layout is the one in site/vendor/pmtiles.js, for scripts and tests that need a few tiles offline:

    arc = Archive("site/tiles/depth_bands.pmtiles")
    for layer, kind, props, parts in arc.shapes(9, 81, 177):   # parts: rings (polygons) or lines, as (lon, lat)

Run on its own it describes one tile:  python scripts/pmtiles_reader.py site/tiles/depth_bands.pmtiles 9 82 178
"""
import gzip
import math
import struct
import sys

MVT = 1


def varint(buf, i):
    r = s = 0
    while True:
        b = buf[i]
        i += 1
        r |= (b & 0x7F) << s
        if not b & 0x80:
            return r, i
        s += 7


def fields(buf):
    """(field number, int or bytes) of one protobuf message."""
    i = 0
    while i < len(buf):
        key, i = varint(buf, i)
        fn, wt = key >> 3, key & 7
        if wt == 0:
            v, i = varint(buf, i)
            yield fn, v
        elif wt == 2:
            n, i = varint(buf, i)
            yield fn, buf[i:i + n]
            i += n
        elif wt == 5:
            yield fn, buf[i:i + 4]
            i += 4
        elif wt == 1:
            yield fn, buf[i:i + 8]
            i += 8
        else:
            raise ValueError("wire type %d" % wt)


def packed(buf):
    out, i = [], 0
    while i < len(buf):
        v, i = varint(buf, i)
        out.append(v)
    return out


def read_dir(buf):
    """A directory as the vendored reader decodes it: (tile id, run length, length, offset). Ids are deltas; a zero
    offset (after the first) continues the previous entry, any other offset is stored one too high."""
    cnt, pos = varint(buf, 0)
    ids, last = [], 0
    for _ in range(cnt):
        v, pos = varint(buf, pos)
        last += v
        ids.append(last)
    runs, lens, offs = [], [], []
    for col in (runs, lens):
        for _ in range(cnt):
            v, pos = varint(buf, pos)
            col.append(v)
    for i in range(cnt):
        v, pos = varint(buf, pos)
        offs.append(offs[i - 1] + lens[i - 1] if v == 0 and i > 0 else v - 1)
    return list(zip(ids, runs, lens, offs))


def tile_id(z, x, y):
    """zxyToTileId of the vendored reader."""
    d, s, xx, yy = 0, 1 << (z - 1), x, y
    while s > 0:
        rx, ry = 1 if xx & s else 0, 1 if yy & s else 0
        d += s * s * ((3 * rx) ^ ry)
        if ry == 0:
            if rx:
                xx, yy = s - 1 - xx, s - 1 - yy
            xx, yy = yy, xx
        s //= 2
    return (4 ** z - 1) // 3 + d


def inflate(raw, comp):
    if comp in (0, 1):
        return raw
    if comp == 2:
        return gzip.decompress(raw)
    raise ValueError("compression %d needs a library this reader does not use" % comp)


def shapes(buf, z, x, y):
    """(layer, geometry type, properties, parts) of every feature in one Mapbox Vector Tile.
    parts are the rings of a polygon (closed) or the lines of a line string, as (lon, lat) points."""
    n = 2 ** z
    for fn, layer in fields(buf):
        if fn != 3:
            continue
        keys, values, feats, extent, name = [], [], [], 4096, ""
        for f, v in fields(layer):
            if f == 1:
                name = v.decode()
            elif f == 2:
                feats.append(v)
            elif f == 3:
                keys.append(v.decode())
            elif f == 4:
                values.append(v)
            elif f == 5:
                extent = v
        for feat in feats:
            kind, tags, cmds = 0, [], []
            for f, v in fields(feat):
                if f == 2:
                    tags = packed(v)
                elif f == 3:
                    kind = v
                elif f == 4:
                    cmds = packed(v)
            props = dict((keys[a], next(fields(values[b]))[1]) for a, b in zip(tags[::2], tags[1::2]))
            parts, px, py, i = [[]], 0, 0, 0
            while i < len(cmds):
                cmd = cmds[i]
                i += 1
                cid, count = cmd & 7, cmd >> 3
                if cid == 7:                  # ClosePath: the ring ends where it began
                    parts[-1].append(parts[-1][0])
                    parts.append([])
                    continue
                if cid == 1 and parts[-1]:    # MoveTo: a new ring, or the next line of a multi-line feature
                    parts.append([])
                for _ in range(count):
                    dx, dy = cmds[i], cmds[i + 1]
                    i += 2
                    px += (dx >> 1) ^ -(dx & 1)
                    py += (dy >> 1) ^ -(dy & 1)
                    parts[-1].append(((x + px / extent) / n * 360 - 180,
                                      math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + py / extent) / n))))))
            yield name, kind, props, parts


class Archive:
    def __init__(self, path):
        self.fh = open(path, "rb")
        head = self.fh.read(127)
        if head[:7] != b"PMTiles" or head[7] != 3 or head[99] != MVT:
            raise ValueError("%s is not a PMTiles v3 vector tile archive" % path)
        self.icomp, self.tcomp = head[97], head[98]
        root_off, root_len, _, _, self.leaf, _, self.data = struct.unpack_from("<7Q", head, 8)
        self.entries = {}
        self.fh.seek(root_off)
        for tid, run, ln, off in read_dir(inflate(self.fh.read(root_len), self.icomp)):   # each root entry is a span of leaf directories
            self.fh.seek(self.leaf + off)
            for t, r, l, o in read_dir(inflate(self.fh.read(ln), self.icomp)):
                for j in range(max(r, 1)):   # a run is consecutive ids sharing one entry: the same bytes, such as empty tiles
                    self.entries[t + j] = (l, o)

    def tile(self, z, x, y):
        """The decoded bytes of one tile, or None when the archive has none there."""
        hit = self.entries.get(tile_id(z, x, y))
        if not hit:
            return None
        self.fh.seek(self.data + hit[1])
        return inflate(self.fh.read(hit[0]), self.tcomp)

    def shapes(self, z, x, y):
        buf = self.tile(z, x, y)
        return list(shapes(buf, z, x, y)) if buf else []


if __name__ == "__main__":
    if len(sys.argv) != 5:
        sys.exit("usage: pmtiles_reader.py <archive.pmtiles> <zoom> <x> <y>")
    arc = Archive(sys.argv[1])
    found = arc.shapes(int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]))
    print("%d tiles in the archive; tile %s %s: %d features" % (
        len(arc.entries), " ".join(sys.argv[2:]), "present" if found else "absent", len(found)))
    for layer in sorted(set(f[0] for f in found)):
        print("  %s: %d features" % (layer, sum(1 for f in found if f[0] == layer)))
