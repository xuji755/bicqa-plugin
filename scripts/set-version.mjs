#!/usr/bin/env node
// scripts/set-version.mjs <version>
// 把 4 个包的 version 统一设为指定版本（保持同步发布），并打印结果。
// 用法: node scripts/set-version.mjs 1.1.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const packages = ['kes-perf-plugin', 'bicqa-plugin', 'bicqa-settings-ui', 'dsh-kes-bicqa']
const version = process.argv[2]

if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error('用法: node scripts/set-version.mjs <version>  例: node scripts/set-version.mjs 1.1.0')
  process.exit(1)
}

for (const name of packages) {
  const file = join(root, name, 'package.json')
  const pkg = JSON.parse(readFileSync(file, 'utf8'))
  pkg.version = version
  writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n', 'utf8')
  console.log(`${name.padEnd(22)} -> ${version}`)
}
console.log('完成。提交并打 tag 后推送即可触发自动发布：git tag v' + version)
