import { LINGTAI_ISSUE_NEW_URL } from '@lingtai/domain'
import { expect, it } from 'vitest'

import { LINGTAI_URL } from '../src/manifest.ts'

it("the report link's address is Lingtai's own repository's new-issue page (#1991)", () => {
  expect(LINGTAI_ISSUE_NEW_URL).toBe(`${LINGTAI_URL}/issues/new`)
})
