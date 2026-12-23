# chartgen — 从 MIDI + MP3 生成 Angelox 谱面

复现内置谱面的完整流水线，输出 **4 键定轨（4K）** 谱面。依赖：Python 3、`numpy`、`ffmpeg`（用于把 mp3 转成 wav 取特征）。

```
tools/chartgen/
├─ midi/badapple.mid, bones.mid   源 MIDI
├─ build/                        中间结果（脚本自动生成）
├─ warp.json                     MIDI → MP3 的全局时间映射（scale + offset + 漂移点）
├─ paths.py                      所有路径相对本目录，直接跑不用改路径
├─ midi_parse.py                 SMF 解析（只取 note on/off、tempo、音域）
├─ audio_env.py                  mp3 → 起音包络
├─ align_chroma.py               chroma 互相关搜「时间缩放 + 偏移」，输出对齐参数
├─ make_charts.py                MIDI 音符 → 三难度 2 轨谱面（过滤、分轨、长按）
├─ make_charts_audio.py          直接从音频抓谱（MIDI 与录音对不上时用）
├─ finalize_charts.py            分窗校正偏移 + 同轨最小间隔
├─ refine_snap.py                每个音符 ±90ms 吸附到真实 onset 峰
├─ fix_holds.py                  收尾：长键尾巴与前一个音留出空档，避免同轨叠按
├─ verify_charts.py              用起音强度校验对齐质量
└─ export_charts.py              写出 ../../js/charts.builtin.js
```

## 运行

```bash
cd tools/chartgen
python align_chroma.py     # 仅换了音频/音源时需要重跑；结果人工填进 warp.json
python make_charts.py      # -> build/charts_raw.json
python finalize_charts.py  # -> build/charts_final.json（分窗偏移校正）
python refine_snap.py      # 原地吸附到 onset
python fix_holds.py        # 原地修长键与同轨间隔
python verify_charts.py    # 打印对齐质量（偏移中位数应接近 0）
python export_charts.py    # -> ../../js/charts.builtin.js
```

`align_chroma.py` 只打印候选参数（例如 `chroma 0.713 scale 0.625 off 0.09`），
选相关系数最高的那组写进 `warp.json` 的 `gscale` / `goff`，再跑后面的步骤。

## 换一首曲子

1. 把 `*.mid` 放进 `midi/`，mp3 放进 `../../assets/audio/`。
2. 改 `paths.py` 里的 `SONGS`（id / midi 文件名 / mp3 文件名）。
3. 跑 `align_chroma.py` 得到 scale/offset 填 `warp.json`，再按上面顺序执行。
4. 在 `export_charts.py` 的 `META` 里补上曲名、封面、BPM。

### MIDI 和录音对不上的情况

有些歌配的 MIDI 是另一个改编版本：`align_chroma.py` 的相关系数会停在噪声水平
（内置两首是 0.71 / 0.46，对不上时只有 0.33 上下，且分窗搜偏移毫无规律）。
这时别硬套 MIDI，把 `warp.json` 里那首歌写成 `"source": "audio"`：

```json
"huangtangyao": { "duration": 251.053, "gscale": 1.0, "goff": 0.0,
                  "points": [], "source": "audio" }
```

`make_charts.py` 就会改用 `make_charts_audio.py` 直接从音频抓谱：起音来自谱通量、
低频/高频同时起振算双押（仅 hard）、其余按亮度分左右、长键取「同轨下一个音之前」
并量化到半拍。这类歌在 `finalize_charts.py` / `refine_snap.py` 里会跳过偏移校正
（已经没有可校正的东西，再吸附会把它拉到隔壁峰上）。

`source: audio` 的两首歌还能各带两个可选键：

- `sensitivity`：起音检测阈值，默认 `1.35`；调小 = 抓得更细、音符更多（128k/重压缩的
  录音用 `1.1` 上下比较合适），调大 = 只留最响的打击点。
- `goff`：整谱平移（秒，正数让音符变晚）。抓谱的时间戳通常比谱通量峰早 20–40ms，
  用 `verify_charts.py` 看到偏移中位数是负数就填一个负值把它校平（Bad Apple!! (Original) 用 `-0.032`）。

## 分轨规则（4K）

- 每个起音组（45ms 容差聚和弦）取一个主音（最响的那个音）定列；`hard` 档额外保留一个高音，
  形成双押，但双押之间至少隔 0.9s（音频谱 0.8s），免得整首都在砸双键。
- 单音按整首曲子的**音高排名**分四列：最低的四分之一 → 轨 0，最高的 → 轨 3。排名按出现顺序
  发放，所以同一个音高反复出现也会在四列之间走动，不会把某一列钉死。
- 双押走「外对 0+3 / 内对 1+2」轮换；两列表都忙时降级成单音。
- 同一轨不会连续出现 3 个音，且两音之间至少留 `lane_gap`；附近列都忙时直接丢掉这个音。
- 同一时刻最多两个音（四键位，三押打不出来），由 `fix_holds.py` 收尾。
- 长键由 MIDI 音长（乘以 warp 的 `gscale`）决定，尾巴必须比同轨下一个音早 0.12s 结束；
  双押音不做长键。`fix_holds.py` 会再兜底修剪一次。

## 谱面参数（make_charts.py 的 DIFF 表）

| 难度 | 全局最小间隔 | 同轨最小间隔 | 和弦上限 | 长按阈值 | 最长长按 | 长键占比 |
| --- | --- | --- | --- | --- | --- | --- |
| easy | 0.46s | 0.46s | 1 | 0.50s | 1.3s | 30% |
| normal | 0.24s | 0.26s | 1 | 0.38s | 1.55s | 26% |
| hard | 0.12s | 0.15s | 2 | 0.32s | 1.8s | 22% |

时间都以 mp3 的播放时间轴为准。改这几列就能整体调密度与长键比例；
若某档一个长键都没生成，`make_charts.py` 会自动下调阈值重试。
最后一列「长键占比」只对 `source: audio` 的歌生效：那类谱面的长键是在合格的候选里
按起音强度+随机权重挑出来的，不封顶就会变成一片长音。
