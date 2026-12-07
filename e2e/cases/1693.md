# 1693: the site sends anonymous PostHog events through its own `/ingest`, and nothing without a key

Every use case runs against a build of `apps/site` made with `LINGTAI_SITE_POSTHOG_KEY` set to a project token, served from its own origin, with the browser's network requests and cookie and storage listing readable. UC7 and UC10 to UC13 are the exceptions: they need a build, a unit test run and the deploy files. No use case needs a seed, because the site reads no board history.

## UC1: opening the home page sends a pageview to the site's own origin and stores nothing
- do: clear every cookie, `localStorage` and `sessionStorage` entry for the site's origin, then set `localStorage` key `lingtai.lang` to `en`
- do: open /
- check: the number of requests whose host contains "posthog.com" count = 0
- check: the number of requests to the site's own origin whose path starts with "/ingest/" is more than zero = "yes"
- check: the status of the answer to the first request under "/ingest/" that carries the pageview is below 400 = "yes"
- check: the number of cookies held for the site's origin count = 0
- check: the keys in `localStorage` = "lingtai.lang"
- check: the number of keys in `sessionStorage` count = 0
- look: the page looks exactly as it did before analytics, with no banner, notice or consent prompt anywhere on it

## UC2: the Chinese home page is measured the same way
- do: clear every cookie, `localStorage` and `sessionStorage` entry for the site's origin
- do: open /zh/
- check: the number of requests whose host contains "posthog.com" count = 0
- check: the number of requests to the site's own origin whose path starts with "/ingest/" is more than zero = "yes"
- check: the number of cookies held for the site's origin count = 0
- check: the number of keys in `sessionStorage` count = 0
- check: the `lang` property on the pageview request's event = "zh"

## UC3: copying the install command is counted once and the button still says copied
- do: open /
- do: click the *copy* button beside the install line
- check: the label on the button = "copied"
- check: the number of events named "install_command_copied" sent since the click count = 1
- check: the `lang` property on that event = "en"
- do: open /zh/
- do: click the *copy* button beside the install line
- check: the number of events named "install_command_copied" sent since the click count = 1
- check: the `lang` property on that event = "zh"
- look: the button's *copied* state looks as it did before this change

## UC4: switching language is counted and the twin page opens
- do: open /
- do: click the language switch in the header
- check: the number of events named "language_switched" sent since the click count = 1
- check: the `from` property on that event = "en"
- check: the `to` property on that event = "zh"
- check: the address of the page now open matches /zh/
- do: click the language switch in the header
- check: the `from` property on the new "language_switched" event = "zh"
- check: the `to` property on that event = "en"
- check: the address of the page now open matches ^[^/]*//[^/]+/$
- do: open /docs/concepts
- do: click the language switch in the header
- check: the number of events named "language_switched" sent since the click count = 1
- check: the address of the page now open matches /zh/docs/concepts

## UC5: reading a chapter to its end is counted once per page load
- do: open /docs/concepts
- check: the number of events named "doc_read_to_end" sent so far count = 0
- do: scroll until the chapter's last paragraph is on screen
- check: the number of events named "doc_read_to_end" sent since the page opened count = 1
- check: the `slug` property on that event = "concepts"
- check: the `lang` property on that event = "en"
- do: scroll back to the top of the chapter, then down to its end again
- check: the number of events named "doc_read_to_end" sent since the page opened count = 1
- do: open /zh/docs/concepts
- do: scroll until the chapter's last paragraph is on screen
- check: the number of events named "doc_read_to_end" sent since the page opened count = 1
- check: the `slug` property on that event = "concepts"
- check: the `lang` property on that event = "zh"

## UC6: the GitHub link in the header and the footer is counted and still opens GitHub
- do: open /
- do: click the GitHub link in the header
- check: the number of events named "github_clicked" sent since the click count = 1
- check: the `page` property on that event = "/"
- check: the address the link opens matches ^https://github\.com/
- do: open /docs/concepts
- do: click the GitHub link in the footer
- check: the number of events named "github_clicked" sent since the click count = 1
- check: the `page` property on that event = "/docs/concepts"
- check: the address the link opens matches ^https://github\.com/
- do: open /
- do: click a link to a single issue in the page's body, not the repository link
- check: the number of events named "github_clicked" sent since the click count = 0

## UC7: a build without the key loads nothing and sends nothing
- do: build the site with `LINGTAI_SITE_POSTHOG_KEY` unset and serve the output
- do: open /
- check: the number of requests whose path starts with "/ingest" count = 0
- check: the number of requests whose host contains "posthog.com" count = 0
- check: the number of script files the page loaded whose text contains "posthog" count = 0
- do: click *copy* beside the install line, then click the language switch
- check: the number of requests whose path starts with "/ingest" count = 0
- check: the label on the copy button after the click = "copied"
- look: the home page renders as it does today, with nothing missing and nothing added

## UC8: a browser that asks not to be tracked sends nothing
- do: with the browser's Do Not Track setting on, clear storage and open /
- check: the number of requests whose path starts with "/ingest" count = 0
- check: the number of requests whose host contains "posthog.com" count = 0
- check: the number of cookies held for the site's origin count = 0
- look: the page renders as it does for any other visitor

## UC9: the proxy being down changes nothing the visitor sees
- do: make every request to "/ingest/…" on the site's origin fail or hang
- do: open /
- do: click *copy* beside the install line
- check: the label on the button = "copied"
- check: the number of uncaught errors in the browser console count = 0
- do: click the language switch in the header
- check: the address of the page now open matches /zh/
- look: nothing on either page waits, flickers, or shows an error because the events could not be sent

## UC10: the deploy files send the function out and pass the key
- do: read `.github/workflows/deploy-site.yml` and list the files under `apps/site/functions/ingest/`
- check: the names of the files under `apps/site/functions/ingest/` contains "[[path]].ts"
- check: the working directory wrangler runs in, in the workflow's deploy step = "apps/site"
- check: the directory the workflow's deploy step gives wrangler to upload = "out"
- check: the value the workflow's build step gives `LINGTAI_SITE_POSTHOG_KEY` contains "vars.LINGTAI_SITE_POSTHOG_KEY"
- check: the number of times that value contains "secrets." count = 0
- do: read `scripts/deploy-site.sh`
- check: the directory the script is in when it runs wrangler = "apps/site"
- check: the directory the script gives wrangler to upload = "out"
- do: run `scripts/deploy-site.sh` far enough to pass its checks, with `LINGTAI_SITE_POSTHOG_KEY` unset
- check: the output of the script contains "LINGTAI_SITE_POSTHOG_KEY"
- check: the number of lines in the script's output that contain "No environment is needed" count = 0

## UC11: the function forwards to PostHog's two hosts
- do: read `apps/site/functions/ingest/[[path]].ts`
- check: the host a request for "/ingest/static/array.js" is forwarded to = "us-assets.i.posthog.com"
- check: the host a request for "/ingest/e/" is forwarded to = "us.i.posthog.com"
- check: the path a request for "/ingest/static/array.js" is forwarded as = "/static/array.js"
- check: the path a request for "/ingest/e/" is forwarded as = "/e/"
- check: the method, the body and the query string of the forwarded request equal those of the incoming request = "yes"
- check: the `Host` header on the forwarded request = the host it was forwarded to

## UC12: the unit test holds the four events and the no-key rule, and the suite is green
- do: run `pnpm test`
- check: the exit code = 0
- check: the number of unit tests that set no key and assert nothing was loaded and no capture was called count = 1
- check: the capture names asserted by the unit tests contains "install_command_copied"
- check: the capture names asserted by the unit tests contains "language_switched"
- check: the capture names asserted by the unit tests contains "doc_read_to_end"
- check: the capture names asserted by the unit tests contains "github_clicked"
- check: the number of lines changed in `apps/site/unit/home-render.snap.html` since the base commit count = 0
- do: run `pnpm typecheck`
- check: the exit code = 0

## UC13: the pull request says what the operator does
- do: read the body of the pull request that lands this change
- check: the body contains "PostHog project"
- check: the body contains "US"
- check: the body contains "cookieless server hash mode"
- check: the body contains "LINGTAI_SITE_POSTHOG_KEY"
