# Puts the Omira Staffing logo, with nothing behind it, in the top right corner of an intro video, into the picture itself, so it stays there in full screen and on a saved copy.
# The result is an MP4 every browser plays. The sound is taken over as it is. The original file is only read.
import sys, os, json, struct
import av

FACE = 0.31   # how wide the logo is, against the short side of the picture
EDGE = 0.035  # how far it stays from the edges

LIGHT = 135   # how light (0 to 255) nearly all of that corner has to be before the logo with black letters can be read on it

def turns(frame):
    """Phones film sideways and say how to hold the picture. The new picture is stored upright."""
    m = None
    try:
        for s in frame.side_data:
            if 'DISPLAYMATRIX' in str(s.type).upper(): m = struct.unpack('<9i', bytes(s)[:36])
    except Exception: m = None
    r = round(-(frame.rotation or 0)) % 360
    if 45 <= r < 135: return [('transpose', 'cclock_flip' if m and m[3] > 0 else 'clock')]
    if 135 <= r < 225: return [('hflip', '')] * (not m or m[0] < 0) + [('vflip', '')] * (not m or m[4] < 0)
    if 225 <= r < 315: return [('transpose', 'clock_flip' if m and m[3] < 0 else 'cclock')]
    return [('vflip', '')] if m and m[4] < 0 else []

def chain(g, at, steps):
    for name, args in steps:
        n = g.add(name, args) if args else g.add(name)
        at.link_to(n); at = n
    return at

class Marker:
    def __init__(self, frame, tb, logo):
        g = av.filter.Graph(); g.threads = 2; t = turns(frame); w, h = (frame.height, frame.width) if any(n == 'transpose' for n, _ in t) else (frame.width, frame.height)
        k = min(1.0, 1920 / max(w, h), 1080 / min(w, h)); self.w, self.h = max(2, round(w * k / 2) * 2), max(2, round(h * k / 2) * 2); short = min(self.w, self.h); lw = max(24, round(short * FACE / 2) * 2); edge = round(short * EDGE)
        self.src = g.add_buffer(width=frame.width, height=frame.height, format=frame.format.name, time_base=tb)
        bright = int(getattr(frame, 'color_trc', 0) or 0) in (16, 18)  # an iPhone's HDR film, brought back to normal colours
        size = f'{self.w}:{self.h}'; colour = ':out_color_matrix=bt709:out_range=tv' + (':out_primaries=bt709:out_transfer=bt709' if bright else '')
        first = [('scale', (size if not any(n == 'transpose' for n, _ in t) else f'{self.h}:{self.w}') + ':flags=bicubic' + colour), ('format', 'yuv420p')]
        film = chain(g, self.src, first + t + [('setsar', '1')])
        self.pic = g.add_buffer(width=logo.width, height=logo.height, format=logo.format.name, time_base=tb); mark = chain(g, self.pic, [('scale', f'{lw}:-1:flags=area'), ('format', 'yuva420p')])
        over = g.add('overlay', f'x=W-w-{edge}:y={edge}:format=yuv420:eof_action=repeat'); film.link_to(over, 0, 0); mark.link_to(over, 0, 1); end = chain(g, over, [('format', 'yuv420p')]); self.out = g.add('buffersink'); end.link_to(self.out); g.configure(); self.g = g
        logo.pts = 0; logo.time_base = tb; self.pic.push(logo); self.pic.push(None)
    def put(self, frame):
        self.src.push(frame); got = []
        while True:
            try: got.append(self.out.pull())
            except (av.error.BlockingIOError, av.error.EOFError): return got

def corner_is_light(src):
    """Looks at the corner where the logo goes, at five moments. Black letters only when it is light all over; anything else gets the white letters."""
    try:
        with av.open(src) as i:
            v = next(s for s in i.streams.video if 'attached_pic' not in str(s.disposition).lower()); long = i.duration or 0; seen = []
            def look(f):
                t = turns(f); g = av.filter.Graph(); a = g.add_buffer(width=f.width, height=f.height, format=f.format.name, time_base=v.time_base); k = 160 / min(f.width, f.height)
                end = chain(g, a, [('scale', f'{round(f.width * k / 2) * 2}:{round(f.height * k / 2) * 2}:flags=area:out_range=pc'), ('format', 'gray')] + t); out = g.add('buffersink'); end.link_to(out); g.configure(); g.push(f); g.push(None); p = out.pull(); d = bytes(p.planes[0]); line = p.planes[0].line_size
                short = min(p.width, p.height); e = round(short * EDGE); w = round(short * FACE); h = round(w * 0.584)
                for y in range(e, e + h): seen.extend(d[y * line + p.width - e - w:y * line + p.width - e])
            if long:
                for part in (0.1, 0.3, 0.5, 0.7, 0.9):
                    try: i.seek(int(long * part + (i.start_time or 0))); look(next(i.decode(v)))
                    except (av.error.FFmpegError, StopIteration): continue
            else:  # a film made in a browser does not say how long it is
                for n, f in enumerate(i.decode(v)):
                    if n % 30 == 0: look(f)
                    if n >= 120: break
            seen.sort(); return bool(seen) and seen[len(seen) // 12] >= LIGHT
    except Exception: return False

def cut_short(src):
    """True when an MP4 or MOV says it is longer than the file that arrived: it was cut off on the phone, before it was sent."""
    size = os.path.getsize(src); at = 0
    with open(src, 'rb') as f:
        for _ in range(200):
            if at + 8 > size: return False
            f.seek(at); h = f.read(16); n = struct.unpack('>I', h[:4])[0]
            if at == 0 and h[4:8] != b'ftyp': return False
            if n == 1 and len(h) == 16: n = struct.unpack('>Q', h[8:16])[0]
            if n == 0: return False
            if n < 8: return False
            if at + n > size: return True
            at += n
    return False

def main(src, black, white, out_file):
    light = corner_is_light(src)
    with av.open(black if light else white) as p: logo = next(p.decode(video=0)).reformat(format='rgba')
    with av.open(src) as i:
        films = [s for s in i.streams.video if 'attached_pic' not in str(s.disposition).lower()]
        if not films: return {'error': 'That file has no picture in it.'}
        v = films[0]; v.codec_context.thread_count = 2; v.codec_context.thread_type = 'AUTO'; tb = v.time_base
        sounds = [s for s in i.streams.audio if s.codec_context is not None and s.codec_context.name]; a = next((s for s in sounds if s.codec_context.name.startswith('aac')), sounds[0] if sounds else None); keep = bool(a) and a.codec_context.name == 'aac'
        fps = float(v.average_rate or v.guessed_rate or 30); step = (1 / 30 if fps > 40 else 0); o = av.open(out_file, 'w', format='mp4', options={'movflags': '+faststart'}); mark = ov = None; oa = None; due = None; frames = 0; last = first = None
        if a: oa = o.add_stream_from_template(a) if keep else o.add_stream('aac', rate=48000)
        if a and not keep: oa.bit_rate = 128000; oa.codec_context.layout = 'stereo' if (a.codec_context.channels or 1) > 1 else 'mono'; ear = av.AudioResampler(format='fltp', layout=oa.codec_context.layout.name, rate=48000)
        def sound(f):
            for r in ear.resample(f) or []:
                for p in oa.encode(r): o.mux(p)
        def write(f):
            nonlocal frames, first, last
            f.pict_type = 0; frames += 1; last = float(f.pts * tb); first = last if first is None else first
            for p in ov.encode(f): o.mux(p)
        heard = 0.0; held = []  # sound that comes before the first picture waits for the video to be set up
        for packet in i.demux([s for s in (v, a) if s]):
            if packet.stream is a:
                if packet.pts is not None: heard = max(heard, float((packet.pts + (packet.duration or 0)) * packet.time_base))
                if keep:
                    if packet.dts is None: continue
                    packet.stream = oa; held.append(packet) if ov is None else o.mux(packet)
                else:
                    for f in packet.decode(): sound(f) if ov is not None else held.append(f)
                continue
            try: got = packet.decode()
            except av.error.InvalidDataError: continue
            for f in got:
                if f.pts is None: continue
                if step:
                    t = float(f.pts * tb)
                    if due is not None and t < due - step * 0.35: continue
                    due = t + step if due is None or t - due > step else due + step
                if mark is None:
                    mark = Marker(f, tb, logo); ov = o.add_stream('libx264', rate=30 if step else (v.average_rate or 30), options={'preset': 'veryfast', 'crf': '21', 'maxrate': '7M', 'bufsize': '14M', 'threads': '2'}); c = ov.codec_context; c.width, c.height, c.pix_fmt, c.time_base = mark.w, mark.h, 'yuv420p', tb
                    c.color_primaries = c.color_trc = c.colorspace = 1; c.color_range = 1
                    for x in held: o.mux(x) if keep else sound(x)
                    held = []
                for x in mark.put(f): write(x)
        if ov is None: return {'error': 'That video has no picture that could be read.'}
        for x in mark.put(None): write(x)
        for p in ov.encode(None): o.mux(p)
        if a and not keep:
            sound(None)
            for p in oa.encode(None): o.mux(p)
        o.close(); was = float(i.duration or 0) / 1e6; short = cut_short(src)
        if short: was = max(heard, last or 0.0) - max(0.0, float(i.start_time or 0) / 1e6)  # only what is really there can be kept
    with av.open(out_file) as c:
        now = float(c.duration or 0) / 1e6
        if not frames or (was and abs(now - was) > max(1.0, was * 0.03)): return {'error': f'The new video is {now:.1f} seconds long and the first one {was:.1f}.'}
        return {'seconds': round(now, 2), 'width': mark.w, 'height': mark.h, 'frames': frames, 'sound': bool(c.streams.audio), 'short': short, 'letters': 'black' if light else 'white'}

if __name__ == '__main__':
    if hasattr(os, 'nice'): os.nice(15)  # the app itself always goes first
    print(json.dumps(main(*sys.argv[1:5])))
