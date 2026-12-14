# dmgbuild settings for NTK's disk image (see makeDmg in
# packageElectron.js, which passes -D app=... -D firmware=...).
# NTK.app on the left, Applications on the right, CircuitPython below;
# background.png's arrow is drawn to these positions.
# dmgbuild runs this file with exec(), so it has no __file__; the
# background's path comes in as a define from packageElectron.js.

import os

app = defines['app']
firmware = defines['firmware']

format = 'UDZO'
filesystem = 'HFS+'
files = [app, firmware]
symlinks = {'Applications': '/Applications'}
background = defines['background']
show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
# The background's height plus the title and status bars.
window_rect = ((200, 120), (640, 465))
default_view = 'icon-view'
show_icon_preview = False
icon_size = 96
text_size = 13
arrange_by = None
icon_locations = {
    os.path.basename(app): (160, 130),
    'Applications': (480, 130),
    os.path.basename(firmware): (320, 285),
}
