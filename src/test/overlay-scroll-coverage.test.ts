/**
 * Every drawer, sheet, dialog and popover must be known to the scroll check (MM-054).
 *
 * `tests/e2e/overlay-scroll.spec.ts` opens every scenario in a real browser. This test
 * compares the scenario and picker lists with the source, so an overlay added without
 * being covered fails here instead of shipping unchecked. Like `screenshot-assets.test.ts`
 * it reads source text, because no rendered markup can show that an overlay is missing.
 */

import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'

import { PICKERS, SCENARIOS, type OverlayEntry, type Picker } from '../../tests/e2e/overlay-scroll.scenarios'

/** Strips block and line comments, so an overlay in a comment does not count. */
const stripComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

const describeEntry = ({ file, element, position }: OverlayEntry) => `${file}: ${element} ${position}`

/** Returns one message per overlay without an entry, entry without an overlay, and picker without a reason. */
function findCoverageProblems(sources: Record<string, string>, scenarios: OverlayEntry[], pickers: Picker[]) {
  const overlays = Object.entries(sources).flatMap(([file, source]) => {
    const seen: Record<string, number> = {}
    const elements = stripComments(source).matchAll(/<((?:Drawer|Sheet|Dialog|AlertDialog|Popover)Content)\b/g)
    return [...elements].map(([, element]) => {
      seen[element] = (seen[element] ?? 0) + 1
      return `${file}: ${element} ${seen[element]}`
    })
  })
  const entries = [...new Set([...scenarios, ...pickers].map(describeEntry))]

  return [
    ...overlays.filter((overlay) => !entries.includes(overlay)).map((overlay) => `${overlay} is not covered`),
    ...entries.filter((entry) => !overlays.includes(entry)).map((entry) => `${entry} is not in the source`),
    ...pickers.filter(({ reason }) => !reason.trim()).map((entry) => `${describeEntry(entry)} has no reason`),
  ]
}

/** Every product .tsx file, keyed by its path from the repository root. */
function readSources(): Record<string, string> {
  const files = (readdirSync(join(process.cwd(), 'src'), { recursive: true }) as string[])
    .map((path) => `src/${path.replace(/\\/g, '/')}`)
    .filter((path) => path.endsWith('.tsx') && !path.endsWith('.test.tsx') && !path.startsWith('src/components/ui/'))
  return Object.fromEntries(files.map((file) => [file, readFileSync(join(process.cwd(), file), 'utf8')]))
}

describe('overlay scroll coverage', () => {
  it('has a scroll scenario or a picker reason for every overlay in the app', () => {
    expect(
      findCoverageProblems(readSources(), SCENARIOS, PICKERS),
      'Add a scenario to tests/e2e/overlay-scroll.scenarios.ts, or a reason to its picker list ' +
        'when a popover only picks a value. Remove entries whose overlay is gone.',
    ).toEqual([])
  })

  const file = 'src/Form.tsx'
  const covered: OverlayEntry = { file, element: 'DrawerContent', position: 1 }

  it('names an overlay that has no entry', () => {
    const source = '<DrawerContent /> <PopoverContent className="p-0"></PopoverContent>'
    expect(findCoverageProblems({ [file]: source }, [covered], [])).toEqual([
      'src/Form.tsx: PopoverContent 1 is not covered',
    ])
  })

  it('names a second overlay added to a file whose first one is covered', () => {
    expect(findCoverageProblems({ [file]: '<DrawerContent>\n<DrawerContent>' }, [covered], [])).toEqual([
      'src/Form.tsx: DrawerContent 2 is not covered',
    ])
  })

  it('names an entry whose overlay is gone or commented out', () => {
    expect(findCoverageProblems({ [file]: '{/* <DrawerContent /> */}' }, [covered], [])).toEqual([
      'src/Form.tsx: DrawerContent 1 is not in the source',
    ])
  })

  it('names a picker without a reason', () => {
    const picker: Picker = { file, element: 'PopoverContent', position: 1, reason: ' ' }
    expect(findCoverageProblems({ [file]: '<PopoverContent>' }, [], [picker])).toEqual([
      'src/Form.tsx: PopoverContent 1 has no reason',
    ])
  })
})
