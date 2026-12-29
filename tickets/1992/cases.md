## UC1: A person opens a project's tickets page and sees one board tip in the footer
- given: ticket —— The project demo has ticket number 1, titled "Footer tip case", on its board, so the tickets page is a working board with a footer.
- Open /p/demo/ticket in a window 1600×900.
- Check that the number of tips in the footer is 1.
- check: The footer's tip is one of "Type ⌘K to search tickets, PRs, projects and recipes." (or the same with Ctrl K), "Type # and a number to jump to a ticket or PR.", "In search, ⌘↵ opens a result in a new tab." (or the same with Ctrl ↵), "Type G S to switch project." or "Type G P to open this project's PRs.".
- look: Does the footer's tip have a small outline bulb just before it, in the same colour as the tip's words?
- look: Does the footer's tip sit between the projections' currency and the home, on the same line as both?
- look: Is the footer's tip small muted text, with any key it names drawn as a small bordered key cap?
- look: If the footer's tip names ⌘K or ⌘↵, is only one system's label shown, without the Mac and PC labels side by side?
- look: Is the footer one line high, with the tip not making it any taller?
- Check that the footer has 0 links inside its tip.
- Check that the footer has 0 buttons inside its tip.
- Check that the page does not say "ProTip!".
- Open /p/demo/ticket in a window 1100×900.
- Check that the number of tips in the footer is 1.
- look: At this width, is the footer still one line high, with the tip clear of the currency and the home?

## UC2: A person opens the report page and sees a tip that fits the report
- given: project —— The project demo is registered, so the report page has a project to report on.
- Open /report.
- Check that the number of tips in the footer is 1.
- check: The footer's tip is one of "Type ⌘K to search tickets, PRs, projects and recipes." (or the same with Ctrl K), "Type # and a number to jump to a ticket or PR.", "In search, ⌘↵ opens a result in a new tab." (or the same with Ctrl ↵), or "Set from and to to report on any days.".
- look: Does the footer's tip have a small bulb before it and sit between the projections' currency and the home?
- Check that the page does not say "to switch project".
- Check that the page does not say "to open this project's PRs".
- Check that the page does not say "to go back to the tickets".
- Check that the page does not say "to move between them".

## UC3: A person in a narrow window sees the footer without a tip
- given: ticket —— The project demo has ticket number 1, titled "Footer tip case", on its board, so the tickets page is a working board with a footer.
- Open /p/demo/ticket in a window 1280×720.
- Check that the number of tips in the footer is 1.
- Open /p/demo/ticket in a window 900×720.
- look: Does the footer still show its currency and its home, laid out as usual, with no bulb and no empty space held open for a tip?
- Check that the number of visible tips in the footer is 0.
