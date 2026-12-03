/**
 * The steps for getting a runtime's credential, printed before `lingtai token <runtime>` asks for it
 * (ADR 0125 §9). The words are `RUNTIME_SANDBOX_FACTS`'s, written once beside the runtime's facts.
 */
import { sandboxFactsOf } from '@lingtai/agent/sandbox-facts'

import type { QuestionWorld } from './question.ts'

/** Logs each step of `id`; nothing when the runtime has none. */
export const printCredentialSteps = (world: Pick<QuestionWorld, 'log'>, id: string): void => {
  for (const line of sandboxFactsOf(id)?.credentialSteps?.lines ?? []) world.log(line)
}
