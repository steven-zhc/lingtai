import { redoParagraph, withRedoParagraph } from '@lingtai/actions'
import type { ActionFinding } from '@lingtai/actions'
import { SEVERITIES, type PromptPart } from '@lingtai/domain'
import { aTriageStart, aTriaged, aWait, aWaitId } from '@lingtai/domain/test/events'
import { makeStream } from '@lingtai/domain/test/support'
/**
 * Whether a refused review buys an agent, what that agent is told, and what a
 * person is shown when two of them cannot agree.
 *
 * Here for the reason `repair.test.ts` is here: both files are about rules that
 * decide whether money is spent, and
 * [0038](../../../doc/decisions-archive/0038-a-finding-buys-an-agent-before-it-buys-your-attention.md)
 * §4 adds a *second* purse — so the property that matters most is the one a
 * single ceiling could not have: **spending one does not spend the other.**
 *
 * The prompt is tested as carefully as the decision, and that is not padding.
 * The acceptance contract of the whole loop is that the fixer is handed each
 * finding's `failureScenario` verbatim and nothing from the implementer; a brief
 * that summarised a scenario, or that quietly grew a "here is what the last
 * agent was thinking" section, would leave the loop shipped and the guard gone.
 *
 * Unit, under `--project unit`: nothing here reads a database.
 */
import { describe, expect, it } from 'vitest'

import {
  type FixStop,
  decideFix,
  declineWhy,
  diagnoseDisagreement,
  diagnoseUnfixed,
  disagreementQuestion,
  fixBrief,
  fixBriefParts,
  fixStopOf,
  mergeAnywayBecause,
  quoteFindings,
  stopAction,
  stopNeeds,
  unfixedQuestion,
  grantedAdviceOf,
} from '../src/fix.ts'

const SCENARIO =
  'call deliver() while the log file is unreadable; readFile throws, the catch\n' +
  'swallows it, and the delivery resolves as a success'

const finding = (over: Partial<ActionFinding> = {}): ActionFinding => ({
  file: 'packages/daemon/src/subscribers.ts',
  line: 71,
  claim: 'a failed log read is swallowed, so the delivery resolves as a success',
  failureScenario: SCENARIO,
  severity: 'blocker',
  ...over,
})

const refusal = (findings: ActionFinding[] = [finding()], evidence = '') => ({
  action: 'review',
  findings,
  evidence,
})

/** A command's refusal: no findings, and its output is the whole of what it has. */
const redBuild = (evidence = "src/a.ts(7,3): error TS2339: Property 'x' does not exist") => ({
  action: 'build',
  findings: [] as ActionFinding[],
  evidence,
})

describe('whether a refusal buys an agent', () => {
  it('buys one for a finding with a failure scenario', () => {
    const decision = decideFix({ refusal: refusal(), rounds: 1, roundsSpent: 0 })

    expect(decision).toEqual({ fix: true, round: 1, on: 'findings' })
  })

  /**
   * **The rule 0039 §2 rewrote, and the part of it that did not move.**
   *
   * 0038 §2 refused a red build outright: no `findings` field, no acceptance
   * criterion, no fixer. That mistook the field for the criterion. *Run it
   * again; green is green* is a criterion, and a harder one than a finding's —
   * machine-checked, and impossible for the code under test to author.
   */
  it('buys one for a command that refused with output, which is what a red build is', () => {
    const decision = decideFix({ refusal: redBuild(), rounds: 1, roundsSpent: 0 })

    expect(decision).toEqual({ fix: true, round: 1, on: 'output' })
  })

  it('buys nothing for a command that refused and printed nothing', () => {
    // The other shape of the same bar: a refusal that carries no criterion
    // cannot be handed to an agent, whether the missing thing is a scenario or
    // an output.
    const decision = decideFix({ refusal: redBuild('   '), rounds: 1, roundsSpent: 0 })

    expect(decision.fix).toBe(false)
    expect(decision.fix === false && decision.why).toMatch(/printed nothing/)
  })

  it("buys nothing for an 'observation' with an empty scenario", () => {
    // `parseFindings` drops these, and this is the second place the same rule is
    // enforced rather than assumed — a finding that reached here without one is
    // an opinion, and an agent sent to address an opinion rewrites whatever it
    // likes. **A gate that produced findings is held to them**, and cannot fall
    // through to the output branch because it also printed something.
    const decision = decideFix({
      refusal: refusal([finding({ failureScenario: '   ' })], 'the reviewer said a lot'),
      rounds: 1,
      roundsSpent: 0,
    })

    expect(decision.fix).toBe(false)
    expect(decision.fix === false && decision.why).toMatch(/no failure scenario/)
  })

  /**
   * What `repair.on: false` used to say, in the block where the other limits
   * are. A boolean beside a count whose zero already means the same thing is a
   * redundant pair (0039 §4).
   */
  it('buys nothing when the recipe asks for no rounds', () => {
    for (const r of [refusal(), redBuild()]) {
      const decision = decideFix({ refusal: r, rounds: 0, roundsSpent: 0 })

      expect(decision.fix).toBe(false)
      expect(decision.fix === false && decision.why).toMatch(/runtime\.limits\.attempt\.refusalFixes: 0/)
      // **And it says what it refuses, not where the refusal goes.** It used to
      // say "sends every refusal straight to a person", which was true while
      // this was the only ceiling and is false beside a non-zero `restarts`
      // (0040): a person is then the third destination, not the second.
      expect(decision.fix === false && decision.why).not.toMatch(/straight to a person/)
    }
  })

  /**
   * **The rule, as something other than prose** (0040 §Consequences).
   *
   * `decideRestart` asks one question of this decision — *was the ceiling what
   * stopped it* — and it has to be able to ask it without reading a sentence
   * written for a card. `no-criterion` is the one that must not read as a spent
   * budget: a gate that refused with nothing to hold a fixer to is answered no
   * better by a fresh pass than it was by a round.
   */
  it('names the rule that refused, so a caller can decide on it', () => {
    const rules = (decision: ReturnType<typeof decideFix>) => (decision.fix === false ? decision.rule : 'bought')

    expect(rules(decideFix({ refusal: refusal(), rounds: 0, roundsSpent: 0 }))).toBe('no-rounds')
    expect(rules(decideFix({ refusal: refusal(), rounds: 1, roundsSpent: 1 }))).toBe('spent')
    expect(
      rules(
        decideFix({
          refusal: refusal([finding({ failureScenario: '   ' })], 'said a lot'),
          rounds: 1,
          roundsSpent: 0,
        }),
      ),
    ).toBe('no-criterion')
    expect(rules(decideFix({ refusal: redBuild('   '), rounds: 1, roundsSpent: 0 }))).toBe('no-criterion')
  })

  it('stops at the ceiling, and says which ceiling', () => {
    expect(decideFix({ refusal: refusal(), rounds: 1, roundsSpent: 1 })).toEqual({
      fix: false,
      rule: 'spent',
      why: expect.stringContaining('ceiling of 1 round(s) for this attempt'),
    })
    // And a recipe that raised it gets the rounds it asked for.
    expect(decideFix({ refusal: refusal(), rounds: 2, roundsSpent: 1 })).toEqual({
      fix: true,
      round: 2,
      on: 'findings',
    })
  })

  /**
   * **The property two purses had, deliberately given up** (0039 §3).
   *
   * 0038 §4 split the ceiling because a shared one is a race: whichever failure
   * happens first decides whether the other gets an attempt at all. That was
   * true while the two failures went to different places. They go to the same
   * place now, so the race is gone and one number is honest — but the number has
   * to be big enough, which is why the schema's default is two and not one. A
   * pass that fixes a red build and then meets a finding needs both rounds.
   *
   * This is the test that would have failed silently under a default of one: it
   * pins that the second kind of failure still gets an attempt after the first
   * has spent a round.
   */
  it('lets a second kind of failure buy a round after the first spent one', () => {
    const after = decideFix({ refusal: refusal(), rounds: 2, roundsSpent: 1 })

    expect(after).toEqual({ fix: true, round: 2, on: 'findings' })
  })
})

const TICKET = { title: 'a title', body: 'Done when the stream says whether a writer is running.' }

describe('what the fixer is told', () => {
  const DIFF = 'diff --git a/packages/daemon/src/subscribers.ts b/x\n+  } catch {\n+    return ok;'
  const brief = fixBrief({
    refusal: { on: 'findings', findings: [finding()] },
    round: 1,
    of: 2,
    action: 'review',
    diff: DIFF,
    diffBytes: 400_000,
    checks: ['pnpm typecheck && pnpm test'],
    ticket: TICKET,
  })

  it('carries the failure scenario verbatim, line for line', () => {
    // Verbatim is the contract: the scenario was written before anybody knew
    // what the fix would be, which is what makes it a criterion the fixer cannot
    // author. A paraphrase is a looser criterion than the one it will be held to.
    for (const line of SCENARIO.split('\n')) expect(brief).toContain(line)
    expect(brief).toContain('packages/daemon/src/subscribers.ts:71')
    expect(brief).toContain('blocker')
  })

  it('says which round of how many, so the agent knows what is left', () => {
    expect(brief).toMatch(/fix round\s+1 of 2/)
  })

  /**
   * 0038 §3, asserted rather than intended. The guarantee is structural — the
   * signature takes the findings, the diff, a round, a count and a name, and
   * there is no parameter through which a plan or a transcript could arrive —
   * and this is the other half: the words that would mean somebody had added
   * one, and the ticket text that would mean it had been handed the job again
   * rather than these scenarios.
   */
  it('hands over no plan, transcript or session from the implementer', () => {
    expect(brief).toMatch(/not given that agent's reasoning\s+either/i)
    expect(brief).toMatch(/No plan, no transcript, no\s+session/i)
    // The ticket is context and the criterion is still the scenarios: this agent
    // is not being asked to do the work again, it is being asked to make these
    // sequences stop happening.
    expect(brief).toMatch(/Make each sequence stop producing its outcome/i)
  })

  it('bounds the change and refuses the silencing fix', () => {
    expect(brief).toMatch(/change nothing else/i)
    expect(brief).toMatch(/Deleting the line, renaming the symbol or suppressing the warning is not\s+a\s+fix/i)
    // And the ending 0025 made a rule: what a person approves is a diff. It
    // says *what you fix* now, because the unqualified "Commit." was read
    // against the decline below — see that test.
    expect(brief).toMatch(/\*\*Commit what you fix\.\*\*/)
    expect(brief).toMatch(/Never make\s+the code worse to make the refusal go away/i)
  })

  /**
   * `#319`. `#249` ran the integration suite as part of doing a ticket and was
   * killed with no commit; `#308` finished the work, verified the real gate was
   * green, started a suite the gate does not run, and was lost to the wait —
   * $13.17 and eight fixed findings gone with the worktree. A fixing round is
   * exactly as exposed to that as the implementer is, so it gets the same bar
   * and the same rule against waiting.
   *
   * **Conditional, and not a bare "commit first."** `fixBrief` also tells the
   * fixer it may decline by changing nothing and committing nothing (0039 §5),
   * and an unqualified "commit" would contradict that escape hatch. So this
   * pins the "once you have changed anything" qualifier on its own, separately
   * from the decline test below — a later edit that drops the qualifier to
   * shorten the sentence should fail here rather than quietly reopening the
   * contradiction.
   */
  it('names the same bar the implementer is held to, and tells the fixer not to wait on anything slower', () => {
    expect(brief).toContain('pnpm typecheck && pnpm test')
    expect(brief).toContain('the whole of what this attempt asks you to run')
    expect(brief).toContain('There is no later turn')
    expect(brief).toMatch(/once you have changed anything, commit it before you verify/i)
    expect(brief).toMatch(/commit each piece that works as you finish it/i)
  })

  /**
   * 0039 §5, and the reason it needed deciding at all.
   *
   * `conduct.ts`'s `if (!committed)` has always ended the loop and put the
   * findings in front of a person — 0038's Open §2 said a fixer had no move
   * except to change the code anyway, and that was wrong. What was missing was
   * telling the fixer, and what the prompt said instead pointed the other way:
   * *commit*, *an attempt that ends with advice produces nothing*, and *if a
   * finding is wrong say so in your final message* — a message nothing reads as
   * a verdict. The one branch that carries an objection into the log was the
   * branch the prompt discouraged.
   *
   * So this asserts the sentence, not the intention. An escape hatch nobody is
   * told about is not one, and a later edit that trims this paragraph for length
   * should fail here rather than quietly close the hatch again.
   */
  it('tells the fixer it may decline, and that declining is how a person hears it', () => {
    expect(brief).toMatch(/declare .?Disputed/i)
    // Not giving up, and not a wasted round: the prompt has to say what the
    // move *achieves*, or an agent under a "produce something" reading will
    // avoid it exactly when it is most needed.
    expect(brief).toMatch(/how your objection\s+reaches a person/i)
    // And when to use it, in the terms the fixer can actually check.
    expect(brief).toMatch(/the sequence a finding\s+describes cannot happen/i)
    expect(brief).toMatch(/the failure was not\s+caused by this diff/i)
  })

  it('carries the diff the reviewer was shown, under the same ceiling', () => {
    expect(brief).toContain(DIFF)

    // Clipped rather than unbounded, for 0029's reason: a megabyte handed to an
    // agent produces a worse answer, not a better one.
    const huge = fixBrief({
      refusal: { on: 'findings', findings: [finding()] },
      round: 1,
      of: 1,
      action: 'review',
      diff: 'x'.repeat(5_000),
      diffBytes: 1_000,
      checks: ['pnpm typecheck && pnpm test'],
      ticket: TICKET,
    })
    expect(huge).toContain('[diff truncated at 1000 bytes]')
  })

  it('names every finding it was given', () => {
    const two = fixBrief({
      refusal: {
        on: 'findings',
        findings: [finding(), finding({ file: 'apps/board/src/page.tsx', line: 676, severity: 'major' })],
      },
      round: 1,
      of: 1,
      action: 'review',
      diff: 'd',
      diffBytes: 400_000,
      checks: ['pnpm typecheck && pnpm test'],
      ticket: TICKET,
    })

    expect(two).toContain('### 1. blocker')
    expect(two).toContain('### 2. major · apps/board/src/page.tsx:676')
  })
})

describe('a finding that names its class', () => {
  const SENTENCE = 'This is a class of mistake: find and fix every instance of it in the diff'
  const briefFor = (findings: ActionFinding[]) =>
    fixBrief({
      refusal: { on: 'findings', findings },
      round: 1,
      of: 2,
      action: 'review',
      diff: 'diff --git a/x b/x',
      diffBytes: 100,
      checks: ['pnpm test'],
      ticket: TICKET,
    })
  const count = (s: string) => s.split(SENTENCE).length - 1

  it('says every-instance once per class, inside the diff only', () => {
    const same = briefFor([finding({ class: 'read as empty' }), finding({ line: 90, class: 'read as empty' })])
    expect(count(same)).toBe(1)
    expect(same).toContain('not elsewhere in the repository')
    expect(same.split('Class: read as empty').length - 1).toBe(2)
    expect(count(briefFor([finding({ class: 'a' }), finding({ class: 'b' })]))).toBe(2)
  })

  it('is untouched without a class', () => {
    const brief = briefFor([finding()])
    expect(brief).not.toContain('Class:')
    expect(count(brief)).toBe(0)
    expect(brief).toContain(
      ['### 1. blocker · packages/daemon/src/subscribers.ts:71', '', finding().claim, '', 'The failure scenario'].join(
        '\n',
      ),
    )
  })
})

describe('what a person is shown when the rounds are over', () => {
  const diagnosis = diagnoseDisagreement({
    action: 'review',
    branch: 'agent/123',
    base: 'main',
    headSha: 'c0ffee1234567890',
    findings: [finding()],
    rounds: 1,
    // **Two, and the sequence is why** (`#197`): `review` refuses A, round 1's
    // fixer commits B, `review` refuses B, and the ceiling of one is spent. A
    // ceiling reached with one refusal on this action is a ceiling another point
    // spent, which is the case below.
    refusals: 2,
    why: 'the ceiling of 1 fix round(s) for this item is spent, and the review still refuses',
    stop: { ended: 'spent' },
  })

  /**
   * The criterion in as many words: **two agents disagreed**, not *a gate
   * refused*. The second sentence describes the first half of something that has
   * since happened twice.
   */
  it('says two agents disagreed, and not that a step refused', () => {
    expect(diagnosis.what).toContain('Two agents disagreed')
    expect(diagnosis.what).not.toMatch(/gate refused/i)
    expect(diagnosis.what).toContain('agent/123')
    expect(diagnosis.what).toContain('c0ffee1')
    // The severity is on the sentence because it is what a person triages by.
    expect(diagnosis.what).toContain('blocker')
  })

  it('says what was already spent, and why nothing more was', () => {
    expect(diagnosis.done).toContain('1 round(s) of fix-and-re-review ran')
    expect(diagnosis.done).toContain('No further agent was bought')
    expect(diagnosis.done).toContain('ceiling of 1 fix round(s)')
  })

  it('keeps the findings verbatim under the sentence', () => {
    // A reading that hides the output it was made from is worse than the output
    // (#83). The failure scenario is the evidence here, so it is the thing that
    // must survive.
    expect(diagnosis.raw).toContain(SCENARIO.split('\n')[0]!)
    expect(quoteFindings([finding()])).toContain('[blocker]')
  })

  it("recommends nothing, because approving over a live finding is a person's call", () => {
    expect(diagnosis.recommendation).toBeNull()
  })

  it('says the fixer changed nothing when that is what happened', () => {
    const none = diagnoseDisagreement({
      action: 'review',
      branch: 'agent/123',
      base: 'main',
      headSha: 'c0ffee1234567890',
      findings: [finding()],
      rounds: 0,
      refusals: 1,
      why: "this project's recipe buys no rounds of fix-and-re-review (repair.fix: 0)",
      stop: { ended: 'no-rounds' },
    })

    expect(none.done).toContain('No fixing agent ran')
  })

  it("puts the count and the worst severity on the card's one line", () => {
    const question = disagreementQuestion({
      action: 'review',
      branch: 'agent/123',
      base: 'main',
      findings: [finding({ severity: 'major' }), finding()],
      rounds: 1,
      refusals: 2,
      stop: { ended: 'spent' },
    })

    expect(question).toContain('two agents disagreed about agent/123 into main')
    expect(question).toContain('2 findings')
    expect(question).toContain('worst: blocker')
    // And says nothing about restarts, because there have been none. A card on
    // a project that leaves `restarts` at zero reads exactly as it did.
    expect(question).not.toContain('restart')
  })

  /**
   * **`severest` walks `SEVERITIES`, and this is where a second copy of the
   * ladder goes red** (`#237`).
   *
   * It held its own `["blocker", "major", "minor"]`, linked to nothing, so a
   * severity added to the enum fell off the end of the loop and the card's one
   * line read `worst: none` beside a finding that exists — the person notified
   * told the disagreement is about nothing. Walking the array here rather than
   * naming three members is what turns a re-introduced copy into a failing
   * test instead of a comment claiming the ladder is central.
   */
  it('names the worst for every severity on the ladder, whatever the ladder is', () => {
    for (const severity of SEVERITIES) {
      const question = disagreementQuestion({
        action: 'review',
        branch: 'agent/123',
        base: 'main',
        findings: [finding({ severity })],
        rounds: 1,
        refusals: 2,
        stop: { ended: 'spent' },
      })

      expect(question, severity).toContain(`worst: ${severity}`)
    }
  })
})

/**
 * **The headline says what stopped the pass** (`#197`).
 *
 * Five endings reach these two functions and they ask a person for five
 * different things — adjudicate, send it again, narrow the ticket, read the
 * objection, look at the reviewer — and for a year all five opened with *This is
 * a judgement, not a broken build*. `#187` ended on a rate limit two minutes
 * before it reset: the fixer had made four edits and was writing tests when it
 * died, and the page opened by asking a person to adjudicate two findings whose
 * answer was half-written.
 *
 * So these assert the *claim* each headline makes and not that the strings
 * differ. Two are load-bearing. The crash must never say judgement, because a
 * person who reads that word acts on it — and **`out-of-turns` must never say
 * *send it again*, because a person who reads that acts on it too**, and this
 * repository has already decided what it costs: `RUN_OWNER` calls the turn
 * limit the repository's own failure and `conduct.ts` blocks a whole run on it
 * with *narrow or split the ticket first; requeued as written, it buys another
 * run to the same limit* (`#89`). The two remedies are opposites, so one
 * sentence for both is worse than no sentence.
 */
describe('the headline says what stopped the pass', () => {
  const card = (stop: FixStop) =>
    diagnoseDisagreement({
      action: 'review',
      branch: 'agent/187',
      base: 'main',
      headSha: 'a7663f9000000000',
      findings: [finding(), finding({ severity: 'major' })],
      rounds: 2,
      refusals: 2,
      why: 'the fixing agent did not finish (crash: it broke), so there is nothing new to read',
      stop,
    })

  /**
   * `#187` itself. The word is the whole of the defect: it is what a person
   * reads, and acting on it means adjudicating a disagreement that never
   * happened.
   */
  it('never calls a crash a judgement, and names what killed the agent', () => {
    const crashed = card({
      ended: 'crashed',
      failure: "crash: You've hit your session limit · resets 4:20am (America/Chicago)",
    })

    expect(crashed.what).not.toMatch(/judgement/i)
    expect(crashed.what).not.toMatch(/two agents disagreed/i)
    expect(crashed.what).toContain('did not finish')
    expect(crashed.what).toContain("crash: You've hit your session limit")
    // And says what to do, because there is exactly one thing and it is not a
    // decision: the round answering the findings never committed.
    expect(crashed.what).toMatch(/send it again/i)
    expect(crashed.what).toMatch(/infrastructure and not your call/i)
  })

  /**
   * **The kind is said once, by the only thing that knows it.** `timeout` and
   * `aborted` reach the same ending as `crash` because they imply the same
   * move, and the first draft of this spent that on a sentence reading
   * *crashed … — timeout: the 2h wall reached*, which contradicts itself
   * between one dash and the next. A reader deciding whether to look at the
   * machine or the clock is being told both.
   */
  it('does not call a timeout a crash, because the same ending carries three kinds', () => {
    const walled = card({ ended: 'crashed', failure: 'timeout: the 2h wall reached' })

    expect(walled.what).not.toMatch(/crash/i)
    expect(walled.what).toContain('timeout: the 2h wall reached')
    expect(walled.what).toMatch(/send it again/i)
  })

  /**
   * **The ending this round of `#197` exists for.** `out-of-turns` was landing
   * in the crash's arm, so the card opened by calling the agent crashed and
   * closed by telling a person to send it again. Both halves are refuted by
   * code that was already there: `attribution.ts`'s `RUN_OWNER` marks the turn
   * limit the *repository's* failure, and `conduct.ts` blocks a whole run that
   * ends this way with *narrow or split the ticket first; requeued as written,
   * it buys another run to the same limit*. A person who followed the headline
   * bought a second 300-turn budget that ended the same way.
   */
  it('never tells a person to re-send a ticket that spent the turn limit', () => {
    const overspent = card({
      ended: 'out-of-turns',
      failure: 'out-of-turns: 300 turns, and the recipe allows 300 · $4.10',
    })

    // The two sentences the crash's arm would have produced, and neither is true.
    expect(overspent.what).not.toMatch(/send it again/i)
    expect(overspent.what).not.toMatch(/crash/i)
    // Nor is the one the ceiling's arm would have produced.
    expect(overspent.what).not.toMatch(/judgement/i)
    expect(overspent.what).not.toMatch(/two agents disagreed/i)
    // What is true, in the words `conduct.ts` already blocks a run with.
    expect(overspent.what).toMatch(/ran out of turns/i)
    expect(overspent.what).toMatch(/scope alarm/i)
    expect(overspent.what).toMatch(/narrowing or splitting the ticket/i)
    expect(overspent.what).toContain('out-of-turns: 300 turns, and the recipe allows 300')
  })

  /**
   * The record that decides it, read row by row — because the defect above was
   * not a sentence, it was *everything that is not `never-started` is a crash*.
   * A seventh `RunFailureKind` fails to compile here rather than silently
   * inheriting the wrong remedy.
   */
  it('reads the ending off the failure kind, and the turn limit is its own', () => {
    expect(fixStopOf({ kind: 'out-of-turns', detail: '300 turns' })).toEqual({
      ended: 'out-of-turns',
      failure: 'out-of-turns: 300 turns',
    })
    for (const kind of ['crash', 'timeout', 'aborted', 'no-commits'] as const) {
      expect(fixStopOf({ kind, detail: 'why' }).ended).toBe('crashed')
    }
    // And the kind survives into the sentence rather than being replaced by it.
    expect(fixStopOf({ kind: 'timeout', detail: 'the 2h wall reached' }).ended).toBe('crashed')
    expect(card(fixStopOf({ kind: 'timeout', detail: 'the 2h wall reached' })).what).toContain(
      'timeout: the 2h wall reached',
    )
  })

  /** Clipped, because this one sits inside the first sentence a person reads. */
  it('clips a long failure rather than making the headline scroll', () => {
    const crashed = card({ ended: 'crashed', failure: `crash: ${'z'.repeat(5_000)}` })

    expect(crashed.what).toContain('…')
    expect(crashed.what.length).toBeLessThan(700)
  })

  /**
   * An argument, and the one ending where the findings are not what to read
   * first. 0039 §5's point, carried all the way to the headline.
   */
  it('opens a decline with the decline, and steps at the objection', () => {
    const declined = card({ ended: 'declined' })

    expect(declined.what).toMatch(/declined/i)
    expect(declined.what).toMatch(/objection is what to read first/i)
    expect(declined.what).not.toMatch(/two agents disagreed/i)
    expect(declined.what).not.toMatch(/broken build\.$/)
  })

  /** The reviewer is the subject. Describing the diff would point at the wrong thing. */
  it('says the reviewer produced nothing actionable, rather than describing the diff', () => {
    const opinion = card({ ended: 'no-criterion' })

    expect(opinion.what).toMatch(/no failure scenario|carries a failure scenario/i)
    expect(opinion.what).toMatch(/reviewer is what to look at here, not the diff/i)
    expect(opinion.what).not.toMatch(/judgement/i)
  })

  /**
   * **And it is not a first refusal's ending** (`#197`). `decideFix` checks the
   * criterion rule *before* either ceiling (`fix.ts`), so with a ceiling of 3:
   * `review` refuses A with scenarios, round 1's fixer commits B, and `review`
   * refuses B with none. `buyRound` declines at `rounds: 1`, so the card was
   * headlined *no agent was bought … nothing was changed in answer to it* while
   * its own `done`, two fields below, read *1 round(s) of fix-and-re-review ran*.
   * The diff on screen there is the fixer's output, and a person who follows
   * *the reviewer is what to look at here, not the diff* inspects a reviewer over
   * code that has already been rewritten once, told no money was spent when a
   * round was.
   */
  it('does not say no agent was bought where a round already ran', () => {
    const opinion = (rounds: number) =>
      diagnoseDisagreement({
        action: 'review',
        branch: 'agent/197',
        base: 'main',
        headSha: 'abc1234000000000',
        findings: [finding({ severity: 'major' }), finding()],
        rounds,
        refusals: rounds + 1,
        why: 'the review action refused with findings but no failure scenario, and an opinion is not something an agent can be asked to make stop happening',
        stop: { ended: 'no-criterion' },
      }).what

    const after = opinion(1)

    expect(after).not.toContain('no agent was bought')
    expect(after).not.toContain('nothing was changed in answer to it')
    expect(after).toContain('no further agent was bought after 1 fix round(s)')
    // What is on the branch, said rather than left to be assumed: it answers the
    // refusals this one came after, and not this one.
    expect(after).toMatch(/answers the earlier refusals rather than this one/i)
    // And the first refusal — no round, nothing changed — reads as it did.
    expect(opinion(0)).toContain('no agent was bought to answer them')
    expect(opinion(0)).toContain('nothing was changed in answer to it')
  })

  /**
   * **And how much was decided is read off what this reviewer refused — never
   * off `rounds`.**
   *
   * `runtime.limits.rounds` is 2 by default (`recipe.ts`), so *`review` refuses
   * A; round 1 commits B; `review` refuses B; round 2's fixer is killed* is the
   * ordinary shape — and `#187`'s own, which ended on a rate limit in a second
   * round. Over it *nothing here was decided* is false twice: the reviewer read
   * two diffs and refused both, which is what `done` in the same card says
   * outright. A reader who believes the headline treats a refusal two agents
   * have been round twice as one nothing has argued with.
   *
   * **And the counter that says so cannot be `rounds`**, which is the whole of
   * the last row here. The pass keeps *one ceiling, so one counter*
   * (`Ceilings` in `run-attempt.ts`):
   * `refusalFixes` is spent by whichever point refused, so it is as easily *`build`
   * refused A, round 1 fixed it, `review` refused B* — where this reviewer has
   * read exactly one diff and the card would credit it with refusing a diff it
   * never saw. The two numbers are given apart here for that reason, and the
   * pair `rounds: 2, refusals: 1` is the case no single counter can get right.
   */
  it('counts the diffs this reviewer refused, and not the rounds the pass bought', () => {
    const after = (rounds: number, refusals: number, stop: FixStop) =>
      diagnoseDisagreement({
        action: 'review',
        branch: 'agent/187',
        base: 'main',
        headSha: 'a7663f9000000000',
        findings: [finding(), finding({ severity: 'major' })],
        rounds,
        refusals,
        why: 'the fixing agent did not finish (crash: it broke), so there is nothing new to read',
        stop,
      }).what

    // Round 1's fixer was the first thing bought: one review, one refusal, and
    // nothing decided is the whole truth.
    expect(after(1, 1, { ended: 'crashed', failure: 'crash: session limit' })).toContain('so nothing here was decided')
    // Round 2's was not, and the two endings that say this make the same claim.
    for (const stop of [
      { ended: 'crashed', failure: 'crash: session limit' },
      { ended: 'out-of-turns', failure: 'out-of-turns: 300 turns' },
    ] satisfies FixStop[]) {
      const twice = after(2, 2, stop)

      expect(twice).not.toContain('so nothing here was decided')
      expect(twice).toContain('the reviewer refused 2 diffs here')

      // **`build` refused A, round 1 answered it, and this reviewer refused B
      // in round 2.** Two rounds were bought and this reviewer read one diff:
      // the card must not say two, because the second refusal was another
      // point's, of a diff `review` never saw.
      const once = after(2, 1, stop)

      expect(once).toContain('so nothing here was decided')
      expect(once).not.toContain('refused 2 diffs here')
    }
  })

  /**
   * **The common case, byte for byte.** Fixing the other four must not cost the
   * one that was right: a real disagreement is the only ending where two agents
   * looked at this and did not agree.
   */
  it('leaves a real disagreement exactly as it was', () => {
    const spent = card({ ended: 'spent' })

    expect(spent.what).toBe(
      'Two agents disagreed about agent/187 at a7663f9. The `review` reviewer refused it ' +
        'with 2 findings (worst: blocker), and it is still refused. This is a judgement, ' +
        'not a broken build.',
    )
  })

  /**
   * **And the ceiling only earns that sentence where this reviewer is what spent
   * it.** One ceiling means one counter and every point spends it (`Ceilings` in
   * `run-attempt.ts`), so with `proposed: [build, review]` and a ceiling of 3: `build` refuses A,
   * three rounds answer it, and `review` refuses the last diff. `decideFix`
   * returns `spent` at `rounds: 3` with this reviewer having refused **once**,
   * and nothing was ever bought to answer it — so *two agents disagreed* and
   * *still refused* describe a standoff that has not happened, and a person who
   * believes them adjudicates instead of raising the ceiling or reading the
   * findings.
   */
  it('does not say two agents disagreed where the rounds went on another step', () => {
    const after = (rounds: number, refusals: number) =>
      diagnoseDisagreement({
        action: 'review',
        branch: 'agent/187',
        base: 'main',
        headSha: 'a7663f9000000000',
        findings: [finding(), finding({ severity: 'major' })],
        rounds,
        refusals,
        why: 'the ceiling of 3 round(s) for this attempt is spent, and the review action still refuses',
        stop: { ended: 'spent' },
      }).what

    const once = after(3, 1)

    expect(once).not.toMatch(/two agents disagreed/i)
    expect(once).not.toMatch(/still refused/i)
    expect(once).toMatch(/one agent refused/i)
    expect(once).toMatch(/no round answered it/i)
    // Where the money went, because that is what a person raises or does not.
    expect(once).toContain('3 fix round(s)')
    expect(once).toContain('runtime.limits.attempt.refusalFixes')
    // And the ordinary shape — the reviewer refused, a round answered, the
    // reviewer refused again — is the sentence it has always been.
    expect(after(3, 3)).toMatch(/two agents disagreed/i)
  })

  /**
   * **A recipe that buys no round is not two agents disagreeing**, and this is
   * the rule that used to share the ceiling's sentence — the last place `#197`'s
   * defect survived after the crash, the turn limit, the decline and the
   * criterion each got an arm. `rounds: 0` is `decideFix`'s `no-rounds`: the
   * reviewer refused and nothing was ever bought to answer it, so exactly one
   * agent looked at the diff. The findings may be right; nothing has argued
   * either way, and the sentence must not imply something did.
   */
  it('does not say two agents disagreed where a recipe bought no round', () => {
    const none = card({ ended: 'no-rounds' })

    expect(none.what).not.toMatch(/two agents disagreed/i)
    expect(none.what).not.toMatch(/still refused/i)
    expect(none.what).toMatch(/one agent refused/i)
    expect(none.what).toMatch(/buys no round of fix-and-recheck/i)
    // And what changes it: money, not correctness.
    expect(none.what).toContain('runtime.limits.attempt.refusalFixes')
    expect(none.what).not.toBe(card({ ended: 'spent' }).what)
  })

  /**
   * The ticket's own condition, read as one assertion rather than five: **no
   * two rules share a headline.** Each of `FixStop`'s endings asks a person for
   * a different move, so two that read alike are two a reader cannot tell
   * apart — which is the whole of what `#187` cost.
   */
  it('gives every ending a headline of its own', () => {
    const whats = (
      [
        { ended: 'crashed', failure: 'crash: it broke' },
        { ended: 'out-of-turns', failure: 'out-of-turns: 300 turns' },
        { ended: 'declined' },
        { ended: 'no-criterion' },
        { ended: 'no-rounds' },
        { ended: 'spent' },
      ] satisfies FixStop[]
    ).map((stop) => card(stop).what)

    expect(new Set(whats).size).toBe(whats.length)
  })

  /**
   * **The chip beside the headline** (`describeWait`, #83).
   * `needs` was `judgement` whatever stopped the pass, so a crashed fixer's card
   * read *waiting for your review* and then *this is infrastructure and not
   * your call* — the contradiction `#197` is about.
   */
  it('asks for an acknowledgement where the headline says it is not your call', () => {
    expect(stopNeeds({ ended: 'crashed', failure: 'crash: it broke' })).toBe('acknowledgement')
    expect(stopNeeds({ ended: 'out-of-turns', failure: 'out-of-turns: 300 turns' })).toBe('acknowledgement')
    // The four that leave something to weigh: a live refusal, an objection, an
    // opinion to merge over.
    expect(stopNeeds({ ended: 'declined' })).toBe('judgement')
    expect(stopNeeds({ ended: 'no-criterion' })).toBe('judgement')
    expect(stopNeeds({ ended: 'no-rounds' })).toBe('judgement')
    expect(stopNeeds({ ended: 'spent' })).toBe('judgement')
  })

  /**
   * **And the name the log keeps, which outlives all three sentences.**
   *
   * `ApprovalRequested.action` is the key the projection reduces a gate row under
   * and the word the board's history and `lingtai status` print beside the
   * point — `proposed · disagreement`. It was that word on every findings-shaped
   * block whatever ended the pass, so `#187`'s rate limit is a row named
   * *disagreement* sitting one line above a question saying nothing was
   * decided: the contradiction this ticket is about, on the one field nothing
   * ever rewrites.
   *
   * `disagreement` is a claim — two agents read one diff and could not settle
   * it — and only the ceiling earns it. The others are named for what stopped
   * them, in the headlines' own words, so a row and a card read as one fact.
   */
  it('names a findings-shaped block for what stopped it, and only the ceiling a disagreement', () => {
    expect(stopAction({ ended: 'spent' })).toBe('disagreement')

    // Not a disagreement: nothing got as far as a second judgement.
    const stopped = (
      [
        { ended: 'crashed', failure: 'crash: session limit' },
        { ended: 'out-of-turns', failure: 'out-of-turns: 300 turns' },
        { ended: 'declined' },
        { ended: 'no-criterion' },
        { ended: 'no-rounds' },
      ] satisfies FixStop[]
    ).map(stopAction)

    for (const name of stopped) expect(name).not.toBe('disagreement')
    // And each tells the others apart, because the name is a gate row's key:
    // two endings under one key are two things a board cannot separate.
    expect(new Set([...stopped, 'disagreement']).size).toBe(6)

    // `#187` itself, and the word is the whole of the defect.
    expect(stopAction({ ended: 'crashed', failure: 'crash: session limit' })).toBe('unfinished')
    // Not `crashed`, for the headline's reason: `timeout` and `aborted` reach
    // this ending too, and one word for three kinds names the wrong one twice.
    expect(stopAction({ ended: 'crashed', failure: 'timeout: the 2h wall reached' })).toBe('unfinished')
    // One agent refused and none was bought, so there is nobody to have
    // disagreed with.
    expect(stopAction({ ended: 'no-rounds' })).toBe('unanswered')
  })

  /**
   * The evidence under the headline is untouched by which ending it is (#83).
   * The headline is a reading; `done` and `raw` are what it was made from, and
   * the conductor was already composing the true sentence in `why`.
   */
  it('changes only the headline — done and raw are the same whatever stopped it', () => {
    const crashed = card({ ended: 'crashed', failure: 'crash: it broke' })
    const spent = card({ ended: 'spent' })

    expect(crashed.done).toBe(spent.done)
    expect(crashed.raw).toBe(spent.raw)
    expect(crashed.done).toContain('the fixing agent did not finish (crash: it broke)')
    expect(crashed.raw).toContain(SCENARIO.split('\n')[0]!)
  })

  /**
   * The sibling has the same defect in its own words: *it ran again and said
   * the same thing* is false of a round that produced no commit. `#176` and
   * `#177` ended on a full disk and arrived under exactly that sentence.
   */
  describe('and a red check says the same, in its own words', () => {
    const red = (stop: FixStop, refusals = 1) =>
      diagnoseUnfixed({
        action: 'build',
        branch: 'agent/176',
        headSha: 'deadbee0000000',
        evidence: 'ENOSPC: no space left on device',
        rounds: 1,
        refusals,
        why: 'the fixing agent did not finish (crash: ENOSPC), so nothing new was produced',
        stop,
      })

    it('does not claim the check ran again when the fixer crashed', () => {
      const crashed = red({ ended: 'crashed', failure: 'crash: ENOSPC: no space left on device' })

      expect(crashed.what).not.toMatch(/ran again and said the same thing/i)
      expect(crashed.what).toContain('did not finish')
      expect(crashed.what).toContain('ENOSPC')
      expect(crashed.what).toMatch(/send it again/i)
    })

    /** The same opposite, in the red check's words. */
    it('does not tell a person to re-send a check whose fixer spent the turn limit', () => {
      const overspent = red({ ended: 'out-of-turns', failure: 'out-of-turns: 300 turns' })

      expect(overspent.what).not.toMatch(/ran again and said the same thing/i)
      expect(overspent.what).not.toMatch(/send it again/i)
      expect(overspent.what).not.toMatch(/crash/i)
      expect(overspent.what).toMatch(/turn limit/i)
      expect(overspent.what).toMatch(/narrowing or splitting the ticket/i)
      expect(overspent.what).toContain('out-of-turns: 300 turns')
    })

    it('does not claim it ran again when the fixer declined either', () => {
      const declined = red({ ended: 'declined' })

      expect(declined.what).toMatch(/declined/i)
      expect(declined.what).not.toMatch(/ran again and said the same thing/i)
      expect(declined.what).toMatch(/argument and not a check\s+that stayed red/i)
    })

    /**
     * The same rule the sibling's last arm was about, and the same falsehood:
     * a recipe that buys no round never ran the check twice, so *it ran again
     * and said the same thing* is a claim about something that did not happen.
     * The difference matters to a reader deciding how much one red result is
     * worth.
     */
    it('does not claim it ran again where a recipe bought no round', () => {
      const none = red({ ended: 'no-rounds' })

      expect(none.what).not.toMatch(/ran again and said the same thing/i)
      expect(none.what).toMatch(/never run again/i)
      expect(none.what).toMatch(/buys no round of fix-and-recheck/i)
    })

    /**
     * **And *nothing was run again* is a count — of what this point refused,
     * never of what the pass bought.**
     *
     * `build` refuses A; round 1 commits B; the loop re-runs the pipeline and
     * `build` refuses B — a second `StepFailed` on the log; round 2's fixer is
     * killed. The point ran twice, on two different diffs, and said the same
     * thing both times, which is what `done` prints three lines under this
     * headline. Calling that one untested result is worth money to a person
     * deciding whether to merge over it: one red result and two are not the
     * same evidence.
     *
     * **`rounds` cannot be that count, and the last row is why.** There is one
     * ceiling and so one counter (`Ceilings` in `run-attempt.ts`), spent by whichever point
     * refused: *`review` refuses A; round 1 commits B; `build` refuses B; round
     * 2's fixer is killed* is `rounds: 2` with `build` having refused **once**.
     * A headline reading *`build` ran 2 times in all, on 2 different diffs, and
     * refused every one* over one red result is the same quantity overstated
     * instead of understated — and overstated in the direction that makes a
     * person readier to treat the red as settled.
     */
    it('counts the diffs this step refused, and not the rounds the pass bought', () => {
      const after = (rounds: number, refusals: number, stop: FixStop) =>
        diagnoseUnfixed({
          action: 'build',
          branch: 'agent/176',
          headSha: 'deadbee0000000',
          evidence: 'ENOSPC: no space left on device',
          rounds,
          refusals,
          why: 'the fixing agent did not finish (crash: ENOSPC), so nothing new was produced',
          stop,
        }).what

      // Round 1 — the first thing bought, so nothing was re-run and the
      // sentence is the absolute one.
      expect(after(1, 1, { ended: 'crashed', failure: 'crash: ENOSPC' })).toContain('and nothing was run again')
      expect(after(1, 1, { ended: 'declined' })).toContain('the step has run once')

      // Round 2, both of them this point's — two results, and only the last of
      // them untested.
      for (const stop of [
        { ended: 'crashed', failure: 'crash: ENOSPC' },
        { ended: 'out-of-turns', failure: 'out-of-turns: 300 turns' },
      ] satisfies FixStop[]) {
        const twice = after(2, 2, stop)

        expect(twice).not.toContain('nothing was run again')
        expect(twice).toContain('`build` ran 2 times in all, on 2 different diffs')

        // **Round 2, and the first round was another point's.** Two rounds were
        // bought and `build` went red once: the card must say one red result,
        // because there is one.
        const once = after(2, 1, stop)

        expect(once).toContain('nothing was run again')
        expect(once).not.toContain('2 times in all')
        expect(once).not.toContain('2 different diffs')
      }
      expect(after(2, 2, { ended: 'declined' })).toContain('the step has run 2 times')
      expect(after(2, 2, { ended: 'declined' })).not.toContain('has run once')
      expect(after(2, 1, { ended: 'declined' })).toContain('the step has run once')
    })

    /**
     * **And the ceiling reads the count too**, which is the row the test above
     * used to exclude. It pinned `after(2, 2, spent)` to `after(1, 1, spent)` on
     * the grounds that *there every round committed, and it ran again and said
     * the same thing is true at any count* — every round did commit, and the
     * rounds were bought by whichever point refused, which need not be this one.
     *
     * The ceiling is 3 and `proposed` is `[build, review]`. `build` passes A,
     * B and C while `review` refuses each of them and three rounds answer it;
     * the last fixer breaks the build, so `build` refuses D, `refusedAgain`
     * returns 1, and `decideFix` returns `spent`. There is exactly one red
     * result, it was never re-run, and the headline asserted a repeated one —
     * overstated in the direction that makes a person readier to merge over the
     * red or close the ticket rather than requeue it.
     */
    it('does not call a check repeated where the rounds went on another step', () => {
      const after = (rounds: number, refusals: number) =>
        diagnoseUnfixed({
          action: 'build',
          branch: 'agent/176',
          headSha: 'ddd1234000000',
          evidence: 'error TS2345: argument of type',
          rounds,
          refusals,
          why: 'the ceiling of 3 round(s) for this attempt is spent, and the build action still refuses',
          stop: { ended: 'spent' },
        }).what

      const once = after(3, 1)

      expect(once).not.toMatch(/ran again and said the same thing/i)
      expect(once).toContain('refused once and was never run again')
      expect(once).toContain('one result rather than a repeated one')
      // And the rounds are still named, because where the money went is the
      // other half of what a person is deciding with.
      expect(once).toContain('3 fix round(s)')
      // Where this point is what spent them, the sentence is the one it has
      // always been.
      expect(after(3, 3)).toMatch(/ran again and said the same thing/i)
      expect(once).not.toBe(after(3, 3))
    })

    /**
     * The ceiling this point itself spent: `build` refuses A, round 1 commits B,
     * `build` refuses B, and the ceiling of one is gone. There it really did run
     * again and say the same thing, and fixing the case above must not cost the
     * one that was right.
     */
    it('leaves a check that really did stay red exactly as it was', () => {
      expect(red({ ended: 'spent' }, 2).what).toBe(
        '`build` still refuses agent/176 at deadbee. This is a check that failed and ' +
          'stayed failed, not a judgement: whatever it runs, it ran again and said the ' +
          'same thing.',
      )
    })
  })

  /**
   * **And the line above the headline says it too.**
   *
   * `question` is what a person is actually notified with — the GitHub comment,
   * the board's note, the line `lingtai status` prints — so it is read *before*
   * the card, and for the whole of `#197`'s first draft it went on saying *two
   * agents disagreed* over a headline saying a fixing agent had been killed. Of
   * two readings that contradict each other, the one a person acts on is the one
   * they reach first.
   *
   * Nothing type-checks the connection between the two, so these are what pins
   * the line: no caller would fail if these functions stopped reading `stop`.
   */
  describe('and so does the one line a person is notified with', () => {
    const line = (stop: FixStop, refusals = 2) =>
      disagreementQuestion({
        action: 'review',
        branch: 'agent/187',
        base: 'main',
        findings: [finding(), finding({ severity: 'major' })],
        rounds: 2,
        refusals,
        stop,
      })

    it('does not say two agents disagreed when one of them never answered', () => {
      const crashed = line({ ended: 'crashed', failure: 'crash: session limit' })
      const overspent = line({ ended: 'out-of-turns', failure: 'out-of-turns: 300 turns' })
      const declined = line({ ended: 'declined' })
      const opinion = line({ ended: 'no-criterion' })

      for (const said of [crashed, overspent, declined, opinion]) {
        expect(said).not.toMatch(/two agents disagreed/i)
      }
      expect(crashed).toMatch(/did not finish/i)
      expect(crashed).toContain('crash: session limit')
      expect(declined).toMatch(/declined/i)
      expect(opinion).toMatch(/no failure scenario/i)
    })

    /** The same opposite remedies, at the same length. */
    it('keeps the turn limit off a retry on the one line too', () => {
      const overspent = line({ ended: 'out-of-turns', failure: 'out-of-turns: 300 turns' })

      expect(overspent).toMatch(/ran out of turns/i)
      expect(overspent).toMatch(/needs narrowing, not a retry/i)
      expect(overspent).not.toMatch(/crash/i)
    })

    /**
     * Clipped harder than the headline: this is a whole GitHub comment body and
     * a `lingtai status` row, so a five-thousand-character quota message would
     * be the whole of both.
     */
    it('clips the failure to a line rather than a paragraph', () => {
      const crashed = line({ ended: 'crashed', failure: `crash: ${'z'.repeat(5_000)}` })

      expect(crashed).toContain('…')
      expect(crashed.length).toBeLessThan(260)
    })

    /** Byte for byte, both halves, for the ending that really was a disagreement. */
    it("leaves the ceiling's line exactly as it was", () => {
      expect(line({ ended: 'spent' })).toBe(
        'two agents disagreed about agent/187 into main: the review reviewer still ' +
          'refuses it after 2 fix round(s), with 2 findings (worst: blocker)',
      )
      // And the rule that never bought one says so, rather than borrowing it.
      expect(line({ ended: 'no-rounds' })).not.toMatch(/two agents disagreed/i)
      expect(line({ ended: 'no-rounds' })).toMatch(/buys no fix round/i)
      expect(
        unfixedQuestion({
          action: 'build',
          branch: 'agent/176',
          base: 'main',
          rounds: 1,
          refusals: 2,
          stop: { ended: 'spent' },
        }),
      ).toBe('build still refuses agent/176 into main after 1 fix round(s)')
      // And where the ceiling went on another point's refusal, *still* is a word
      // this check has not earned: it went red once and nothing re-ran it.
      const once = unfixedQuestion({
        action: 'build',
        branch: 'agent/176',
        base: 'main',
        rounds: 3,
        refusals: 1,
        stop: { ended: 'spent' },
      })

      expect(once).not.toContain('still refuses')
      expect(once).toContain('no round answered it')
      expect(once).toContain('3 fix round(s)')
    })

    /**
     * **And the two claims the card stopped making, on the line that is read
     * first** (`#197`). A comment saying *two agents disagreed* or *no fixing
     * agent was bought* over a card saying one agent refused and a round already
     * ran is the two-readings failure #83 names, with the notification on the
     * wrong side of it.
     */
    it('says what the card says about the rounds, and about who refused', () => {
      // The ceiling spent on another point's refusal: this reviewer refused once.
      const once = line({ ended: 'spent' }, 1)

      expect(once).not.toMatch(/two agents disagreed/i)
      expect(once).toMatch(/no round answered it/i)
      expect(once).toContain('2 fix round(s)')
      // And a criterion-less refusal that arrived after a round says so.
      const opinion = line({ ended: 'no-criterion' })

      expect(opinion).not.toContain('no fixing agent was bought')
      expect(opinion).toContain('no further fixing agent was bought after 2 fix round(s)')
    })

    /** The red check's line has the same three endings to tell apart. */
    it("says what stopped a red check's pass, on its one line", () => {
      const red = (stop: FixStop) =>
        unfixedQuestion({
          action: 'build',
          branch: 'agent/176',
          base: 'main',
          rounds: 1,
          refusals: 1,
          stop,
        })

      expect(red({ ended: 'crashed', failure: 'crash: ENOSPC' })).toMatch(/did not finish.*never re-run.*crash: ENOSPC/)
      expect(red({ ended: 'out-of-turns', failure: 'out-of-turns: 300 turns' })).toMatch(
        /ran out of turns.*needs narrowing, not a retry/,
      )
      expect(red({ ended: 'declined' })).toMatch(/declined.*said why instead/)
    })

    /**
     * **And *never re-run* is a count here too.** This is the line a person is
     * notified with, so it is the one that most needs not to say a check went
     * untested when it went red twice on two diffs. At the default ceiling of
     * two, a fixer killed in round 2 sits behind one commit the action already
     * judged.
     */
    it('does not say a check was never re-run when a later round was stopped', () => {
      const after = (rounds: number, stop: FixStop) =>
        unfixedQuestion({
          action: 'build',
          branch: 'agent/176',
          base: 'main',
          rounds,
          refusals: rounds,
          stop,
        })

      expect(after(1, { ended: 'crashed', failure: 'crash: ENOSPC' })).toContain('so it was never re-run')
      for (const stop of [
        { ended: 'crashed', failure: 'crash: ENOSPC' },
        { ended: 'out-of-turns', failure: 'out-of-turns: 300 turns' },
      ] satisfies FixStop[]) {
        const twice = after(2, stop)

        expect(twice).not.toContain('never re-run')
        expect(twice).toContain('so its last result was not re-checked')
      }
    })

    /**
     * **And the abandoned approaches are still counted where they are the only
     * thing that happened** (0040 §3).
     *
     * `rounds: 0` beside `restarts: 2` is the pairing `decideFix`'s own comment
     * calls legible — *never patch, start over twice* — and it is the one
     * configuration where `no-rounds` is the ending every block gets. These two
     * arms name no round count, so there is no *N fix round(s)* for `armSuffix`
     * to sit behind, and dropping it there drops the fact in the only place it
     * was ever going to be printed: that two approaches were started over and
     * thrown away, so what is in doubt may be the ticket and not this diff.
     */
    it('still says how many approaches were abandoned where no round was bought', () => {
      for (const stop of [{ ended: 'no-rounds' }, { ended: 'no-criterion' }] satisfies FixStop[]) {
        expect(
          unfixedQuestion({
            action: 'build',
            branch: 'agent/176',
            base: 'main',
            rounds: 0,
            refusals: 1,
            newAttempts: 2,
            stop,
          }),
        ).toContain('after 2 restart(s)')
        expect(
          disagreementQuestion({
            action: 'review',
            branch: 'agent/187',
            base: 'main',
            findings: [finding({ severity: 'major' })],
            rounds: 0,
            refusals: 1,
            newAttempts: 2,
            stop,
          }),
        ).toContain('after 2 restart(s)')
      }
      // And nothing at all on a project that buys no restart, which is every
      // one today: the line reads exactly as it did.
      expect(line({ ended: 'no-rounds' })).not.toContain('restart')
      expect(
        unfixedQuestion({
          action: 'build',
          branch: 'agent/176',
          base: 'main',
          rounds: 0,
          refusals: 1,
          stop: { ended: 'no-rounds' },
        }),
      ).toBe('build refuses agent/176 into main and this recipe buys no fix round')
    })
  })

  /**
   * **And the third sentence, which is the one nothing ever rewrites.**
   *
   * `ApprovalRequested.question` goes on the run's stream and stays there: it is
   * what a later pass reads back, what `lingtai status` prints and what the
   * approval prompt asks. `#187`'s rate limit is recorded under *Two agents
   * disagreed* for good, and a card fixed above a record that says otherwise is
   * the two-readings failure #83 names, with the log on the wrong side of it.
   */
  describe('and the record a merge is approved against', () => {
    const clause = (stop: FixStop, on: 'findings' | 'output' = 'findings', refusals = 2) =>
      mergeAnywayBecause({
        action: on === 'findings' ? 'review' : 'build',
        on,
        rounds: 2,
        refusals,
        stop,
      })

    it('does not record a disagreement where an agent was stopped', () => {
      const crashed = clause({ ended: 'crashed', failure: 'crash: session limit' })
      const overspent = clause({ ended: 'out-of-turns', failure: 'out-of-turns: 300 turns' })

      expect(crashed).not.toMatch(/two agents disagreed/i)
      expect(crashed).toMatch(/did not finish.*nothing was decided/i)
      expect(overspent).not.toMatch(/two agents disagreed/i)
      expect(overspent).toMatch(/needs narrowing, not a retry/i)
    })

    it('says which of the other three it is', () => {
      expect(clause({ ended: 'declined' })).toMatch(/declined.*read its objection first/i)
      expect(clause({ ended: 'no-criterion' })).toMatch(/nothing a fixing agent could be held to/i)
      expect(clause({ ended: 'no-rounds' })).toMatch(/buys no fix round/i)
    })

    /** Byte for byte, both shapes, for the ending they were always true of. */
    it("leaves the ceiling's record exactly as it was", () => {
      expect(clause({ ended: 'spent' })).toBe(
        'Two agents disagreed: the review reviewer still refuses it after 2 fix round(s).',
      )
      expect(clause({ ended: 'spent' }, 'output')).toBe('`build` is still red after 2 fix round(s).')
    })

    /**
     * **And it is the sentence that has to stay true for a year** (`#197`).
     * *Two agents disagreed* and *still red* are claims about a second judgement,
     * and the pass's one counter can be spent entirely on another point's
     * refusal; *nothing a fixing agent could be held to* is a claim about money,
     * and the criterion rule is checked before either ceiling. Both were written
     * to the one field nothing ever rewrites.
     */
    it('records what was spent and who refused, not what it assumes', () => {
      const once = clause({ ended: 'spent' }, 'findings', 1)

      expect(once).not.toMatch(/two agents disagreed/i)
      expect(once).toMatch(/no round answered it/i)
      expect(once).toContain('2 fix round(s)')
      // The red check's half of the same claim: *still* is what a first refusal
      // has not earned.
      const red = clause({ ended: 'spent' }, 'output', 1)

      expect(red).not.toContain('still red')
      expect(red).toMatch(/no round answered it/i)
      // And a criterion-less refusal that arrived after a round names the rounds,
      // because a merge approved over the third refusal is not one approved over
      // the first.
      expect(clause({ ended: 'no-criterion' })).toContain('after 2 fix round(s)')
      expect(
        mergeAnywayBecause({
          action: 'review',
          on: 'findings',
          rounds: 0,
          refusals: 1,
          stop: { ended: 'no-criterion' },
        }),
      ).toBe('the review reviewer still refuses it, with nothing a fixing agent could be held to.')
    })
  })
})

/**
 * **Every arm's findings on the card** (0040 §3), which is the criterion the
 * second ceiling stands or falls on.
 *
 * Each arm's refusal lives on a run stream no later pass reads, so if
 * `PassRestarted` did not carry the findings and this did not quote them, a
 * person handed the item after the last restart would see one refusal and have
 * to guess whether the earlier approaches were refused for the same reason.
 * That guess is the judgement they are being asked to make: arm A's third
 * refusal in experiment 011 was a defect round 2 had created, and two arms
 * refused for the *same* reason would say the ticket is wrong rather than the
 * approach.
 */
describe('what a person is shown when the restarts are over too', () => {
  const earlier = {
    restart: 1,
    of: 2,
    action: 'review',
    // The arm's own ref, which is what `PassRestarted` records: `agent/123`
    // itself is the newest arm and this one is two force-pushes ago.
    branch: 'agent/123-restart-1',
    headSha: '8634c5d0000000',
    rounds: 3,
    findings: [
      finding({
        file: 'packages/daemon/src/daemon.ts',
        line: 124,
        severity: 'major',
        claim: 'startBeacon sits between the lock and the try/catch that releases it',
        failureScenario: 'the first beat throws; startDaemon exits holding the conductor lock',
      }),
    ],
  }
  const diagnosis = diagnoseDisagreement({
    action: 'review',
    branch: 'agent/123',
    base: 'main',
    headSha: 'c0ffee1234567890',
    findings: [finding()],
    rounds: 3,
    refusals: 3,
    why: 'the ceiling of 2 restart(s) for this item is spent, and the review reviewer still refuses',
    stop: { ended: 'spent' },
    earlier: [earlier],
  })

  it('says how many approaches, so the ticket is what reads as in doubt', () => {
    expect(diagnosis.what).toContain('This is approach 2')
    expect(diagnosis.what).toContain('the ticket and not only this diff')
  })

  it("keeps every arm's findings, each said whose it is", () => {
    expect(diagnosis.raw).toContain('this approach · agent/123@c0ffee1')
    expect(diagnosis.raw).toContain('restart 1 of 2 · review refused agent/123-restart-1@8634c5d after 3 round(s)')
    // The abandoned arm's scenario verbatim, which is the thing that would
    // otherwise be gone: its run's stream is not read by any later pass.
    expect(diagnosis.raw).toContain('startDaemon exits holding the conductor lock')
    // And this arm's, still.
    expect(diagnosis.raw).toContain(SCENARIO.split('\n')[0]!)
  })

  it('leaves a card with no restarts exactly as it was', () => {
    const one = diagnoseDisagreement({
      action: 'review',
      branch: 'agent/123',
      base: 'main',
      headSha: 'c0ffee1234567890',
      findings: [finding()],
      rounds: 3,
      refusals: 3,
      why: 'the ceiling of 3 round(s) for this attempt is spent, and the review action still refuses',
      stop: { ended: 'spent' },
    })

    // 0040 §4 read all the way down to the bytes: no headings, no framing,
    // nothing for a reader on a project that buys no restart to notice.
    expect(one.raw).toBe(quoteFindings([finding()]))
    expect(one.what).not.toContain('approach')
  })

  it('puts the arm count on the one line too', () => {
    expect(
      disagreementQuestion({
        action: 'review',
        branch: 'agent/123',
        base: 'main',
        findings: [finding()],
        rounds: 3,
        refusals: 3,
        newAttempts: 2,
        stop: { ended: 'spent' },
      }),
    ).toContain('after 3 fix round(s) and 2 restart(s)')
  })
})

/**
 * The other half of 0039 §5: the fixer is told it may decline, so a person has
 * to be able to see that it did.
 *
 * Both outcomes reach `conduct.ts`'s `if (!committed)` — a fixer that objected
 * and a fixer that was killed commit exactly the same nothing. For a day the
 * sentence for both was *the fixing agent committed nothing*, which describes a
 * crashed process as a judgement and a judgement as a crash.
 */
/**
 * The third shape, and the only one whose fix starts with a git command the
 * agent has to run.
 *
 * A conflict is the refusal that used to cost the most: the lane aborted, the
 * item went back to the queue, and a whole new run re-implemented a branch that
 * was finished and green and needed a merge resolved. git had already named the
 * files. What it needed was somewhere to send it back to, which is what
 * `#140` built.
 */
describe('what a conflict tells the fixer', () => {
  const brief = fixBrief({
    refusal: { on: 'conflict', base: 'main', paths: 'src/queue.ts\npackages/domain/src/events.ts', findings: [] },
    round: 1,
    of: 2,
    action: 'merge',
    diff: 'diff --git a/src/queue.ts b/src/queue.ts',
    diffBytes: 400_000,
    checks: ['pnpm typecheck && pnpm test'],
    ticket: TICKET,
  })

  it('names build and then review as what runs again, and prints no open-findings heading without findings', () => {
    expect(brief).toMatch(/`build` and then `review` run again/)
    expect(brief).not.toContain('## Also open from the last review')
  })

  it("briefs the conflict first and a passing review's open findings after it, as context", () => {
    const withMinor = fixBrief({
      refusal: {
        on: 'conflict',
        base: 'main',
        paths: 'src/queue.ts',
        findings: [{ file: 'a.ts', line: 3, claim: 'a stray name', failureScenario: 'x', severity: 'minor' }],
      },
      round: 1,
      of: 2,
      action: 'merge',
      diff: 'd',
      diffBytes: 400_000,
      checks: ['pnpm test'],
      ticket: TICKET,
    })
    const merge = withMinor.indexOf('run git merge `main`')
    const open = withMinor.indexOf('## Also open from the last review')
    expect(merge).toBeGreaterThan(-1)
    expect(open).toBeGreaterThan(merge)
    expect(withMinor).not.toContain('which is the acceptance criterion')
  })

  describe('when the conductor already started the merge (#1120)', () => {
    const merged = fixBrief({
      refusal: {
        on: 'conflict',
        base: 'main',
        paths: 'src/queue.ts',
        findings: [{ file: 'a.ts', line: 3, claim: 'a stray name', failureScenario: 'x', severity: 'minor' }],
        merged: { baseSha: 'b'.repeat(40), fromSha: 'f'.repeat(40), paths: ['src/queue.ts', 'src/events.ts'] },
      },
      round: 1,
      of: 2,
      action: 'merge',
      diff: 'd',
      diffBytes: 400_000,
      checks: ['pnpm test'],
      ticket: TICKET,
    })

    it('says the merge is standing, names the paths, and forbids aborting or merging again', () => {
      expect(merged).toContain(`git merge --no-commit --no-ff ${'b'.repeat(40)}`)
      expect(merged).toContain('`MERGE_HEAD` and the')
      expect(merged).toMatch(/do not run `git merge --abort` and do not merge\s+again/i)
      expect(merged).toContain('src/queue.ts\nsrc/events.ts')
      expect(merged).toContain(`\`${'f'.repeat(7)}..${'b'.repeat(7)}\``)
      expect(merged).not.toContain('is yours to do')
      expect(merged).not.toContain('run git merge `main`')
    })

    it('keeps the side rules, the stop-and-ask rule and the open findings after the conflict', () => {
      expect(merged).toMatch(/`--ours` and `--theirs` wholesale are not a resolution/)
      expect(merged).toMatch(/stop and ask rather than choose/i)
      expect(merged.indexOf('## What conflicts')).toBeLessThan(merged.indexOf('## Also open from the last review'))
    })
  })

  it('tells the agent to stop and ask rather than choose when the behaviours contradict', () => {
    expect(brief).toMatch(/stop and ask rather than choose/i)
    expect(brief).toMatch(/do not commit the merge/i)
  })

  it('tells the agent to run the merge itself, not that one is already in progress', () => {
    expect(brief).toContain('git merge `main`')
    expect(brief).toMatch(/this branch does\s+not merge into it cleanly/i)
    expect(brief).toMatch(/worktree that\s+is already gone/i)
    expect(brief).not.toContain('origin/main')
  })

  it('does not promise a clean tree nothing has verified, and gives an account if it is not', () => {
    expect(brief).toMatch(/is yours to do/i)
    expect(brief).not.toMatch(/conflicts are (already )?in your working tree/i)
    expect(brief).not.toMatch(/your tree is clean apart from the markers/i)
    expect(brief).toMatch(/already holds changes it has not seen/i)
  })

  it('tells the agent what to do if an earlier round left a merge standing, since nothing cleans one between rounds', () => {
    expect(brief).toMatch(/MERGE_HEAD/)
    expect(brief).toMatch(/resolved the markers but\s+never committed/i)
  })

  it('names the files git named', () => {
    expect(brief).toContain('src/queue.ts')
    expect(brief).toContain('packages/domain/src/events.ts')
  })

  /**
   * The strictest acceptance test of the three, and the only one that is two
   * things. Taking one side wholesale merges cleanly and is exactly the wrong
   * answer, so the second half — the step runs again — is what catches it.
   */
  it('asks for both the merge and the step, and refuses picking a side', () => {
    expect(brief).toMatch(/`build` and then `review` run\s+again/i)
    expect(brief).toMatch(/both have to\s+pass/i)
    expect(brief).toMatch(/--ours` and `--theirs` wholesale are not a resolution/i)
    expect(brief).toMatch(/Do not\s+`git merge --abort`/i)
  })

  it('says the base may move again, so a second round reads as ordinary', () => {
    expect(brief).toMatch(/base can move again while you work/i)
  })

  it('keeps the decline, which is the same escape the other two have', () => {
    expect(brief).toMatch(/declare .?Disputed/i)
  })
})

describe('a decline, told apart from a crash', () => {
  it('says declined, and carries the objection the prompt promised would travel', () => {
    const why = declineWhy(
      'Finding 1 cannot happen: deliver() is only ever called from the subscriber\n' +
        'loop, which already holds the lock.',
    )

    expect(why).toContain('declined')
    expect(why).toContain('It said: Finding 1 cannot happen')
    // The whole objection, not a gesture at one — a decline a person cannot
    // read the reason for is barely better than the refusal it replaced.
    expect(why).toContain('already holds the lock.')
  })

  it('says so when the agent declined and explained nothing', () => {
    expect(declineWhy(null)).toContain('gave no reason')
    expect(declineWhy('   ')).toContain('gave no reason')
  })

  it('clips a long message, because this sentence is read on a card', () => {
    const why = declineWhy('z'.repeat(5_000))

    expect(why).toContain('…')
    expect(why.length).toBeLessThan(600)
  })
})

describe('the ticket and the advice a fix round is briefed with (#643)', () => {
  const briefBase = {
    refusal: { on: 'findings', findings: [finding()] } as const,
    round: 1,
    of: 1,
    action: 'review',
    diff: 'd',
    diffBytes: 1_000,
    checks: ['pnpm test'],
    ticket: TICKET,
  }
  const base = briefBase
  const fixes = [
    { path: 'src/spinner.ts', line: 12, what: 'replace the spinner with ora' },
    { path: 'src/cli.ts', line: null, what: 'pass hideCursor: false' },
  ]

  it('carries the ticket body it is given, as the criterion the reviewer used', () => {
    expect(fixBrief(base)).toContain(TICKET.body)
    expect(fixBrief({ ...base, ticket: { title: 't', body: 'Done when B.' } })).toContain('Done when B.')
  })

  it('carries every fix, a null line printing the path alone', () => {
    const brief = fixBrief({ ...base, advice: { on: 'lines', fixes } })
    expect(brief).toContain('`src/spinner.ts:12` — replace the spinner with ora')
    expect(brief).toContain('`src/cli.ts` — pass hideCursor: false')
    expect(brief).not.toContain('src/cli.ts:')
  })

  it('shows a fix that names no file as its what alone', () => {
    const brief = fixBrief({
      ...base,
      advice: { on: 'lines', fixes: [{ path: null, line: null, what: 'add a test' }] },
    })
    expect(brief).toContain('\n- add a test\n')
    expect(brief).not.toContain('null')
    expect(brief).not.toContain('-  —')
  })

  it('is the same brief with no advice, or an empty list', () => {
    expect(fixBrief({ ...base, advice: { on: 'lines', fixes: [] } })).toBe(fixBrief(base))
    expect(fixBrief({ ...base, advice: undefined })).toBe(fixBrief(base))
    expect(fixBrief(base)).not.toContain('granted this round')
  })

  describe('grantedAdviceOf', () => {
    const item = makeStream('ticket-p-1')
    const lines = { _tag: 'FixableLines', fixes } as const
    const advised = (cause: object) =>
      ({ _tag: 'TriageAdvised', cause, resolution: 'GrantFixRound', summary: 's', want: null }) as never

    it('reads FixableLines on the wait asked about', () => {
      const w = aWaitId()
      const events = [
        ...aWait(item, { _tag: 'OwnQuestion', question: 'q', by: 'steven' }, w),
        ...aTriageStart(item, w, 1),
        ...aTriaged(item, w, 1, advised(lines)),
      ]
      expect(grantedAdviceOf(events, w)).toEqual({ on: 'lines', fixes })
    })

    it('reads only the latest attempt', () => {
      const w = aWaitId()
      const events = [
        ...aTriageStart(item, w, 1),
        ...aTriaged(item, w, 1, advised(lines)),
        ...aTriageStart(item, w, 2),
        ...aTriaged(item, w, 2, advised({ _tag: 'WrongApproach' })),
      ]
      expect(grantedAdviceOf(events, w)).toBeUndefined()
    })

    it('never reads another wait’s advice', () => {
      const earlier = aWaitId()
      const events = [...aTriageStart(item, earlier, 1), ...aTriaged(item, earlier, 1, advised(lines))]
      expect(grantedAdviceOf(events, aWaitId())).toBeUndefined()
    })

    describe('ConflictingHunks (#652)', () => {
      const divergent = {
        _tag: 'Divergent',
        path: 'apps/cli/src/lingtai.ts',
        line: 40,
        question: {
          id: 'q',
          text: 'Where does daemonCommand live now?',
          answers: [
            { id: 'port', text: 'Move the two ceiling calls into daemon.ts' },
            { id: 'requeue', text: 'Start over' },
          ],
          recommended: 'port',
        },
      }
      const mechanical = { _tag: 'Mechanical', path: 'apps/cli/src/status.ts', line: 3 }
      const conflict = (hunks: object[]) => advised({ _tag: 'ConflictingHunks', hunks, total: hunks.length })

      it('is none for divergent hunks too — their answers live in the body (#921)', () => {
        const w = aWaitId()
        const events = [
          ...aWait(item, { _tag: 'OwnQuestion', question: 'q', by: 'steven' }, w),
          ...aTriageStart(item, w, 1),
          ...aTriaged(item, w, 1, conflict([divergent, mechanical])),
        ]
        const advice = grantedAdviceOf(events, w)
        expect(advice).toBeUndefined()
        expect(fixBrief({ ...briefBase, advice })).not.toContain('What the person who granted this round accepted')
      })

      it('is none, and the brief unchanged, with only mechanical hunks or none listed', () => {
        const w = aWaitId()
        const only = [...aTriageStart(item, w, 1), ...aTriaged(item, w, 1, conflict([mechanical]))]
        expect(grantedAdviceOf(only, w)).toBeUndefined()
        const none = [...aTriageStart(item, w, 1), ...aTriaged(item, w, 1, conflict([]))]
        expect(grantedAdviceOf(none, w)).toBeUndefined()
      })
    })

    it('is none for another cause, a failed triage, an empty list or no triage', () => {
      const w = aWaitId()
      const other = [
        ...aTriageStart(item, w, 1),
        ...aTriaged(item, w, 1, advised({ _tag: 'UndecidedQuestion', questions: [] })),
      ]
      expect(grantedAdviceOf(other, w)).toBeUndefined()
      const failed = [...aTriageStart(item, w, 1), ...aTriaged(item, w, 1, { _tag: 'TriageFailed', why: 'x' })]
      expect(grantedAdviceOf(failed, w)).toBeUndefined()
      const empty = [...aTriageStart(item, w, 1), ...aTriaged(item, w, 1, advised({ _tag: 'FixableLines', fixes: [] }))]
      expect(grantedAdviceOf(empty, w)).toBeUndefined()
      expect(grantedAdviceOf([], w)).toBeUndefined()
    })
  })
})

describe('fixBriefParts records references for the body and the diff (#927)', () => {
  const base = {
    refusal: { on: 'findings', findings: [finding()] } as const,
    round: 1,
    of: 2,
    action: 'review',
    diffBytes: 1_000,
    checks: ['pnpm typecheck && pnpm test'],
  }
  const from = 'a'.repeat(40)
  const to = 'b'.repeat(40)

  it('concatenates to exactly what fixBrief returns, and expands back from the record', async () => {
    const { composePrompt, expandPrompt } = await import('@lingtai/domain')
    const input = {
      ...base,
      diff: '+x\n'.repeat(100),
      diffAt: { from, to },
      ticket: { ...TICKET, bodyAt: { stream: 'ticket-p-1', version: 4 } },
    }
    const c = composePrompt(fixBriefParts(input) as PromptPart[])
    expect(c.handed).toBe(fixBrief(input))
    expect(c.refs.map((r) => r.ref)).toEqual([
      { _tag: 'TicketBody', stream: 'ticket-p-1', version: 4 },
      { _tag: 'Diff', from, to },
    ])
    expect(c.recorded.length).toBeLessThan(c.handed.length)
    expect(
      expandPrompt(
        { prompt: c.recorded, refs: c.refs },
        c.values.map((text) => ({ text })),
      ),
    ).toEqual({
      text: c.handed,
      unresolved: [],
    })
  })

  it('writes a clipped diff out with no Diff ref, and a body with nothing to point at', async () => {
    const { composePrompt } = await import('@lingtai/domain')
    const c = composePrompt(
      fixBriefParts({ ...base, diff: 'x'.repeat(5_000), diffAt: { from, to }, ticket: TICKET }) as PromptPart[],
    )
    expect(c.refs).toEqual([])
    expect(c.handed).toContain('[diff truncated at 1000 bytes]')
    expect(c.recorded).toBe(c.handed)
  })

  it('hands the printed output of a refusing command as a step part, trimmed as it was inserted (#928)', () => {
    const parts = fixBriefParts({
      ...base,
      refusal: { on: 'output', output: '  FAIL x\n' },
      diff: '+x',
      ticket: TICKET,
    })
    expect(parts).toContainEqual({ text: 'FAIL x', onStep: { field: 'evidence', trimmed: true } })
    expect(parts.map((part) => (typeof part === 'string' ? part : part.text)).join('')).toBe(
      fixBrief({ ...base, refusal: { on: 'output', output: '  FAIL x\n' }, diff: '+x', ticket: TICKET }),
    )
  })
})

describe('a granted round after a decline (#935)', () => {
  const said = 'I am declining this and changed nothing.'
  const base = {
    round: 1,
    of: 2,
    action: 'review',
    diff: 'd',
    diffBytes: 400_000,
    checks: [],
    ticket: TICKET,
    declined: said,
  }
  it('lists the findings as the criterion and the answer under the fixer’s heading', () => {
    const brief = fixBrief({ ...base, refusal: { on: 'findings', findings: [finding()] } })
    const findings = brief.indexOf('## The findings')
    const at = brief.indexOf('## What the previous fixer answered, which is not the review')
    expect(findings).toBeGreaterThanOrEqual(0)
    expect(brief).toContain(finding().claim)
    expect(at).toBeGreaterThan(findings)
    expect(brief.indexOf(said)).toBeGreaterThan(at)
    expect(brief.split(said)).toHaveLength(2)
  })
  it('with no findings there is no findings section', () => {
    const brief = fixBrief({
      ...base,
      refusal: { on: 'output', output: 'There is no recorded review finding to fix.' },
    })
    expect(brief).not.toContain('## The findings')
    expect(brief).toContain('There is no recorded review finding to fix.')
    expect(brief).toContain('## What the previous fixer answered, which is not the review')
    expect(brief).toContain(said)
  })
})

describe('the fix brief puts what the agent must follow before anything long (#1404)', () => {
  const brief = (diff: string, extra: Partial<Parameters<typeof fixBriefParts>[0]> = {}) =>
    fixBrief({
      refusal: {
        on: 'findings',
        findings: [{ file: 'a.ts', line: 3, claim: 'a claim', failureScenario: 'it breaks', severity: 'major' }],
      },
      round: 1,
      of: 2,
      action: 'review',
      diff,
      diffBytes: 400_000,
      checks: ['pnpm test'],
      ticket: TICKET,
      redo: 'This step was interrupted (a crash); it began at aaa and is committed to bbb. Carry on, and do not redo what is committed.',
      also: 'the recipe words',
      ...extra,
    })

  it('names the ending in its first lines, and the diff last, after the outcome section', () => {
    const text = brief('the diff text')
    expect(text.slice(0, 300)).toContain('ends with a fenced `outcome` block')
    const at = (needle: string) => text.indexOf(needle)
    const order = [
      '**The ticket and the diff are',
      'This step was interrupted',
      '## The findings',
      '## Also for this project',
      'declare `Disputed`\n',
      '## The ticket the reviewer held this change to',
      '```diff',
    ].map(at)
    expect(order.every((n) => n > -1)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })

  it('replays to exactly one redo paragraph, wherever the builder put it', () => {
    const redo = redoParagraph({ why: 'a crash', startedAt: 'aaa', head: 'bbb' })
    const next = redoParagraph({ why: 'a limit', startedAt: 'aaa', head: 'ccc' })
    const text = brief('the diff text', { redo })
    const replayed = withRedoParagraph(text, next)
    expect(replayed.split('This step was interrupted').length).toBe(2)
    expect(replayed).toContain('committed to ccc')
    expect(replayed).not.toContain('committed to bbb')
  })

  it('has its outcome section within the first 20 000 bytes with a 300 000-byte diff', () => {
    const text = brief('x'.repeat(300_000))
    expect(text.lastIndexOf('```outcome')).toBeLessThan(20_000)
    expect(text.indexOf('```diff')).toBeGreaterThan(text.lastIndexOf('```outcome'))
  })
})

describe('the brief says which commit an acceptance red was observed on (#1840)', () => {
  const base = {
    refusal: { on: 'output', output: 'case 1 failed' } as const,
    round: 1,
    of: 2,
    action: 'verify',
    diff: '+x\n',
    diffBytes: 1_000,
    checks: ['pnpm test'],
    ticket: TICKET,
  }
  const text = (parts: readonly PromptPart[]) => parts.map((p) => (typeof p === 'string' ? p : p.text)).join('')

  it('is one plain line before the evidence, and never inside it', () => {
    const parts = fixBriefParts({ ...base, observedOn: ['abcdef0123456789'] }) as PromptPart[]
    expect(text(parts)).toContain('This was observed on commit `abcdef0`.')
    expect(parts.filter((p) => typeof p !== 'string' && p.text.includes('abcdef0'))).toEqual([])
    expect(text(parts).indexOf('abcdef0')).toBeLessThan(text(parts).indexOf('case 1 failed'))
  })

  it('names both where two differ, and is absent for none', () => {
    expect(text(fixBriefParts({ ...base, observedOn: ['aaaaaaa1', 'bbbbbbb2'] }) as PromptPart[])).toContain(
      'observed on commits `aaaaaaa` and `bbbbbbb`.',
    )
    expect(text(fixBriefParts({ ...base, observedOn: [] }) as PromptPart[])).not.toContain('observed on')
    expect(text(fixBriefParts(base) as PromptPart[])).toBe(
      text(fixBriefParts({ ...base, observedOn: [] }) as PromptPart[]),
    )
  })
})
