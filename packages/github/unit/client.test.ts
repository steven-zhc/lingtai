/**
 * What an issue carries off the wire.
 *
 * The HTTP is stubbed — the behaviour under test is the *mapping* from GitHub's
 * shape to `Issue.dependencies`: two counts read, a missing summary kept as
 * null rather than zeroes, a malformed one refused.
 *
 * **What this cannot catch is the key name itself.** The fixture is written by
 * the same hand as the mapper and spells `issue_dependencies_summary` the same
 * way, so a typo in both would pass here. What catches that is live, not here:
 * a wrong key reads every issue as unsummarised, and `runnableNow` then says
 * `GitHub reported no issue dependencies for this repository` on every pass, in
 * `lingtai status`, in the daemon's log and on the board's Queued column (#131)
 * — loud rather than silent, which is the property this seam is built to have.
 */
import { generateKeyPairSync } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  forgetGitHubAuthCache,
  BodyChanged,
  createGitHubClient,
  type AppAuth,
  type Installation,
} from '../src/index.ts'

// A real key, because the client signs a JWT before it asks for a token —
// nothing here is about the signing, but it has to succeed for the call to
// reach the stubbed endpoint at all.
const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
})
const auth: AppAuth = { appId: '123456', privateKey }
const installation: Installation = {
  id: 1,
  permissions: {},
  account: 'steven-zhc',
  repositorySelection: 'selected',
  htmlUrl: null,
  appSlug: null,
}

/** A raw issue as the REST list endpoint sends one, minus what nothing reads. */
function raw(over: Record<string, unknown>): Record<string, unknown> {
  return {
    number: 1,
    title: 'a ticket',
    body: '',
    labels: [{ name: 'bug', color: 'd73a4a' }],
    state: 'open',
    html_url: 'https://example.invalid/1',
    issue_dependencies_summary: { blocked_by: 0, total_blocked_by: 0, blocking: 0, total_blocking: 0 },
    ...over,
  }
}

/** The token endpoint, then one page of issues. */
function stub(issues: Record<string, unknown>[]) {
  vi.stubGlobal('fetch', async (url: string) => {
    if (String(url).includes('/access_tokens')) {
      return new Response(
        JSON.stringify({ token: 'ghs_x', expires_at: new Date(Date.now() + 3_600_000).toISOString() }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      )
    }
    return new Response(JSON.stringify(issues), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  })
}

describe('listOpenIssues', () => {
  beforeEach(() => forgetGitHubAuthCache())
  afterEach(() => vi.unstubAllGlobals())

  async function client() {
    return createGitHubClient({ auth, owner: 'steven-zhc', repo: 'lingtai', installation })
  }

  /**
   * Both counts, because they answer different questions. A chain that has not
   * started and a chain whose groundwork has landed are the same single number
   * if you only carry one of them.
   */
  it('reads how many open issues block one, and how many ever did', async () => {
    stub([
      raw({
        number: 123,
        issue_dependencies_summary: {
          blocked_by: 2,
          total_blocked_by: 3,
          blocking: 0,
          total_blocking: 0,
        },
      }),
    ])

    const [issue] = await (await client()).listOpenIssues()

    expect(issue!.dependencies).toEqual({ blockedBy: 2, totalBlockedBy: 3 })
  })

  /**
   * Null rather than two zeroes. A GitHub that says nothing about dependencies
   * — a plan that does not expose them — must not read as *nothing blocks it*,
   * or every ticket in such a repository would be silently treated as clear.
   */
  it('is null when GitHub sends no summary at all', async () => {
    stub([raw({ number: 124, issue_dependencies_summary: null }), raw({ number: 125 })])

    const issues = await (await client()).listOpenIssues()

    expect(issues[0]!.dependencies).toBeNull()
    // The second still answers, so one issue's silence is not read as the
    // repository's: `runnableNow` names the issues it is true of.
    expect(issues[1]!.dependencies).toEqual({ blockedBy: 0, totalBlockedBy: 0 })
  })

  it('reads every page, past the eleventh, so a search over it is a search over every open issue (#1826)', async () => {
    const pr = (n: number) => raw({ number: n, pull_request: {} })
    const pages = (page: number): Record<string, unknown>[] =>
      page <= 11
        ? Array.from({ length: 100 }, (_, i) => (page === 11 && i === 0 ? raw({ number: 5000 }) : pr(page * 1000 + i)))
        : [raw({ number: 5001 })]
    vi.stubGlobal('fetch', async (url: string) => {
      if (String(url).includes('/access_tokens')) {
        return new Response(
          JSON.stringify({ token: 'ghs_x', expires_at: new Date(Date.now() + 3_600_000).toISOString() }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        )
      }
      const page = Number(new URL(String(url)).searchParams.get('page') ?? '1')
      return new Response(JSON.stringify(pages(page)), { status: 200, headers: { 'content-type': 'application/json' } })
    })
    const issues = await (await client()).listOpenIssues()
    expect(issues.map((i) => i.number)).toEqual([5000, 5001])
  })

  it('refuses a summary that is not two numbers rather than repairing it', async () => {
    stub([raw({ number: 126, issue_dependencies_summary: { blocking: 0, total_blocking: 0 } })])

    expect((await (await client()).listOpenIssues())[0]!.dependencies).toBeNull()
  })

  /** #957: the parent and the sub-issue counts arrive on the listing, and nothing is repaired. */
  it('reads the parent and the sub-issue summary off the listing', async () => {
    const api = 'https://api.github.com/repos'
    stub([
      raw({ number: 1, parent_issue_url: `${api}/o/r/issues/946`, sub_issues_summary: { total: 7, completed: 5 } }),
      raw({
        number: 2,
        parent_issue_url: `${api}/other/place/issues/3`,
        sub_issues_summary: { total: 7, completed: 7 },
      }),
      raw({ number: 3, sub_issues_summary: { total: 0, completed: 0 } }),
      raw({ number: 4, parent_issue_url: 'https://api.github.com/nonsense', sub_issues_summary: { total: 1 } }),
      raw({ number: 5, parent_issue_url: null, sub_issues_summary: null }),
    ])

    const [a, b, c, d, e] = await (await client()).listOpenIssues()

    expect(a!.parent).toEqual({ repository: 'o/r', number: 946 })
    expect(a!.subIssues).toEqual({ total: 7, completed: 5 })
    expect(b!.parent).toEqual({ repository: 'other/place', number: 3 })
    expect(b!.subIssues).toEqual({ total: 7, completed: 7 })
    expect(c!.parent).toBeNull()
    expect(c!.subIssues).toEqual({ total: 0, completed: 0 })
    expect(d!.parent).toBeNull()
    expect(d!.subIssues).toBeNull()
    expect(e!.parent).toBeNull()
    expect(e!.subIssues).toBeNull()
  })

  /**
   * Whose work a ticket is (#181), off the listing a pass already makes. One
   * request for the page and none per issue: a second request per candidate is
   * the cost `issue_dependencies_summary` was chosen to avoid.
   */
  it('reads the assignees off the listing, without a second request', async () => {
    stub([
      raw({ number: 181, assignees: [{ login: 'alice' }, { login: 'bob' }] }),
      raw({ number: 182, assignees: [] }),
      raw({ number: 183 }),
    ])
    const answered = globalThis.fetch
    const asked: string[] = []
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      asked.push(String(url))
      return answered(url, init)
    })

    const issues = await (await client()).listOpenIssues()

    expect(issues.map((i) => i.assignees)).toEqual([['alice', 'bob'], [], []])
    expect(asked.filter((url) => url.includes('/issues'))).toHaveLength(1)
  })

  it('reads the milestone as its number, and null when there is none (#1272)', async () => {
    stub([
      raw({ number: 1, milestone: { number: 3, title: '0.15.0' } }),
      raw({ number: 2 }),
      raw({ number: 3, milestone: null }),
    ])
    const issues = await (await client()).listOpenIssues()
    expect(issues.map((i) => i.milestone)).toEqual([3, null, null])
  })
})

describe('createIssue', () => {
  beforeEach(() => forgetGitHubAuthCache())
  afterEach(() => vi.unstubAllGlobals())

  async function created(input: { milestone?: number; assignees?: readonly string[] }) {
    let sent: Record<string, unknown> | undefined
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const json = { status: 200, headers: { 'content-type': 'application/json' } }
      if (String(url).includes('/access_tokens'))
        return new Response(
          JSON.stringify({ token: 'ghs_x', expires_at: new Date(Date.now() + 3_600_000).toISOString() }),
          { ...json, status: 201 },
        )
      sent = JSON.parse(String(init?.body)) as Record<string, unknown>
      return new Response(JSON.stringify(raw({ number: 9 })), { ...json, status: 201 })
    })
    const gh = await createGitHubClient({ auth, owner: 'steven-zhc', repo: 'lingtai', installation })
    await gh.createIssue({ title: 't', body: 'b', labels: ['bug'], ...input })
    return sent!
  }

  it('sends the milestone and assignees when given', async () => {
    const body = await created({ milestone: 3, assignees: ['a', 'b'] })
    expect(body).toMatchObject({ milestone: 3, assignees: ['a', 'b'], labels: ['bug'] })
  })

  it('leaves both keys out when they are not given, or no one is assigned', async () => {
    for (const input of [{}, { assignees: [] }]) {
      const body = await created(input)
      expect('milestone' in body).toBe(false)
      expect('assignees' in body).toBe(false)
    }
  })
})

/**
 * **What a sweep is answered with, and what it sends** (`#240`).
 *
 * `refs:` at `end` deletes a landed ticket's `agent/<n>-attempt-<k>` refs, and
 * two facts about this endpoint are the ones the deleting side is written
 * around. They are asserted here, at the seam, because each is a property of
 * GitHub's API rather than of the caller:
 *
 * - **A name comes back as `refs/heads/…` and goes out as `heads/…`.** A
 *   wrapper that answered the first and took the second would make every delete
 *   a 404 on `refs/refs/heads/…`, which is the kind of failure that shows up
 *   only against the live API.
 * - **No match is a 200 and an empty array**, which is the whole point of
 *   `matching-refs` over the single-reference endpoint beside it. So this
 *   wrapper has no status that means absence, and a 404 is **not** swallowed:
 *   a 404 from here is the repository — an App uninstalled between the merge
 *   and the end point, or one that has lost `contents` — and reading it as
 *   `[]` would hand the sweep an empty list, delete nothing, and record a
 *   *success* saying there was nothing to delete while every arm stayed on
 *   `origin`. That failure is silent and permanent, where a throw is one
 *   `IssueUpdateFailed` the next reconcile picks up.
 */
describe('the refs a landed ticket leaves', () => {
  beforeEach(() => forgetGitHubAuthCache())
  afterEach(() => vi.unstubAllGlobals())

  /** The token endpoint, then whatever this test wants of the git-refs ones. */
  function stubRefs(answer: (url: string, init?: RequestInit) => Response) {
    const sent: { method: string; url: string }[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (String(url).includes('/access_tokens')) {
        return new Response(
          JSON.stringify({ token: 'ghs_x', expires_at: new Date(Date.now() + 3_600_000).toISOString() }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        )
      }
      sent.push({ method: init?.method ?? 'GET', url: String(url) })
      return answer(String(url), init)
    })
    return sent
  }

  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

  async function client() {
    return createGitHubClient({ auth, owner: 'steven-zhc', repo: 'lingtai', installation })
  }

  it('answers ref names without the `refs/`, and deletes them under it', async () => {
    const sent = stubRefs((url, init) =>
      (init?.method ?? 'GET') === 'DELETE'
        ? new Response(null, { status: 204 })
        : json([{ ref: 'refs/heads/agent/240' }, { ref: 'refs/heads/agent/240-attempt-1' }]),
    )
    const gh = await client()

    expect(await gh.matchingRefs('heads/agent/240')).toEqual(['heads/agent/240', 'heads/agent/240-attempt-1'])

    await gh.deleteRef('heads/agent/240-attempt-1')
    expect(sent.at(-1)).toEqual({
      method: 'DELETE',
      url: 'https://api.github.com/repos/steven-zhc/lingtai/git/refs/heads/agent/240-attempt-1',
    })
  })

  it('reads nothing matching as the empty array the endpoint answers', async () => {
    stubRefs(() => json([]))

    await expect((await client()).matchingRefs('heads/agent/999')).resolves.toEqual([])
  })

  /**
   * **The case the swallow used to hide.** A 404 here is a repository this
   * installation cannot read, and answering `[]` for it would tell a sweep
   * there were no arms to delete — a *success* row, a green `doctor`, and
   * every ref still on `origin`.
   */
  it('lets a 404 through, because absence is the empty array and not a status', async () => {
    stubRefs(
      () =>
        new Response(JSON.stringify({ message: 'Not Found' }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        }),
    )

    await expect((await client()).matchingRefs('heads/agent/240')).rejects.toThrow(/404|Not Found/)
  })
})

/**
 * `updateBody`'s `ifUnchanged`: a read, a compare, then the write (`#446`).
 * Stubbed, not live — the one behaviour this buys over a bare PATCH is
 * exactly the thing a stub can pin: that the compare runs *before* the write,
 * and that a mismatch throws instead of reaching it.
 */
describe('updateBody with ifUnchanged', () => {
  beforeEach(() => forgetGitHubAuthCache())
  afterEach(() => vi.unstubAllGlobals())

  function stubIssue(currentBody: string) {
    const sent: { method: string; url: string }[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (String(url).includes('/access_tokens')) {
        return new Response(
          JSON.stringify({ token: 'ghs_x', expires_at: new Date(Date.now() + 3_600_000).toISOString() }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        )
      }
      const method = init?.method ?? 'GET'
      sent.push({ method, url: String(url) })
      if (method === 'GET')
        return new Response(JSON.stringify(raw({ body: currentBody })), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      return new Response(null, { status: 204 })
    })
    return sent
  }

  async function client() {
    return createGitHubClient({ auth, owner: 'steven-zhc', repo: 'lingtai', installation })
  }

  it('refuses with BodyChanged and sends no PATCH when the read-back body differs from ifUnchanged', async () => {
    const sent = stubIssue('changed on GitHub since this caller read it')
    const gh = await client()

    await expect(gh.updateBody(1, 'new body', { ifUnchanged: 'what this caller read' })).rejects.toThrow(BodyChanged)

    expect(sent.some((s) => s.method === 'PATCH')).toBe(false)
  })

  it('sends the PATCH when the read-back body matches ifUnchanged', async () => {
    const sent = stubIssue('what this caller read')
    const gh = await client()

    await gh.updateBody(1, 'new body', { ifUnchanged: 'what this caller read' })

    expect(sent.at(-1)).toMatchObject({ method: 'PATCH' })
  })
})

describe('createGitHubClient under gh', () => {
  beforeEach(() => forgetGitHubAuthCache())
  afterEach(() => vi.unstubAllGlobals())

  it('makes no installation call and authorises with the port’s token, asked afresh', async () => {
    const urls: string[] = []
    const auths: string[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      urls.push(String(url))
      auths.push(String((init.headers as Record<string, string>).authorization))
      return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } })
    })
    let asked = 0
    const gh = async () => ({ code: 0, stdout: `gho_t${++asked}\n`, stderr: '' })
    const client = await createGitHubClient({ auth: { kind: 'gh' }, owner: 'o', repo: 'r', gh })
    expect(client.installation).toBeNull()
    await client.listOpenIssues()
    expect(urls.some((u) => u.includes('/installation') || u.includes('/access_tokens'))).toBe(false)
    expect(auths[0]).toBe('Bearer gho_t1')
    expect(await client.token()).toBe('gho_t2')
  })
})
