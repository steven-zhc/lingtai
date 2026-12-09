> **History.** Board addresses in this note (`/task/<id>`, `/pr/…`, `/recipe/…`, `?project=`) are the ones that existed when it was written; they no longer resolve. The current forms are in [1502.md](../1502/design.md).

No design is needed for #982: the ticket's shape is complete and matches the worktree, so build it as written.

- **Link:** the only row link to remove is `apps/board/src/app/projects.tsx:88-90`. The other non-test use of `?edit=1` is `apps/board/src/app/setup/repository/added/added-card.tsx:110`, which stays, and `apps/board/src/app/recipe/[project]/page.tsx:29` only mentions it in a comment.
- **Test:** `apps/board/unit/projects.test.tsx:86` is the only test that measures against the removed link. `out.lastIndexOf('/recipe/')` is a real measure there, because the renders in that test always have at least one row, and the `where` values (`/setup/repository`, `/setup/github-app`) do not contain `/recipe/`.
- **Edges:** the ticket decides all of them, so there is no question to ask.
