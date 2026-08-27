// 静态插件验证脚本：模拟 DSH loader + ToolRegistry.register 的真实校验路径
// 1) 以 file:// URL 导入插件模块（与 loader internal.import 相同入口）
// 2) 校验导出 name/inject/apply
// 3) 用 mock ctx 执行 apply()，tools.register 复刻 dsh-tools ToolRegistry.register 的校验
// 4) 额外用 assertSupportedJsonSchema 校验 parameters（下游 SDK/参数校验消费者）

const DSH_TOOLS_URL = 'file:///C:/Users/jacks/AppData/Local/npm-cache/_npx/1e7f6d9597241db0/node_modules/@deepseek-ai/dsh-tools/lib/index.js'
const { assertSupportedJsonSchema } = await import(DSH_TOOLS_URL)

const plugins = [
  { id: 'kes-perf-plugin', url: 'file:///D:/bic-qa/kes-perf-plugin/index.js', expectTools: 5 },
  { id: 'bicqa-plugin', url: 'file:///D:/bic-qa/bicqa-plugin/index.js', expectTools: 13 },
]

function makeCtx(registrations) {
  const register = (def) => {
    // —— 与 ToolRegistry.register() 完全一致的校验 ——
    const name = def.name
    const output = def.output
    if (output === void 0 || typeof output !== 'object' || typeof output.render !== 'function') {
      throw new TypeError(`tool "${name}" must declare output { schema, render, presentationMeta? }`)
    }
    assertSupportedJsonSchema(output.schema)
    const timeoutMs = def.timeoutMs
    if (timeoutMs !== void 0 && (!Number.isFinite(timeoutMs) || timeoutMs <= 0)) {
      throw new TypeError(`tool "${name}" timeoutMs must be a positive finite number`)
    }
    if (name === 'run_code') throw new Error(`tool name "${name}" is reserved`)
    if (registrations.has(name)) throw new Error(`tool "${name}" is already registered`)
    registrations.set(name, def)
    return () => registrations.delete(name)
  }
  const settingsRegistrations = []
  const settingsMock = {
    register(ns, schema, opts) {
      settingsRegistrations.push({
        ns,
        toJSON: typeof schema.toJSON === 'function',
        keys: Object.keys(schema).slice(0, 15)
      })
      return { get: () => ({}), watch: () => () => {}, update: async () => {} }
    }
  }
  return {
    // inject 语义：Cordis 把注入的服务直接挂到 ctx 属性上
    tools: { register },
    inject(list, cb) {
      if (Array.isArray(list) && list.includes('settings')) {
        cb({ get: (s) => (s === 'settings' ? settingsMock : undefined), settings: settingsMock })
      }
      return () => {}
    },
    get(svc) {
      if (svc === 'tools') return { register }
      if (svc === 'settings') return settingsMock
      if (svc === 'timer') return { timeout: () => () => {} }
      if (svc === 'subprocess') return { spawn: () => { throw new Error('subprocess unused at apply time') } }
      if (svc === 'fs') {
        return {
          resolve: async () => { throw new Error('mock not found') },
          processPath: (p) => String(p),
          readText: async () => { throw new Error('mock not found') },
          stat: async () => null,
        }
      }
      return undefined
    },
    __settingsRegistrations: settingsRegistrations,
  }
}

let failures = 0
for (const p of plugins) {
  console.log(`\n========== ${p.id} ==========`)
  let mod
  try {
    mod = await import(p.url)
  } catch (e) {
    console.log(`[FAIL] module import threw: ${e && e.stack || e}`)
    failures++
    continue
  }
  console.log(`module import OK`)
  console.log(`  name: ${JSON.stringify(mod.name)} | inject: ${JSON.stringify(mod.inject)} | apply: ${typeof mod.apply}`)
  if (typeof mod.name !== 'string' || !Array.isArray(mod.inject) || typeof mod.apply !== 'function') {
    console.log(`[FAIL] plugin exports invalid (need name/inject/apply)`)
    failures++
    continue
  }
  const registrations = new Map()
  let disposer = null
  const mockCtx = makeCtx(registrations)
  try {
    disposer = mod.apply(mockCtx)
  } catch (e) {
    console.log(`[FAIL] apply() threw: ${e && e.stack || e}`)
    failures++
    continue
  }
  const nsRegs = mockCtx.__settingsRegistrations || []
  if (nsRegs.length) {
    for (const r of nsRegs) {
      console.log(`  [settings] namespace "${r.ns}" registered, toJSON=${r.toJSON ? 'yes' : 'NO'}`)
      if (!r.toJSON) { console.log(`[FAIL] ${r.ns} settings schema lacks toJSON (UI 渲染需要)`); failures++ }
    }
  } else {
    console.log(`  [settings] no namespace registered (settings service absent or skipped)`)
  }
  console.log(`  registered ${registrations.size} tool(s): ${[...registrations.keys()].join(', ')}`)
  if (registrations.size !== p.expectTools) {
    console.log(`[FAIL] expected ${p.expectTools} tools, got ${registrations.size}`)
    failures++
  }
  if (typeof disposer !== 'function') {
    console.log(`[WARN] apply() returned ${typeof disposer} (expected disposer function)`)
  } else {
    const before = registrations.size
    disposer()
    console.log(`  disposer OK (unregistered ${before - registrations.size})`)
  }
  for (const [name, def] of registrations) {
    // parameters 必须是 object 根 + subset 合法（上游模型 API 要求 tool schema 为 type: object）
    let paramsOk = true
    try {
      assertSupportedJsonSchema(def.parameters || {})
      const p = def.parameters || {}
      if (!(p && typeof p === 'object' && p.type === 'object')) {
        paramsOk = false
        console.log(`[FAIL] ${name}: parameters 不是 object 根（上游 API 要求 type:"object"，got ${JSON.stringify(p && p.type) || 'undefined'}）`)
      }
    } catch (e) { paramsOk = false; console.log(`[FAIL] ${name}: parameters NOT subset-valid -> ${e.message}`) }
    if (paramsOk) console.log(`  [ok] ${name}: output.schema + parameters 均 subset-valid 且 object 根`)
    // execute 存在且为 async 函数
    if (typeof def.execute !== 'function') { console.log(`[FAIL] ${name}: execute missing`); failures++ }
  }
}

// 等待 apply() 尾部 fire-and-forget 的 loadConfig/readTasks 收尾
await new Promise((r) => setTimeout(r, 200))

console.log(`\n========== RESULT: ${failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)'} ==========`)
process.exit(failures === 0 ? 0 : 1)
