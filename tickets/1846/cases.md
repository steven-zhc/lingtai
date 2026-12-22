# Cases for #1846

## UC1: Search results are read after they have loaded
- Open /.
- do: Press ControlOrMeta+K.
- do: Type "report" into the search field.
- Check that the search results contain "report".

## UC2: Moving to a tab the page opened
- Open /.
- do: Press ControlOrMeta+K.
- do: Type "report" into the search field.
- do: Press ControlOrMeta+Enter in the search field.
- do: Switch to the tab the page opened.
- Check that the address of this tab contains "/report".
