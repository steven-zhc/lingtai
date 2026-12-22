## Where it goes

All of it is in `pythonDetector` (`packages/setup/src/detect-setup.ts:392-479`). No other module changes. `apply-setup`, `--defaults` and the trial build already accept whatever `install`/`build` a detector returns, so the ticket's `--defaults` checkbox follows from the detector's result. No ADR records #695's "only through uv or poetry" rule; it exists only as the note string at `:463` and the test at `packages/setup/unit/detect-setup.test.ts:264`. Changing it needs no superseding file.

## The two branches, and what stays as it is

- **Install** (`:434-438`): replace the note with `install = { run: 'python3 -m venv .venv && .venv/bin/pip install -r requirements.txt', because: 'requirements.txt is at the root with no uv.lock or poetry.lock' }`. Put the command in one named constant beside `PYTHON_LOCKFILES` (`:239`) so the test and the code share one string.
- **Leave the `unknownLockfiles.length > 0` branch (`:431-433`) as it is.** That branch handles requirements.txt present plus a `has` that rejected for `uv.lock`/`poetry.lock`. If you can't tell whether a lockfile exists, you can't tell whether one would win, and the ticket says a lockfile still wins. So the existing test at `detect-setup.test.ts:335-348` (`install` null, *could not tell whether uv.lock*) stays green unchanged. The branch order already does this. Just don't move the new install above it.
- **Build** (`:462-465`): the `chosen === undefined` early return now splits:
  - If `install` came from requirements.txt, check `manage.py` with `hasOrUnknown`:
    - `true`: build is `[{ name: 'test', run: '.venv/bin/python manage.py test', because: 'manage.py is at the root' }]`. Use `test` as the name, matching `PYTHON_TOOLS`' key at `:258` and Go's at `:542`.
    - `'unknown'`: note `could not tell whether manage.py is at the root` and no build.
    - `false`: no build.
  - Otherwise (pyproject-only, or the unknown-lockfile branch), the early return is unchanged.
  - Reword the note `build commands are suggested only through uv or poetry…`. It's false once requirements.txt can produce a build. Keep a note only where no build was produced, for example *"other build commands are suggested only through uv or poetry"*.
- **Do not run `PYTHON_TOOLS` (ruff/mypy/pytest) through `.venv/bin/`** on the requirements path, even when `pyproject.toml` configures them. The ticket puts pytest detection out of scope, and those tools may not be in requirements.txt at all. So the requirements-only branch builds nothing except `manage.py test`.

## Tests

In `packages/setup/unit/detect-setup.test.ts`:

- **Rewrite the case at `:264`.** It asserts the old behaviour: `install` null, and notes matching *create a virtual environment* and *only through uv or poetry*. Its fixture also carries `[tool.pytest.ini_options]`. Keep that fixture: it now proves the install is suggested and `build` is still `[]` (pytest is not picked up).
- **Add the three cases the ticket lists:**
  - requirements + `manage.py`: the exact install and build strings.
  - requirements + `uv.lock`: `uv sync --frozen`, and no `.venv` anywhere in `install` or `build`.
  - `manage.py` alone: presence `absent`. This already holds through `:420`, so it pins rather than changes anything.
- **One case for `manage.py`'s `has` rejecting:** no build, plus the note.

All of this is unit-level over the fake `reader`. The ticket's first `Done when` (`lingtai add --defaults` on a real repository) has no faster check than these detector cases plus the existing coverage of `--defaults` taking a detector's suggestion. Nothing integration-level is needed before the merge.

## Docs that state the old behaviour

`doc/recipe.md:161-162` and `doc/zh/recipe.md:134` both say a `requirements.txt`-only project "gets a note asking you to type the install command, not a suggestion". Update both in the same change to describe the venv install and the `manage.py test` build. `doc/milestone/0.17.0/acceptance-zh.md` is a record of what happened, so leave it alone.
