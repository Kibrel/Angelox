import struct, sys, json, collections

def read_vlq(data, pos):
    val = 0
    while True:
        b = data[pos]
        pos += 1
        val = (val << 7) | (b & 0x7F)
        if not (b & 0x80):
            return val, pos

def parse_smf(path):
    with open(path, 'rb') as f:
        data = f.read()
    assert data[0:4] == b'MThd', 'not a midi'
    hlen = struct.unpack('>I', data[4:8])[0]
    fmt, ntr, div = struct.unpack('>HHH', data[8:14])
    pos = 8 + hlen
    tracks = []
    for t in range(ntr):
        assert data[pos:pos+4] == b'MTrk'
        tlen = struct.unpack('>I', data[pos+4:pos+8])[0]
        tdata = data[pos+8:pos+8+tlen]
        pos += 8 + tlen
        tracks.append(parse_track(tdata))
    return fmt, div, tracks

def parse_track(tdata):
    pos = 0
    tick = 0
    running = None
    events = []
    while pos < len(tdata):
        delta, pos = read_vlq(tdata, pos)
        tick += delta
        if tdata[pos] & 0x80:
            status = tdata[pos]
            pos += 1
            if status < 0xF0:
                running = status
        else:
            status = running
            if status is None:
                break
        if status == 0xFF:
            mtype = tdata[pos]; pos += 1
            ln, pos = read_vlq(tdata, pos)
            payload = tdata[pos:pos+ln]; pos += ln
            events.append((tick, 'meta', mtype, payload))
            if mtype == 0x2F:
                break
        elif status in (0xF0, 0xF7):
            ln, pos = read_vlq(tdata, pos)
            pos += ln
        else:
            hi = status & 0xF0
            n = 2 if hi in (0x80, 0x90, 0xA0, 0xB0, 0xE0) else 1
            payload = tdata[pos:pos+n]; pos += n
            events.append((tick, 'midi', status, payload))
    return events

def build(path):
    fmt, div, tracks = parse_smf(path)
    # tempo map from all tracks
    tempo = [(0, 500000)]
    for tr in tracks:
        for (tick, kind, a, payload) in tr:
            if kind == 'meta' and a == 0x51:
                us = int.from_bytes(payload, 'big')
                tempo.append((tick, us))
    tempo.sort()
    # dedupe (same tick: last wins)
    tmap = []
    for tick, us in tempo:
        if tmap and tmap[-1][0] == tick:
            tmap[-1] = (tick, us)
        else:
            tmap.append((tick, us))

    def tick_to_sec(tick):
        sec = 0.0
        prev_tick = 0
        prev_us = tmap[0][1]
        for (tk, us) in tmap[1:]:
            if tick <= tk:
                break
            sec += (tk - prev_tick) * prev_us / 1e6 / div
            prev_tick, prev_us = tk, us
        sec += (tick - prev_tick) * prev_us / 1e6 / div
        return sec

    bpm = 60000000 / tmap[0][1]
    notes = []
    meta = {'name': '', 'fmt': fmt, 'div': div, 'bpm': bpm, 'tracks': len(tracks)}
    for ti, tr in enumerate(tracks):
        open_notes = collections.defaultdict(list)
        for (tick, kind, a, payload) in tr:
            if kind == 'meta':
                if a == 0x03:
                    meta['name'] = payload.decode('latin1', 'ignore')
                elif a == 0x58:
                    meta.setdefault('ts', (payload[0], payload[1]))
                continue
            hi = a & 0xF0
            ch = a & 0x0F
            if hi == 0x90 and payload[1] > 0:
                open_notes[(ch, payload[0])].append((tick, payload[1]))
            elif hi == 0x80 or (hi == 0x90 and payload[1] == 0):
                key = (ch, payload[0])
                if open_notes[key]:
                    st, vel = open_notes[key].pop(0)
                    notes.append({'t': tick_to_sec(st), 'd': tick_to_sec(tick) - tick_to_sec(st),
                                  'p': payload[0], 'v': vel, 'tr': ti, 'ch': ch})
        for key, lst in open_notes.items():
            for (st, vel) in lst:
                notes.append({'t': tick_to_sec(st), 'd': 0.02, 'p': key[1], 'v': vel, 'tr': ti, 'ch': key[0]})
    notes.sort(key=lambda n: (n['t'], n['p']))
    # trailing time
    last = max([n['t'] + n['d'] for n in notes], default=0)
    meta['lastNoteEnd'] = last
    return meta, notes, tmap, div

if __name__ == '__main__':
    for path in sys.argv[1:]:
        meta, notes, tmap, div = build(path)
        print(json.dumps(meta, ensure_ascii=False))
        print('notes', len(notes))
        print('tracks note counts', collections.Counter(n['tr'] for n in notes))
        print('pitch min/max', min(n['p'] for n in notes), max(n['p'] for n in notes))
        print('tempo map', [(round(t * 1, 2), round(60000000 / u, 2)) for t, u in tmap][:10])
        print('first 12', [{'t': round(n['t'], 3), 'd': round(n['d'], 3), 'p': n['p'], 'v': n['v'], 'tr': n['tr']} for n in notes[:12]])
        durs = sorted(n['d'] for n in notes)
        print('dur median', durs[len(durs)//2], 'max', durs[-1])
        print('---')
