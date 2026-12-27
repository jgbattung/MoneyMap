// @vitest-environment node

/**
 * The lint rule against the class that caused MM-052. `block` on a drawer replaces the
 * `flex` of `DrawerContent` through tailwind-merge, so the drawer's body cannot scroll.
 * Runs the real `eslint.config.mjs`, so removing or loosening the rule fails here.
 */

import { ESLint } from 'eslint'
import { expect, it } from 'vitest'

const REJECTED = [
  '<CreateAccountDrawer className="block md:hidden" />',
  '<DrawerContent className="md:hidden inline" />',
  '<DrawerContent className="inline-block" />',
  '<DrawerContent className="p-4 grid gap-2" />',
  '<DrawerContent className="inline-grid" />',
  '<DrawerContent className="contents" />',
  '<DrawerContent className={`h-[85dvh] block ${extra}`} />',
]

const ALLOWED = [
  '<CreateAccountDrawer className="md:hidden" />',
  '<DrawerContent className={`h-[85dvh] ${extra}`} />',
  '<DrawerContent className="md:block" />',
  '<div className="block md:hidden" />',
  '<CreateAccountSheet className="hidden md:block" />',
]

it('lint rejects a display utility on a drawer, and allows md:hidden and other elements', { timeout: 60_000 }, async () => {
  const lines = [...REJECTED, ...ALLOWED]
  const code = `export const Sample = () => (\n<>\n${lines.join('\n')}\n</>\n);\n`
  const [result] = await new ESLint().lintText(code, { filePath: 'src/components/Sample.tsx' })

  const rejected = result.messages
    .filter(({ ruleId, severity }) => ruleId === 'no-restricted-syntax' && severity === 2)
    .map(({ line }) => lines[line - 3])
  expect(rejected).toEqual(REJECTED)
})
