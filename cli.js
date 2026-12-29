#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { snapshots } from './src/git.js'
import { compare, parse } from './src/unity.js'
import { format, safe } from './src/report.js'
import { demo } from './src/demo.js'

const usage = [
  'Usage: unity-guid-diff [--project DIR] [--base REF] [--target REF] [--json] [--strict]',
  '',
  'Default: compare HEAD with the staged Git index. Run inside your Unity project.',
  '  --project DIR  Directory containing Assets/ (also supports nested projects)',
  '  --base REF     Starting commit, tag, or branch (default HEAD)',
  '  --target REF   Compare to a committed revision instead of the Git index',
  '  --json         Emit a machine-readable report',
  '  --strict       Fail with code 2 on unreadable, LFS, binary or oversized files',
  '  --demo         Show a simulated material GUID regression and exit successfully',
  '  -h, --help     Show this help',
  '',
  'Exit codes: 0 no findings, 1 new findings, 2 usage, Git or strict coverage error.'
].join('\n')

try {
  const { values } = parseArgs({ options: {
    project: { type: 'string' }, base: { type: 'string' }, target: { type: 'string' },
    json: { type: 'boolean' }, strict: { type: 'boolean' },
    demo: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }
  } })
  if (values.help) {
    console.log(usage)
  } else {
    if (values.demo && ['project', 'base', 'target'].some(k => k in values)) {
      throw new Error('Use --demo on its own or with --json.')
    }
    if (values.target === 'index') throw new Error('Omit --target to inspect the index. Use refs/heads/index for that branch.')
    const result = compare(values.demo ? demo() : snapshots(values, parse))
    console.log(values.json ? JSON.stringify(result, null, 2) : format(result))
    if (!values.demo && result.issues.length) process.exitCode = 1
    if (values.strict && result.skipped.length) process.exitCode = 2
  }
} catch (error) {
  console.error('unity-guid-diff: ' + safe(error.message))
  process.exitCode = 2
}
