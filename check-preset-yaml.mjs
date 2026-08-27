import { parseDocument } from 'file:///C:/Users/jacks/AppData/Local/npm-cache/_npx/1e7f6d9597241db0/node_modules/yaml/browser/index.js'
import { readFileSync } from 'node:fs'
const f = 'C:/Users/jacks/.dsh/.agent-presets/kes-perf/agent.cordis.yml'
const text = readFileSync(f, 'utf8')
const doc = parseDocument(text)
if (doc.errors.length) { console.log('YAML ERRORS:'); for (const e of doc.errors) console.log(' -', e.message); process.exit(1) }
const root = doc.toJS()
const rows = Array.isArray(root) ? root : [root]
console.log('YAML OK, top-level rows:', rows.length)
const ids = rows.map((r) => r && r.id).filter(Boolean)
console.log('ids:', ids.join(', '))
const extra = ids.filter((i) => i === 'kes-perf' || i === 'bicqa')
console.log('extra plugin rows present:', extra.length === 2 ? 'YES' : 'NO (' + extra.join(',') + ')')
