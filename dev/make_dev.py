"""Make the StoryStitcher Dev mode pages from the real ones, so Dev mode always runs the same code.

Run from the repo folder after changing index.html or village.html:   python3 dev/make_dev.py
It writes dev/index.html and dev/village.html: the same pages, with
  - <base href="../"> so every file is loaded from the main folder (one copy of the code),
  - dev/dev.js loaded straight after config.js (Dev mode, separate saving, its own Village),
  - a note to search engines not to list them.
With --flat DIR it writes copies for a Dev mode artifact instead (no <base>; the files sit beside the pages)."""
import re, sys, os

def devify(html, base):
    head = '<head>\n' + ('<base href="../">\n' if base else '') + '<meta name="robots" content="noindex">\n'
    assert html.count('<head>') == 1
    html = html.replace('<head>', head, 1)
    m = re.search(r'<script src="config\.js(\?v=[^"]*)?"></script>', html)
    assert m, "config.js script tag not found"
    v = m.group(1) or ''
    return html[:m.end()] + '\n<script src="dev/dev.js' + v + '"></script>' + html[m.end():]

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
flat = sys.argv[2] if len(sys.argv) > 2 and sys.argv[1] == '--flat' else None
for page in ('index.html', 'village.html'):
    src = open(os.path.join(root, page), encoding='utf-8').read()
    out = os.path.join(flat, page) if flat else os.path.join(root, 'dev', page)
    open(out, 'w', encoding='utf-8').write(devify(src, base=not flat))
    print('wrote', out)
