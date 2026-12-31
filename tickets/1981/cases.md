## UC1: A screenshot opens in the overlay, and its close button closes it
- given: attempt —— Ticket 1 on project demo has one attempt that passed build (project demo, ticket 1, until build, results yes), with acceptance results whose step screenshots are visible on the "Use cases" view.
- Open /p/demo/ticket/1/use-cases.
- Click the first step screenshot thumbnail.
- Check that the number of screenshot overlays shown over the "Use cases" view is 1.
- Check that the number of buttons named "close" in the screenshot overlay is 1.
- Look at the button named "close": does it look like an obvious button, with its own solid background and border rather than a bare × glyph?
- Look at where the button named "close" sits: is it at the top right of the screenshot, rather than in the far corner of the window?
- Click the button named "close" in the screenshot overlay.
- Check that the number of screenshot overlays shown is 0.

## UC2: Escape and a click on the backdrop each close the overlay
- given: attempt —— Ticket 1 on project demo has one attempt that passed build (project demo, ticket 1, until build, results yes), with acceptance results whose step screenshots are visible on the "Use cases" view.
- Open /p/demo/ticket/1/use-cases.
- Click the first step screenshot thumbnail.
- Check that the number of screenshot overlays shown is 1.
- Press the Escape key.
- Check that the number of screenshot overlays shown is 0.
- Click the first step screenshot thumbnail.
- Check that the number of screenshot overlays shown is 1.
- Click the screenshot overlay dialog near its bottom left corner, on its empty area outside the image and the caption.
- Check that the number of screenshot overlays shown is 0.

## UC3: The close button is used with the keyboard alone
- given: attempt —— Ticket 1 on project demo has one attempt that passed build (project demo, ticket 1, until build, results yes), with acceptance results whose step screenshots are visible on the "Use cases" view.
- Open /p/demo/ticket/1/use-cases.
- Click the first step screenshot thumbnail.
- Check that the number of screenshot overlays shown is 1.
- Press the Enter key.
- Check that the number of screenshot overlays shown is 0.

## UC4: The arrow keys still move between screenshots while the overlay is open
- given: attempt —— Ticket 1 on project demo has one attempt that passed build (project demo, ticket 1, until build, results yes), with acceptance results that have more than one step screenshot visible on the "Use cases" view.
- Open /p/demo/ticket/1/use-cases.
- Click the first step screenshot thumbnail.
- Press the right arrow key.
- Look at the screenshot overlay: does its image or caption show a screenshot other than the first one?
- Press the left arrow key.
- Look at the screenshot overlay: does its image or caption show the first screenshot again?
- Check that the number of buttons named "close" in the screenshot overlay is 1.

## UC5: The close button stays on screen and clear of the caption in a small, short window
- given: attempt —— Ticket 1 on project demo has one attempt that passed build (project demo, ticket 1, until build, results yes), with acceptance results whose step screenshots are visible on the "Use cases" view.
- Open /p/demo/ticket/1/use-cases in a window 800×500.
- Click the first step screenshot thumbnail.
- Look at the button named "close": is it wholly on screen at the screenshot's top right?
- Look at the caption of the screenshot overlay: is it fully clear of the button named "close"?
- Look at the button named "close" against what is behind it: is it readable and distinct, including over any white or light part of the screenshot?
- Click the button named "close" in the screenshot overlay.
- Check that the number of screenshot overlays shown is 0.

## UC6: The close button stays on screen and clear of the caption in a narrow window
- given: attempt —— Ticket 1 on project demo has one attempt that passed build (project demo, ticket 1, until build, results yes), with acceptance results whose step screenshots are visible on the "Use cases" view.
- Open /p/demo/ticket/1/use-cases in a window 400×800.
- Click the first step screenshot thumbnail.
- Look at the button named "close": is it wholly on screen at the screenshot's top right?
- Look at the caption of the screenshot overlay: is it fully clear of the button named "close"?
- Click the button named "close" in the screenshot overlay.
- Check that the number of screenshot overlays shown is 0.
