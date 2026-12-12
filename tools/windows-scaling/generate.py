"""Build a local benchmark from a KuKu working copy and its unmodified Git revision."""
import pathlib
import subprocess
import sys

repo = pathlib.Path(sys.argv[1]).resolve()
rev = sys.argv[2] if len(sys.argv) > 2 else '9cabd7eddfcab4b1016a274dffadfd16fc374078'
host = 'src-tauri/src/desktop_host_windows.rs'
def section(s, first, last):
    i = s.index(first)
    return s[i:s.index(last, i)]

def extract(s, name, scaler):
    return ('mod ' + name + ' { mod kuku_remote { pub mod h264_vt {\n' +
        scaler[:scaler.index('#[inline(always)]\nfn convert_rgba_row_pair_to_nv12_scalar_tail(')] +
        '} }\n' +
        section(s,'static WIN_RGBA_POOL:', 'static WIN_FRAME_NOTIFY:') +
        section(s,'const WIN_RGBA_POOL_CAP:', '#[inline]') +
        section(s,'fn take_pooled_rgba_vec(', 'fn is_indirect_or_virtual_adapter_name(')
         .replace('unsafe fn read_d3d11_mapped_to_rgba(', 'pub unsafe fn read_d3d11_mapped_to_rgba(')
         .replace('fn return_pooled_rgba_vec(', 'pub fn return_pooled_rgba_vec(') +
        '}\n')

before = subprocess.check_output(['git', 'show', rev+':'+host],cwd=repo).decode()
after = (repo/host).read_text(encoding='utf8')
shared = (repo/'src-tauri/src/desktop_host.rs').read_text(encoding='utf8')
scaler = (repo/'crate/src/h264_vt.rs').read_text(encoding='utf8')
baseline = subprocess.check_output(['git', 'show', rev+':crate/src/h264_vt.rs'],cwd=repo).decode()
code = ('#![allow(dead_code)]\n' + section(shared,'pub fn bgra_to_rgba_u32(', '/// Fast 2x2') +
        extract(before, 'old', baseline) + extract(after, 'new', scaler) +
        'include!("../driver.rs");\n')
src = pathlib.Path(__file__).with_name('src')
src.mkdir(exist_ok=True)
(src / 'main.rs').write_text(code, encoding='utf8')
