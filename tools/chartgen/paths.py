"""Shared paths for the Angelox chart pipeline.

Everything is relative to this folder, so the scripts run straight from the
project without editing any hard-coded path.
"""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
AUDIO = os.path.join(ROOT, 'assets', 'audio')
COVERS = os.path.join(ROOT, 'assets', 'covers')
MIDI = os.path.join(HERE, 'midi')
BUILD = os.path.join(HERE, 'build')
OUT_JS = os.path.join(ROOT, 'js', 'charts.builtin.js')

os.makedirs(BUILD, exist_ok=True)

# chart -> source files
SONGS = {
    'badapple': dict(mid=os.path.join(MIDI, 'badapple.mid'), mp3=os.path.join(AUDIO, 'badapple.mp3')),
    'bones': dict(mid=os.path.join(MIDI, 'bones.mid'), mp3=os.path.join(AUDIO, 'bones.mp3')),
    'huangtangyao': dict(mid=os.path.join(MIDI, 'huangtangyao.mid'), mp3=os.path.join(AUDIO, 'huangtangyao.mp3')),
    'badapple_orig': dict(mid=os.path.join(MIDI, 'badapple_orig.mid'), mp3=os.path.join(AUDIO, 'badapple_orig.mp3')),
    'leyixiaolao': dict(mid=os.path.join(MIDI, 'leyixiaolao.mid'), mp3=os.path.join(AUDIO, 'leyixiaolao.mp3')),
    'huanleansi': dict(mid=os.path.join(MIDI, 'huanleansi.mid'), mp3=os.path.join(AUDIO, 'huanleansi.mp3')),
}
