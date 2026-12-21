import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import paths as P

charts = json.load(open(os.path.join(P.BUILD, 'charts_final.json'), encoding='utf-8'))

META = {
    'badapple': dict(id='badapple', title='Bad Apple!!', artist='Music Box Arrange',
                     audio='assets/audio/badapple.mp3', cover='assets/covers/badapple.png',
                     bpm=192, color='#a78bfa'),
    'bones': dict(id='bones', title='Bones', artist='Music Box Arrange',
                  audio='assets/audio/bones.mp3', cover='assets/covers/bones.jpg',
                  bpm=114, color='#67e8f9'),
    'huangtangyao': dict(id='huangtangyao', title='荒唐谣', artist='DOUDOU',
                         audio='assets/audio/huangtangyao.mp3',
                         cover='assets/covers/huangtangyao.jpg',
                         bpm=96, color='#fbbf24'),
    'badapple_orig': dict(id='badapple_orig', title='Bad Apple!! (Original)',
                          artist='Alstroemeria Records',
                          audio='assets/audio/badapple_orig.mp3',
                          cover='assets/covers/badapple_orig.jpg',
                          bpm=138, color='#f87171'),
    'leyixiaolao': dict(id='leyixiaolao', title='乐意效劳', artist='こっちのけんと',
                        audio='assets/audio/leyixiaolao.mp3',
                        cover='assets/covers/leyixiaolao.jpg',
                        bpm=148, color='#34d399'),
}

out = []
for sid, c in charts.items():
    m = META[sid]
    diffs = {}
    for d in ('easy', 'normal', 'hard'):
        diffs[d] = {'level': c['charts'][d]['level'], 'notes': c['charts'][d]['notes']}
    rec = dict(m)
    rec.update(duration=round(c['duration'], 3), charts=diffs)
    rec['noteCount'] = {d: len(diffs[d]['notes']) for d in diffs}
    out.append(rec)

js = '// Angelox built-in charts (generated from MIDI, aligned to the MP3 timeline)\n'
js += 'window.ANGELOX_BUILTIN = ' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n'
path = P.OUT_JS
open(path, 'w', encoding='utf-8').write(js)
print('size', round(os.path.getsize(path) / 1024, 1), 'KB')
for r in out:
    print(r['id'], r['duration'], r['bpm'], r['noteCount'])
