#!/usr/bin/env python3
"""웹용 Pretendard(아이폰·맥이 아닌 기기에서 쓴다)를 갤럭시 앱의 글꼴 파일에서 줄여 만든다.
자주 쓰는 글자(KS 완성형 2,350자 + 영문·기호)와 나머지 한글을 나눠서, 드문 글자는 화면에 나올 때만 받는다.
  python3 scripts/build-web-fonts.py   (fonttools, brotli 필요)"""
import subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / 'galaxy/assets/fonts', ROOT / 'web/public/fonts'
ks = {ord(bytes([a, b]).decode('euc-kr')) for a in range(0xB0, 0xC9) for b in range(0xA1, 0xFF)}
base = ks | set(range(0x20, 0x7F)) | set(range(0xA0, 0x180)) | set(range(0x2010, 0x2060)) | set(range(0x2190, 0x21FF)) | set(range(0x3130, 0x3190)) | {0x20A9, 0x20AC, 0x2122, 0x2212, 0x25B8, 0x00D7}
rest = set(range(0xAC00, 0xD7A4)) - ks
def ranges(s):
    out, s = [], sorted(s); a = p = s[0]
    for c in s[1:] + [None]:
        if c is not None and c == p + 1: p = c; continue
        out.append(f'U+{a:X}' if a == p else f'U+{a:X}-{p:X}'); a = p = c
    return ','.join(out)
def make(job):
    name, part, chars = job
    out = OUT / f'Pretendard-{name}-{part}.woff2'
    subprocess.run([sys.executable, '-m', 'fontTools.subset', str(SRC / f'Pretendard-{name}.otf'), f'--unicodes={ranges(chars)}',
                    '--flavor=woff2', '--layout-features=kern,liga,calt,tnum,ccmp', f'--output-file={out}'], check=True)
    return out.name, out.stat().st_size
W = {'Regular': 400, 'Medium': 500, 'SemiBold': 600, 'Bold': 700, 'ExtraBold': 800}
jobs = [(n, p, c) for n in W for p, c in (('ko', base), ('ext', rest))]
with ThreadPoolExecutor(3) as ex:
    for r in ex.map(make, jobs): print(*r)
css = ['/* 자동 생성: scripts/build-web-fonts.py. 여기서 고치지 말 것. (Pretendard, OFL 1.1) */']
for n, w in W.items():
    # 겹치는 글자는 나중에 적은 것(ko)을 쓴다. 그래서 ext는 한글 전체로 짧게 적는다
    for p, r in (('ext', 'U+AC00-D7A3'), ('ko', ranges(base))):
        css.append(f"@font-face {{ font-family: Pretendard; font-weight: {w}; font-display: swap; src: url(/fonts/Pretendard-{n}-{p}.woff2) format('woff2'); unicode-range: {r}; }}")
(ROOT / 'web/src/fonts.css').write_text('\n'.join(css) + '\n')
