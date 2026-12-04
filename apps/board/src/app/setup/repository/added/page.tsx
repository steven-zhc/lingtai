/**
 * Step 3 of adding a repository (#972): what step 2 added. This reads and
 * `AddedCard` draws; every read is caught here so none can throw the page.
 */
import { join } from 'node:path'

import { currentRecipe } from '@lingtai/conductor/projects'
import { stateDir } from '@lingtai/env'
import { readProject, recipePath } from '@lingtai/project'
import { branchOf, modeOf, queueOf, ticketSourceOf } from '@lingtai/recipe/settings'
import { liveMachineText, needsClaudeToken } from '@lingtai/setup'

import { SetupBar } from '@/app/global-bars.tsx'
import { claudeTokenSetAt } from '@/app/setup/claude-token/save.ts'
import { TokenForm } from '@/app/setup/claude-token/token-form.tsx'

import { ObjectTitle } from '../../../object-title.tsx'
import { AddedCard, type Added } from './added-card.tsx'

export const dynamic = 'force-dynamic'

/**
 * What the added page says about the token (#1169): ask for it, say the file could not be read, or nothing.
 * An unreadable `config.yml` is said — never taken as *no setup needed* — but only for a project that would need a token.
 */
type TokenSay = { say: 'none' } | { say: 'ask' } | { say: 'unreadable'; why: string }

function tokenSay(recipe: Parameters<typeof needsClaudeToken>[0]): TokenSay {
  // Whether a token would matter at all, whatever the file holds: the same predicate over a state of nothing set.
  if (!needsClaudeToken(recipe, { environment: false, file: false, usable: false })) return { say: 'none' }
  try {
    const state = claudeTokenSetAt({ file: liveMachineText(), path: join(stateDir(), 'config.yml'), env: process.env })
    if ('unreadable' in state) return { say: 'unreadable', why: state.unreadable }
    return needsClaudeToken(recipe, state) ? { say: 'ask' } : { say: 'none' }
  } catch {
    return { say: 'unreadable', why: 'config.yml could not be read, so claude.oauth_token is unknown' }
  }
}

async function read(project: string | undefined): Promise<{ added: Added; token: TokenSay; triageOff: boolean }> {
  if (project === undefined || project === '') {
    return { added: { state: 'none' }, token: { say: 'none' }, triageOff: false }
  }
  const loaded = await readProject(project).then(
    (state) => ({ ok: true as const, state }),
    () => ({ ok: false as const }),
  )
  if (!loaded.ok) return { added: { state: 'unreadable', project }, token: { say: 'none' }, triageOff: false }
  const state = loaded.state
  if (state === null) return { added: { state: 'unregistered', project }, token: { say: 'none' }, triageOff: false }
  const name = state.project ?? project
  const recipe = recipePath(name)
  const resolved = await currentRecipe(state).then(
    (r) => r,
    (err: unknown) => (err instanceof Error ? err : new Error(String(err))),
  )
  if (resolved instanceof Error) {
    return {
      added: {
        state: 'registered',
        project: name,
        recipe,
        read: { ok: false, problem: resolved.message.replace(/\s*\n\s*/g, ' ').trim() },
      },
      token: { say: 'none' },
      triageOff: false,
    }
  }
  const queue = queueOf(resolved.recipe)
  return {
    added: {
      state: 'registered',
      project: name,
      recipe,
      read: {
        ok: true,
        kinds: [...queue.kinds],
        held: [...queue.exclude],
        owner: state.owner,
        github: ticketSourceOf(resolved.recipe) === 'github',
        mode: modeOf(resolved.recipe),
        personal: branchOf(resolved.recipe),
      },
    },
    token: tokenSay(resolved.recipe),
    // No `triage:` in the recipe: every hold waits for a person, and a project made without one is never told (#1684).
    triageOff: resolved.recipe.triage === undefined,
  }
}

export default async function AddedPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { project } = await searchParams
  const { added, token, triageOff } = await read(project)
  return (
    <main className="detail">
      <SetupBar step="Repository" />
      <div className="detail-body">
        <section>
          <ObjectTitle tag="setup" tone="muted" title="Repository" meta="added" />
          <AddedCard {...added} />
        </section>
        {triageOff ? (
          <section>
            <h2 className="sec-h">
              Triage <small>off</small>
            </h2>
            <p>
              This recipe declares no <code>triage:</code>, so a ticket that is too big, or any hold no rule answers,
              waits for you instead of being split. Setup writes it with the implement agent where that agent can
              triage, or where claude-code is signed in; add <code>triage:</code> to the recipe once one is.
            </p>
          </section>
        ) : null}
        {token.say === 'unreadable' ? (
          <section>
            <h2 className="sec-h">
              Claude Code token <small>unknown</small>
            </h2>
            <p>
              {token.why} — this project's sandboxed Claude Code runs may be refused for want of a token. Fix the file,
              then set it at /setup/claude-token.
            </p>
          </section>
        ) : null}
        {token.say === 'ask' ? (
          <section>
            <h2 className="sec-h">
              Claude Code token <small>needed</small>
            </h2>
            <p>
              This project's sandboxed Claude Code runs are refused until a token is set. Run{' '}
              <code>claude setup-token</code> in a terminal and paste what it prints — or skip, and set it later at
              /setup/claude-token.
            </p>
            <TokenForm isSet={false} />
          </section>
        ) : null}
      </div>
    </main>
  )
}
