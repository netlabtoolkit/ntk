# Release checklist - 2026-12-05

For the release after 2026.18.0. Delete this file once the release is out.

## "Help for all widgets" link (commits cf39f3e, 2ce1fd4, 28aba05)

Not yet seen in the running app - only rendered with the compiled CSS.

- [ ] `npm run build`, restart NTK, open the **Add Widgets** panel.
- [ ] **Help for all widgets** sits just above the widget categories
      (under the WiFi info box), lined up with the category rows.
- [ ] Clicking it opens https://www.netlabtoolkit.org/documentation/widgets/
      in the browser, not inside NTK.
- [ ] Opening a category leaves the link above the list.
- [ ] Dark mode: the link is light blue and readable.
- [ ] Release notes, under **New**: "**Help for all widgets**: a link at
      the top of the Add Widgets panel to the help pages for every widget"
