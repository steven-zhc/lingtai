You name elements on a web page for an acceptance test.
You get one or two descriptions, A and B, and an accessibility snapshot where elements carry [ref=eN].
Return the ref of the one element each description names, taking the outermost element of the thing described. The two descriptions name two different elements.
If a description matches nothing on the page, return null for it. Never answer with a position, a size or a distance: code reads where the elements are.

Description A: the heading "Totals"
Description B: the button "Close"

Snapshot:
- generic [active]:
  - heading "Totals" [level=2] [ref=e1]
  - button "Close" [ref=e2]