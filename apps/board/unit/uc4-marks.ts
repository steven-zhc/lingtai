import alignMarks from '../../../e2e/seeds/attempt/fixture/uc4-align-marks-attachment.json'
import beforeMarks from '../../../e2e/seeds/attempt/fixture/uc4-before-marks-attachment.json'
import doMarks from '../../../e2e/seeds/attempt/fixture/uc4-do-marks-attachment.json'
import missingMarks from '../../../e2e/seeds/attempt/fixture/uc4-missing-marks-attachment.json'
import passMarks from '../../../e2e/seeds/attempt/fixture/uc4-pass-marks-attachment.json'
import valueMarks from '../../../e2e/seeds/attempt/fixture/uc4-value-marks-attachment.json'

/** The marks files of the fourth use case, by the name its result gives them: what `readExecution` reads off the disk. */
export const MARK_FILES: Record<string, unknown> = {
  'uc4-do-marks-attachment.json': doMarks,
  'uc4-before-marks-attachment.json': beforeMarks,
  'uc4-align-marks-attachment.json': alignMarks,
  'uc4-value-marks-attachment.json': valueMarks,
  'uc4-pass-marks-attachment.json': passMarks,
  'uc4-missing-marks-attachment.json': missingMarks,
}
