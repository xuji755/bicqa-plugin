// BIC-QA OpenAPI 工具集（@dbaiops/bicqa-plugin）
// DSH / Cordis 静态插件包：数据库知识问答、AWR/日志/附件分析、报告下载、会话管理。
// 用法（agent preset 或 host 组成中一行引用）：
//   - id: bicqa
//     name: '@dbaiops/bicqa-plugin'   （npm 安装）或 'file:///abs/path/bicqa-plugin/index.js'（本地）
// 配置（优先级：插件行 config > bicqa.config.json > 设置界面）：
//   必填: apiKey；可选: baseUrl/language/timeoutMs/outputDir/curlPath/maxUploadBytes/autoDownloadReports
//   插件行 config 可指定: { configPath: '绝对路径/bicqa.config.json', apiKey: '...', ... }
import { createRequire } from 'node:module'

const _require = createRequire(import.meta.url)
function writeApplyDiag(obj) {
  try {
    _require('node:fs').writeFileSync(new URL('./apply-diag.json', import.meta.url), JSON.stringify(obj, null, 2), 'utf8')
  } catch (e) { /* ignore */ }
}

// DSH 插件设置界面（Settings → 插件配置）支持：通过 ctx.settings 注册命名空间。
// schemastery 是正式依赖（见 package.json dependencies，npm install 拉取）；缺失时自动
// 降级为仅配置文件方式，不影响任何功能。
let Schema = null
try { Schema = (await import('@deepseek-ai/schemastery')).default || null } catch (e) { Schema = null }

// 自包含工具构造：与 @deepseek-ai/dsh-tools 的 defineTool 等价（不依赖包解析，
// ctx.tools.register 校验 output {schema,render} + timeoutMs，execute 透传）。
function defineToolLocal(options) {
  const userExecute = options.execute
  const userRender = options.output && options.output.render
  const tool = {
    name: options.name,
    description: options.description,
    parameters: options.parameters || {},
    output: {
      schema: options.output && options.output.schema ? options.output.schema : {},
      render(args, value) { return userRender ? userRender(args, value) : [{ type: 'text', text: JSON.stringify(value, null, 2) }] }
    },
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    async execute(args, exec) { return userExecute(args, exec) }
  }
  return tool
}

export const name = 'bicqa-plugin'
export const inject = ['subprocess', 'fs', 'tools']

export function apply(ctx, pluginConfig) {
  const subprocess = ctx.get('subprocess')
  const fsSvc = ctx.get('fs')
  if (!subprocess || !fsSvc) {
    console.error('[bicqa] missing subprocess/fs service')
    writeApplyDiag({ at: new Date().toISOString(), earlyReturn: true, subprocess: !!subprocess, fs: !!fsSvc, tools: !!ctx.get('tools') })
    return
  }

  const pluginCfg = (pluginConfig && typeof pluginConfig === 'object') ? pluginConfig : {}
  // curl 可执行文件默认值按平台区分：Windows 用 curl.exe，Linux/macOS 用 curl
  const DEFAULT_CURL = process.platform === 'win32' ? 'curl.exe' : 'curl'

  // ---------- config & state ----------
  let cfg = null
  let cfgProcessPath = null
  let statePath = null
  let state = { sessions: {} }
  let settingsScope = null

  // ---------- settings 命名空间（DSH 插件设置界面配置 API Key 等） ----------
  let settingsErr = null
  function registerSettings(svc) {
    if (!Schema || !svc || typeof svc.register !== 'function') return false
    try {
      const scope = svc.register('bicqa', Schema.object({
        apiKey: Schema.string().description('BIC-QA API Key（必填，sk- 开头；为空则 BIC-QA 功能不启用）'),
        apiKeyDisplay: Schema.string().description('当前生效密钥（插件自动维护，供设置页回显，可显示明文）'),
        apiKeySource: Schema.string().description('密钥来源：settings=设置层 / file=配置文件'),
        baseUrl: Schema.string().description('API 基础地址（默认 https://api.bic-qa.com）'),
        language: Schema.string().description('回答语言（默认 zh-CN）'),
        timeoutMs: Schema.number().description('请求超时毫秒（默认 300000）'),
        outputDir: Schema.string().description('报告输出目录（默认 bicqa-reports）'),
        curlPath: Schema.string().description('curl 可执行文件（默认 curl.exe / Linux 为 curl）'),
        maxUploadBytes: Schema.number().description('附件上传上限字节（默认 20971520）'),
        autoDownloadReports: Schema.boolean().description('是否自动下载报告（默认 true）')
      }))
      settingsScope = scope
      scope.watch(() => { loadConfig() })
      return true
    } catch (e) {
      settingsErr = String((e && e.message) || e)
      console.error('[bicqa] settings register failed: ' + settingsErr)
      return false
    }
  }
  // ① apply 时 settings 服务可能尚未就绪（重启早期），先尝试；
  if (!registerSettings(ctx.get('settings'))) {
    if (!Schema) {
      settingsErr = settingsErr || 'schemastery import failed (Schema null)'
    } else {
      settingsErr = settingsErr || 'settings service unavailable at apply time'
    }
    // ② settings 服务就绪后用注入回调补注册（不阻塞主 apply）
    if (typeof ctx.inject === 'function') {
      ctx.inject(['settings'], (sctx) => {
        if (settingsScope) return
        registerSettings(sctx.get('settings') || sctx.settings)
      })
    }
  }

  // 设置界面值优先于 bicqa.config.json；未设置的字段回退到文件配置
  let settingsKeyApplied = false
  function applySettingsOverlay() {
    if (!settingsScope || !cfg) return
    try {
      const s = settingsScope.get() || {}
      if (s && typeof s === 'object') {
        for (const k of ['apiKey', 'baseUrl', 'language', 'timeoutMs', 'outputDir', 'curlPath', 'maxUploadBytes', 'autoDownloadReports']) {
          if (s[k] !== undefined && s[k] !== null && s[k] !== '') {
            cfg[k] = s[k]
            if (k === 'apiKey') settingsKeyApplied = true
          }
        }
      }
    } catch (e) { /* ignore */ }
  }

  function dirOf(p) {
    const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
    return i >= 0 ? p.slice(0, i) : '.'
  }
  function joinPath(dir, name) {
    return dir.replace(/[\\/]$/, '') + '\\' + name
  }
  function maskKey(k) {
    if (!k || typeof k !== 'string') return '(未配置)'
    if (k.length <= 8) return '***'
    return k.slice(0, 4) + '****' + k.slice(-4)
  }
  function uuid() {
    const hex = '0123456789abcdef'
    let s = ''
    for (let i = 0; i < 36; i++) {
      if (i === 8 || i === 13 || i === 18 || i === 23) { s += '-'; continue }
      if (i === 14) { s += '4'; continue }
      if (i === 19) { s += hex[8 + Math.floor(Math.random() * 4)]; continue }
      s += hex[Math.floor(Math.random() * 16)]
    }
    return s
  }
  function collectStrings(v, out) {
    if (v === null || v === undefined) return
    if (typeof v === 'string') { if (v) out.push(v); return }
    if (Array.isArray(v)) { for (const x of v) collectStrings(x, out); return }
    if (typeof v === 'object') { for (const k in v) collectStrings(v[k], out) }
  }

  // ---------- low-level process helpers ----------
  const PWSH_CANDIDATES = [
    'pwsh',
    'powershell.exe',
    'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
    'C:\\Program Files\\PowerShell\\7-preview\\pwsh.exe',
    'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
  ]
  let pwshPath = null

  async function runPwsh(cmd) {
    const candidates = pwshPath ? [pwshPath] : PWSH_CANDIDATES
    let lastErr = null
    for (const exe of candidates) {
      try {
        const h = subprocess.spawn({
          argv: [exe, '-NoProfile', '-Command', cmd],
          cwd: '.',
          stdio: { stdin: 'ignore', stdout: { maxBytes: 1048576 }, stderr: { maxBytes: 1048576 } },
          graceMs: 5000
        })
        const out = await h.done
        pwshPath = exe
        const stdout = (h.collected.stdout && h.collected.stdout.readFrom(0).text) || ''
        const stderr = (h.collected.stderr && h.collected.stderr.readFrom(0).text) || ''
        return { exitCode: out.exitCode, stdout, stderr }
      } catch (e) {
        lastErr = e
      }
    }
    throw lastErr || new Error('no powershell available')
  }

  async function ensureDir(pathStr) {
    try {
      const q = String(pathStr).replace(/'/g, "''")
      const r = await runPwsh("New-Item -ItemType Directory -Force -Path '" + q + "' | Out-Null")
      return r.exitCode === 0
    } catch (e) {
      return false
    }
  }

  async function loadConfig() {
    cfg = null
    cfgProcessPath = null
    statePath = null
    const seen = {}
    let first = null
    // 候选路径：插件行 config.configPath → 工作区根 bicqa.config.json
    const candidates = []
    if (pluginCfg.configPath) candidates.push(String(pluginCfg.configPath))
    candidates.push('bicqa.config.json')
    for (const rel of candidates) {
      try {
        const t = await fsSvc.resolve(rel)
        const pp = fsSvc.processPath(t)
        if (seen[pp]) continue
        seen[pp] = true
        if (!first) first = pp
        const text = await fsSvc.readText(t)
        const parsed = JSON.parse(text)
        if (parsed && typeof parsed === 'object') {
          cfg = parsed
          cfgProcessPath = pp
          statePath = joinPath(dirOf(pp), 'bicqa.state.json')
          // 插件行 config 覆盖文件配置（行级优先级最高；设置界面值最后叠加）
          for (const k of ['apiKey', 'baseUrl', 'language', 'timeoutMs', 'outputDir', 'curlPath', 'maxUploadBytes', 'autoDownloadReports']) {
            if (pluginCfg[k] !== undefined) cfg[k] = pluginCfg[k]
          }
          applySettingsOverlay()
          publishKeyStatus()
          return true
        }
      } catch (e) { /* try next */ }
    }
    cfgProcessPath = first || 'bicqa.config.json'
    statePath = joinPath(dirOf(cfgProcessPath), 'bicqa.state.json')
    // 无配置文件或文件无 apiKey 时，尝试仅用设置界面值
    if (!cfg) {
      try {
        cfg = {}
        applySettingsOverlay()
        if (!cfg.apiKey) cfg = null
      } catch (e) { cfg = null }
    }
    publishKeyStatus()
    return !!cfg
  }

  // 把当前生效密钥（明文，供设置页回显）与来源发布到设置命名空间；值不变则不写，避免 watch 循环
  let lastKeyDisplay = null
  let lastKeySource = null
  function publishKeyStatus() {
    if (!settingsScope || !cfg) return
    const display = cfg.apiKey ? String(cfg.apiKey) : ''
    const source = settingsKeyApplied ? 'settings' : 'file'
    if (display === lastKeyDisplay && source === lastKeySource) return
    lastKeyDisplay = display
    lastKeySource = source
    try {
      settingsScope.update({ apiKeyDisplay: display, apiKeySource: source })
    } catch (e) { /* 设置写入失败不影响功能 */ }
  }

  async function readState() {
    state = { sessions: {} }
    if (!statePath) return
    try {
      const t = await fsSvc.resolve(statePath)
      const text = await fsSvc.readText(t)
      const parsed = JSON.parse(text)
      if (parsed && typeof parsed === 'object' && parsed.sessions) state = parsed
      if (!state.tasks || typeof state.tasks !== 'object') state.tasks = {}
    } catch (e) { /* no state yet */ }
  }

  async function saveState() {
    if (!statePath) return
    try {
      const b64 = Buffer.from(JSON.stringify(state, null, 2)).toString('base64')
      const q = String(statePath).replace(/'/g, "''")
      const cmd = "[System.IO.File]::WriteAllText('" + q + "', [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('" + b64 + "')))"
      const r = await runPwsh(cmd)
      if (r.exitCode !== 0) console.error('[bicqa] saveState failed exit ' + r.exitCode + ' :: ' + r.stderr)
    } catch (e) {
      console.error('[bicqa] saveState failed: ' + String((e && e.message) || e))
    }
  }

  function rememberSession(conversationId, title) {
    if (!conversationId) return
    state.sessions[conversationId] = {
      title: title || (state.sessions[conversationId] && state.sessions[conversationId].title) || null,
      updatedAt: Date.now()
    }
    saveState()
  }

  // ---------- 异步任务（流式取回） ----------
  function touchTask(taskId, patch) {
    if (!state.tasks || typeof state.tasks !== 'object') state.tasks = {}
    const t = state.tasks[taskId] || { taskId }
    for (const k in patch) t[k] = patch[k]
    t.updatedAt = Date.now()
    state.tasks[taskId] = t
    saveState()
    return t
  }
  function getTask(taskId, conversationId) {
    if (!state.tasks) return null
    if (taskId && state.tasks[taskId]) return { id: taskId, task: state.tasks[taskId] }
    if (conversationId) {
      for (const id in state.tasks) {
        if (state.tasks[id] && state.tasks[id].conversationId === String(conversationId)) return { id, task: state.tasks[id] }
      }
    }
    return null
  }

  // ---------- curl execution ----------
  async function execCurl(args, opts) {
    opts = opts || {}
    const timeoutMs = opts.timeoutMs || (cfg && cfg.timeoutMs) || 120000
    const curlPath = (cfg && cfg.curlPath) || DEFAULT_CURL
    const argv = [curlPath, '-sS', '-L'].concat(args)
    if (opts.noBuffer) argv.push('-N')
    argv.push('--max-time', String(Math.max(30, Math.floor(timeoutMs / 1000))))
    const handle = subprocess.spawn({
      argv,
      cwd: cfgProcessPath ? dirOf(cfgProcessPath) : '.',
      stdio: {
        stdin: opts.stdin !== undefined ? { data: opts.stdin } : 'ignore',
        stdout: { maxBytes: opts.maxOutBytes || 134217728, spill: { maxBytes: 536870912 } },
        stderr: { maxBytes: 8388608 }
      },
      graceMs: 5000,
      signal: opts.signal
    })
    let outcome
    try {
      outcome = await handle.done
    } catch (e) {
      return { ok: false, error: 'spawn failed: ' + String((e && e.message) || e) }
    }
    const stdout = (handle.collected.stdout && handle.collected.stdout.readFrom(0).text) || ''
    const stderr = (handle.collected.stderr && handle.collected.stderr.readFrom(0).text) || ''
    return { ok: true, exitCode: outcome.exitCode, signal: outcome.signal, stdout, stderr }
  }

  function parseStatusSentinel(text) {
    const marker = '__BICQA_STATUS__'
    const idx = text.lastIndexOf('\n' + marker)
    if (idx >= 0) {
      const statusText = text.slice(idx + 1 + marker.length).trim()
      return { status: parseInt(statusText, 10) || 0, body: text.slice(0, idx) }
    }
    return { status: 0, body: text }
  }

  async function httpJson(method, path, bodyObj, opts) {
    opts = opts || {}
    if (!cfg || !cfg.apiKey) return { ok: false, code: 'CONFIG_MISSING', message: '请先配置 bicqa.config.json 中的 apiKey' }
    const url = (cfg.baseUrl || 'https://api.bic-qa.com') + path
    const args = ['-X', method, url,
      '-H', 'Authorization: Bearer ' + cfg.apiKey,
      '-H', 'Content-Type: application/json',
      '-H', 'Accept: application/json',
      '-H', 'Accept-Language: ' + (cfg.language || 'zh-CN'),
      '-w', '\n__BICQA_STATUS__%{http_code}']
    let stdin
    if (bodyObj !== undefined && bodyObj !== null) {
      stdin = JSON.stringify(bodyObj)
      args.push('--data-binary', '@-')
    }
    const res = await execCurl(args, { stdin, signal: opts.signal, timeoutMs: opts.timeoutMs })
    if (!res.ok) return { ok: false, code: 'HTTP_EXEC_FAILED', message: res.error }
    const parsed = parseStatusSentinel(res.stdout)
    let data = null
    try { data = JSON.parse(parsed.body) } catch (e) { data = null }
    if (res.exitCode !== 0) {
      return { ok: false, code: 'CURL_EXIT_' + res.exitCode, httpStatus: parsed.status, message: parsed.body || res.stderr || ('curl exit ' + res.exitCode) }
    }
    return { ok: true, httpStatus: parsed.status, data, raw: parsed.body }
  }

  function unwrap(res) {
    if (!res.ok) return res
    const d = res.data
    if (res.httpStatus >= 400 || (d && d.status === 'error')) {
      return { ok: false, httpStatus: res.httpStatus, code: (d && d.code) || ('HTTP_' + res.httpStatus), message: (d && d.message) || res.raw }
    }
    return { ok: true, value: d ? d.data : null }
  }

  // ---------- SSE chat ----------
  async function chatSSE(payload, opts) {
    opts = opts || {}
    if (!cfg || !cfg.apiKey) return { ok: false, code: 'CONFIG_MISSING', message: '请先配置 apiKey' }
    const url = (cfg.baseUrl || 'https://api.bic-qa.com') + '/open-api/v1/chat'
    const args = ['-X', 'POST', url,
      '-H', 'Authorization: Bearer ' + cfg.apiKey,
      '-H', 'Content-Type: application/json',
      '-H', 'Accept: text/event-stream',
      '-H', 'Cache-Control: no-cache',
      '-H', 'Accept-Language: ' + (cfg.language || 'zh-CN'),
      '--data-binary', '@-']
    const res = await execCurl(args, { stdin: JSON.stringify(payload), signal: opts.signal, timeoutMs: opts.timeoutMs, noBuffer: true })
    if (!res.ok) return { ok: false, code: 'HTTP_EXEC_FAILED', message: res.error }
    if (res.exitCode !== 0) {
      const parsed = parseStatusSentinel(res.stdout)
      let msg = parsed.body || res.stderr
      try { const j = JSON.parse(parsed.body); msg = (j.code || '') + ': ' + (j.message || '') } catch (e) { /* keep raw */ }
      return { ok: false, code: 'CURL_EXIT_' + res.exitCode, httpStatus: parsed.status, message: msg }
    }
    return parseSSE(res.stdout)
  }

  function parseSSE(text) {
    const answer = []
    let thinking = ''
    const files = []
    const contentChunks = []
    let error = null
    let done = false
    let usage = null
    let questionId = null
    let chatSessionId = null
    let chatTitle = null
    const chunks = text.split(/\r?\n\r?\n/)
    for (const chunk of chunks) {
      const dataLines = []
      for (const line of chunk.split(/\r?\n/)) {
        if (line.indexOf('data:') === 0) dataLines.push(line.slice(5).replace(/^ /, ''))
      }
      if (!dataLines.length) continue
      const data = dataLines.join('\n')
      let ev
      try { ev = JSON.parse(data) } catch (e) { continue }
      const t = ev.type
      if (t === 'meta') {
        if (ev.chatSessionId) chatSessionId = ev.chatSessionId
        if (ev.chatTitle) chatTitle = ev.chatTitle
      } else if (t === 'delta') {
        const d = ev.delta
        if (d && typeof d === 'object') {
          collectStrings(d, contentChunks)
          if (typeof d.content === 'string') answer.push(d.content)
          if (d.thinking && typeof d.thinking.text === 'string') thinking += d.thinking.text
        }
      } else if (t === 'file') {
        files.push({ filename: ev.filename || null, path: ev.file || null, toolUseId: ev.toolUseId || null })
      } else if (t === 'error') {
        error = { code: ev.errorCode || 'STREAM_ERROR', message: ev.content || '流式回答错误' }
      } else if (t === 'done') {
        done = true
        usage = ev.summary || null
        questionId = ev.questionId || null
        if (ev.totalTokens !== undefined) {
          if (!usage) usage = {}
          usage.total_tokens = ev.totalTokens
        }
      }
    }
    return { ok: true, answer: answer.join(''), thinking: thinking || null, files, done, error, usage, questionId, chatSessionId, chatTitle, contentChunks }
  }

  // 流式 SSE：逐行解析，delta 到达即回调（供异步任务持续累积答案，不阻塞调用方）
  async function chatSSEStream(payload, opts) {
    opts = opts || {}
    if (!cfg || !cfg.apiKey) throw new Error('请先配置 apiKey')
    const timeoutMs = opts.timeoutMs || (cfg && cfg.timeoutMs) || 300000
    const url = (cfg.baseUrl || 'https://api.bic-qa.com') + '/open-api/v1/chat'
    const args = ['-X', 'POST', url,
      '-H', 'Authorization: Bearer ' + cfg.apiKey,
      '-H', 'Content-Type: application/json',
      '-H', 'Accept: text/event-stream',
      '-H', 'Cache-Control: no-cache',
      '-H', 'Accept-Language: ' + (cfg.language || 'zh-CN'),
      '--max-time', String(Math.max(30, Math.floor(timeoutMs / 1000))),
      '--data-binary', '@-']
    return await new Promise((resolve, reject) => {
      let settled = false
      let handle
      try {
        handle = subprocess.spawn({
          argv: [(cfg && cfg.curlPath) || DEFAULT_CURL, '-sS', '-L', '-N'].concat(args),
          cwd: cfgProcessPath ? dirOf(cfgProcessPath) : '.',
          stdio: { stdin: { data: JSON.stringify(payload) }, stdout: 'pipe', stderr: 'pipe' },
          graceMs: 5000,
          signal: opts.signal
        })
      } catch (e) {
        return reject(new Error('spawn failed: ' + String((e && e.message) || e)))
      }
      let buf = ''
      let errTail = ''
      let sawDone = false
      let error = null
      let usage = null
      let questionId = null
      let chatSessionId = null
      let chatTitle = null
      const finish = (v) => {
        if (settled) return
        settled = true
        try { handle.stdin.end() } catch (e) {}
        try { handle.terminate() } catch (e) {}
        resolve(v)
      }
      const fail = (e) => {
        if (settled) return
        settled = true
        try { handle.stdin.end() } catch (e2) {}
        try { handle.terminate() } catch (e2) {}
        reject(e)
      }
      if (handle.stderr) handle.stderr.on('data', (d) => { errTail = (errTail + d.toString()).slice(-2000) })
      if (handle.stdout) handle.stdout.on('data', (d) => {
        buf += d.toString()
        let idx
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx); buf = buf.slice(idx + 1)
          const trimmed = line.trim()
          if (!trimmed.startsWith('data:')) continue
          const payloadLine = trimmed.slice(5).trim()
          if (!payloadLine) continue
          let ev
          try { ev = JSON.parse(payloadLine) } catch (e2) { continue }
          const t = ev.type
          if (t === 'meta') {
            if (ev.chatSessionId) chatSessionId = ev.chatSessionId
            if (ev.chatTitle) chatTitle = ev.chatTitle
          } else if (t === 'delta') {
            const d2 = ev.delta
            if (d2 && typeof d2 === 'object' && typeof d2.content === 'string' && d2.content && opts.onDelta) opts.onDelta(d2.content)
          } else if (t === 'file') {
            if (opts.onFile) opts.onFile({ filename: ev.filename || null, path: ev.file || null, toolUseId: ev.toolUseId || null })
          } else if (t === 'error') {
            error = { code: ev.errorCode || 'STREAM_ERROR', message: ev.content || '流式错误' }
          } else if (t === 'done') {
            sawDone = true
            usage = ev.summary || null
            questionId = ev.questionId || null
          }
        }
      })
      handle.done.then(() => {
        if (settled) return
        if (error) return fail(new Error(error.code + ': ' + error.message))
        finish({ sawDone, usage, questionId, chatSessionId, chatTitle })
      }).catch((e) => {
        if (!settled) fail(new Error(String((e && e.message) || e) + ' ' + errTail.slice(-300)))
      })
    })
  }

  // 后台任务：上传附件 → 流式聊天（delta 持续写入任务.answer）→ 完成后自动下载报告
  function startAskTask(taskId, spec) {
    const worker = (async () => {
      try {
        const conversationId = spec.conversationId
        const filePaths = spec.filePaths || []
        let batchId = null
        if (filePaths.length) {
          batchId = uuid()
          const ups = []
          for (const fp of filePaths) ups.push(uploadAttachment(batchId, String(fp), {}))
          const results = await Promise.all(ups)
          const failures = results.filter((r) => !r.ok)
          if (failures.length) throw new Error('附件上传失败: ' + failures.map((f) => f.message).join('; '))
        }
        const payload = { question: spec.question, conversationId }
        if (batchId) payload.batchId = batchId
        if (spec.model) payload.model = String(spec.model)
        const t = state.tasks[taskId] || touchTask(taskId, { conversationId })
        t.answer = t.answer || ''
        const res = await chatSSEStream(payload, {
          timeoutMs: cfg.timeoutMs || 300000,
          onDelta: (text) => { t.answer += text; t.updatedAt = Date.now() }
        })
        const out = {
          status: 'done',
          answer: t.answer || '',
          usage: res.usage || null,
          questionId: res.questionId || null,
          chatSessionId: res.chatSessionId || null,
          chatTitle: res.chatTitle || null
        }
        if (cfg.autoDownloadReports !== false && out.answer) {
          try {
            const paths = extractFilePaths([out.answer])
            if (paths.length) {
              const dir = await outputDirPath()
              await ensureDir(dir)
              const downloaded = []
              for (const p of paths) {
                const filename = p.split('/').pop() || ('report-' + downloaded.length)
                const local = joinPath(dir, filename)
                const dl = await httpDownload(conversationId, p, local, {})
                downloaded.push({ filename, remotePath: p, localPath: dl.ok ? local : null, error: dl.ok ? null : dl.message })
              }
              out.files = downloaded
            }
          } catch (e) { /* 下载失败不影响回答返回 */ }
        }
        touchTask(taskId, out)
      } catch (e) {
        touchTask(taskId, { status: 'error', error: String((e && e.message) || e) })
      }
    })()
    return worker
  }

  // ---------- file path extraction (per doc 6.5) ----------
  const FILE_PATH_PATTERN = /(?:^|[\s\\`"'(<\[\]{:：])((?:\/root\/\.bic\/web\/chats|\/data\/bic-qa\/deploy\/data\/qa\/bic\/web\/chats)\/[^\s\\`"'<>()\[\]，。；：！？]+?\.(?:html?|pdf|xlsx?|csv|docx?|zip|txt|log|sql|md))(?=$|[\s\\`"'<>()\[\]{}，。；：！？）】])/giu
  const VARIABLE_PATTERN = /(?:^|\\+n|\s|\\*")([A-Za-z_][A-Za-z0-9_]*)=\\*"([^"\\]+)\\*"/g
  const TEMPLATE_VAR_PATTERN = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g

  function extractFilePaths(contentChunks) {
    const out = []
    const seen = {}
    for (const c of contentChunks) {
      const variables = {}
      let m
      VARIABLE_PATTERN.lastIndex = 0
      while ((m = VARIABLE_PATTERN.exec(c)) !== null) variables[m[1]] = m[2]
      FILE_PATH_PATTERN.lastIndex = 0
      while ((m = FILE_PATH_PATTERN.exec(c)) !== null) {
        let p = m[1]
        let missing = false
        p = p.replace(TEMPLATE_VAR_PATTERN, (_, name) => {
          if (!(name in variables)) { missing = true; return _ }
          return variables[name]
        })
        if (missing || seen[p]) continue
        seen[p] = true
        out.push(p)
      }
    }
    return out
  }

  // ---------- upload / download ----------
  async function outputDirPath() {
    const dir = (cfg && cfg.outputDir) || 'bicqa-reports'
    const base = cfgProcessPath ? dirOf(cfgProcessPath) : '.'
    try {
      const t = await fsSvc.resolve(dir, { cwd: base })
      return fsSvc.processPath(t)
    } catch (e) {
      return joinPath(base, dir)
    }
  }

  async function uploadAttachment(batchId, filePathArg, opts) {
    opts = opts || {}
    if (!cfg || !cfg.apiKey) return { ok: false, code: 'CONFIG_MISSING', message: '请先配置 apiKey' }
    let target
    try { target = await fsSvc.resolve(String(filePathArg)) } catch (e) { return { ok: false, code: 'FILE_NOT_FOUND', message: '无法解析文件路径: ' + filePathArg } }
    const abs = fsSvc.processPath(target)
    const st = await fsSvc.stat(target)
    if (!st) return { ok: false, code: 'FILE_NOT_FOUND', message: '文件不存在: ' + abs }
    const maxBytes = (cfg.maxUploadBytes || 20971520)
    if (st.size !== undefined && st.size > maxBytes) {
      return { ok: false, code: 'FILE_TOO_LARGE', message: '文件超过上传上限 ' + maxBytes + ' 字节: ' + abs + ' (当前 ' + st.size + ')' }
    }
    const name = String(filePathArg).split(/[\\/]/).pop() || 'file'
    const url = (cfg.baseUrl || 'https://api.bic-qa.com') + '/open-api/v1/chat/attachments'
    const args = ['-X', 'POST', url,
      '-H', 'Authorization: Bearer ' + cfg.apiKey,
      '-H', 'Accept-Language: ' + (cfg.language || 'zh-CN'),
      '-F', 'batchId=' + batchId,
      '-F', 'file=@' + abs + ';filename=' + name,
      '-w', '\n__BICQA_STATUS__%{http_code}']
    const res = await execCurl(args, { signal: opts.signal, timeoutMs: opts.timeoutMs || 180000 })
    if (!res.ok) return { ok: false, code: 'HTTP_EXEC_FAILED', message: res.error }
    const parsed = parseStatusSentinel(res.stdout)
    let data = null
    try { data = JSON.parse(parsed.body) } catch (e) { data = null }
    if (res.exitCode !== 0 || parsed.status >= 400 || (data && data.status === 'error')) {
      return { ok: false, code: (data && data.code) || ('HTTP_' + parsed.status), message: (data && data.message) || parsed.body || res.stderr }
    }
    return { ok: true, value: data.data }
  }

  async function httpDownload(conversationId, file, outPath, opts) {
    opts = opts || {}
    if (!cfg || !cfg.apiKey) return { ok: false, code: 'CONFIG_MISSING', message: '请先配置 apiKey' }
    const url = (cfg.baseUrl || 'https://api.bic-qa.com') + '/open-api/v1/files/download'
    const args = ['-X', 'POST', url,
      '-H', 'Authorization: Bearer ' + cfg.apiKey,
      '-H', 'Content-Type: application/json',
      '-H', 'Accept: application/octet-stream',
      '-H', 'Accept-Language: ' + (cfg.language || 'zh-CN'),
      '--data-binary', '@-',
      '-o', outPath,
      '-w', '\n__BICQA_STATUS__%{http_code}']
    const res = await execCurl(args, { stdin: JSON.stringify({ conversationId, file }), signal: opts.signal, timeoutMs: opts.timeoutMs || 180000 })
    if (!res.ok) return { ok: false, code: 'HTTP_EXEC_FAILED', message: res.error }
    if (res.exitCode !== 0) {
      return { ok: false, code: 'CURL_EXIT_' + res.exitCode, message: res.stderr || res.stdout }
    }
    const parsed = parseStatusSentinel(res.stdout)
    if (parsed.status >= 400) {
      let msg = res.stderr || parsed.body
      try { const j = JSON.parse(parsed.body); msg = (j.code || '') + ': ' + (j.message || '') } catch (e) { /* keep */ }
      return { ok: false, httpStatus: parsed.status, code: 'DOWNLOAD_FAILED', message: msg }
    }
    return { ok: true, path: outPath }
  }

  // ---------- main ask ----------
  async function runAsk(args, signal) {
    await loadConfig()
    if (!cfg || !cfg.apiKey) return { ok: false, code: 'CONFIG_MISSING', message: '请先在 bicqa.config.json 填入 apiKey，然后调用 bicqa_reload_config' }
    const question = String(args.question || '').trim()
    if (!question) return { ok: false, code: 'PARAM_INVALID', message: 'question 不能为空' }
    let conversationId = args.conversationId || null
    const title = args.title || question.slice(0, 40)
    if (!conversationId) {
      const cs = await httpJson('POST', '/open-api/v1/session/create', { title }, { signal })
      const uw = unwrap(cs)
      if (!uw.ok) return { ok: false, code: uw.code, message: '创建会话失败: ' + uw.message }
      conversationId = uw.value && uw.value.conversationId
    }
    rememberSession(conversationId, title)
    const filePaths = Array.isArray(args.filePaths) ? args.filePaths.filter(Boolean) : []
    // 异步模式（默认）：立即返回 taskId，后台流式累积，用 bicqa_fetch 逐步取回
    if (args.async !== false) {
      const taskId = 'bicqa-' + uuid().slice(0, 8)
      touchTask(taskId, { conversationId, question, status: 'running', answer: '' })
      startAskTask(taskId, { conversationId, question, filePaths, model: args.model })
      return {
        ok: true, async: true, taskId, conversationId, status: 'running',
        message: '已异步发起，回答会流式生成。用 bicqa_fetch(taskId="' + taskId + '") 逐步取回（每次返回当前已生成的内容），或用 bicqa_fetch(conversationId="' + conversationId + '") 兜底。'
      }
    }
    let batchId = null
    if (filePaths.length) {
      batchId = uuid()
      const ups = []
      for (const fp of filePaths) ups.push(uploadAttachment(batchId, String(fp), { signal }))
      const results = await Promise.all(ups)
      const failures = results.filter((r) => !r.ok)
      if (failures.length) {
        return {
          ok: false, code: 'UPLOAD_FAILED', message: '附件上传失败: ' + failures.map((f) => f.message).join('; '),
          detail: results.map((r) => r.ok ? { ok: true, name: (r.value && r.value.name) || null } : { ok: false, message: r.message })
        }
      }
    }
    const payload = { question, conversationId }
    if (batchId) payload.batchId = batchId
    if (args.model) payload.model = String(args.model)
    const chat = await chatSSE(payload, { signal, timeoutMs: cfg.timeoutMs })
    if (!chat.ok) return chat
    if (chat.error) {
      return { ok: false, code: chat.error.code, message: chat.error.message, conversationId, partialAnswer: chat.answer }
    }
    const out = { ok: true, conversationId, answer: chat.answer, thinking: chat.thinking, questionId: chat.questionId, usage: chat.usage }
    if (cfg.autoDownloadReports !== false && chat.contentChunks.length) {
      const paths = extractFilePaths(chat.contentChunks)
      if (paths.length) {
        const dir = await outputDirPath()
        await ensureDir(dir)
        const downloaded = []
        for (const p of paths) {
          const filename = p.split('/').pop() || ('report-' + downloaded.length)
          const local = joinPath(dir, filename)
          const dl = await httpDownload(conversationId, p, local, { signal })
          downloaded.push({ filename, remotePath: p, localPath: dl.ok ? local : null, error: dl.ok ? null : dl.message })
        }
        out.files = downloaded
      }
    }
    return out
  }

  // ---------- tool definitions ----------
  const outDef = {
    schema: {},
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }]
  }

  const defs = [
    {
      name: 'bicqa_status',
      description: '查看 BIC-QA 插件配置与会话状态（API Key 已脱敏），不联网。用于检查配置是否正确加载。',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      output: outDef,
      timeoutMs: 15000,
      async execute() {
        await loadConfig()
        const sessions = Object.keys(state.sessions).slice(-20).map((k) => ({ conversationId: k, title: state.sessions[k].title || null, updatedAt: state.sessions[k].updatedAt || null }))
        return {
          ok: true,
          configured: !!(cfg && cfg.apiKey),
          config: cfg ? {
            apiKey: maskKey(cfg.apiKey), baseUrl: cfg.baseUrl || 'https://api.bic-qa.com',
            language: cfg.language || 'zh-CN', timeoutMs: cfg.timeoutMs || 300000,
            outputDir: cfg.outputDir || 'bicqa-reports', curlPath: (cfg.curlPath || DEFAULT_CURL)
          } : null,
          configPath: cfgProcessPath || null,
          statePath: statePath || null,
          settingsNamespace: settingsScope ? 'bicqa（可在 DSH 设置界面配置）' : null,
          apiKeySource: settingsKeyApplied ? 'settings（设置界面，优先）' : 'file（bicqa.config.json）',
          rememberedSessions: sessions,
          runningTasks: Object.keys(state.tasks || {}).filter((k) => (state.tasks[k] || {}).status === 'running').map((k) => ({ taskId: k, conversationId: state.tasks[k].conversationId || null, chars: ((state.tasks[k].answer || '')).length, updatedAt: state.tasks[k].updatedAt || null })),
          tools: ['bicqa_status', 'bicqa_ping', 'bicqa_ask', 'bicqa_fetch', 'bicqa_create_session', 'bicqa_upload_attachment', 'bicqa_delete_attachment', 'bicqa_download_file', 'bicqa_stop_session', 'bicqa_session_detail', 'bicqa_rename_session', 'bicqa_list_sessions', 'bicqa_reload_config']
        }
      }
    },
    {
      name: 'bicqa_ping',
      description: 'BIC-QA 连通性与鉴权自检：调用会话列表接口验证 API Key 是否有效、网络是否可达。',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      output: outDef,
      timeoutMs: 60000,
      async execute(_args, exec) {
        await loadConfig()
        if (!cfg || !cfg.apiKey) return { ok: false, code: 'CONFIG_MISSING', message: '请先配置 apiKey' }
        const res = await httpJson('POST', '/open-api/v1/sessions', {}, { signal: exec.signal })
        const uw = unwrap(res)
        return {
          ok: uw.ok,
          httpStatus: res.httpStatus || null,
          code: uw.code || null,
          message: uw.ok ? '连通正常，鉴权通过（会话总数 ' + ((uw.value && uw.value.total) || 0) + '）' : uw.message,
          baseUrl: cfg.baseUrl || 'https://api.bic-qa.com',
          curlPath: (cfg.curlPath || DEFAULT_CURL)
        }
      }
    },
    {
      name: 'bicqa_ask',
      description: 'BIC-QA 主入口：数据库知识问答 / AWR 报告分析 / 日志与慢 SQL 分析。自动创建会话（可传入 conversationId 续聊）、自动上传 filePaths 中的文件（同一批次）、SSE 流式获取回答，并按文档规则自动下载 BIC-QA 生成的分析报告到本地 outputDir。默认 async=true：立即返回 taskId，回答在后台流式生成，用 bicqa_fetch(taskId) 逐步取回（每次拿到当前已生成内容，避免长时间阻塞）；async=false 则阻塞等待完整回答。',
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
        question: { type: 'string', description: '问题或分析指令，如 "请分析这份 AWR 报告的风险"（最大 5000 字符）' },
        conversationId: { type: 'string', description: '已有会话 ID；省略则自动创建新会话' },
        title: { type: 'string', description: '新会话标题；默认取问题前 40 字' },
        filePaths: { type: 'array', description: '要上传分析的本地文件路径列表（AWR HTML、日志、SQL、CSV 等，单文件 ≤20MB）' },
        model: { type: 'string', description: '可选的上游模型标识；省略用平台默认模型' },
        async: { type: 'boolean', description: '异步发起（默认 true）：立即返回 taskId，用 bicqa_fetch 逐步取回流式结果；false 则阻塞等待完整回答' }
        },
        required: ['question']
      },
      output: outDef,
      timeoutMs: 600000,
      async execute(args, exec) {
        return runAsk(args, exec.signal)
      }
    },
    {
      name: 'bicqa_fetch',
      description: '取回 bicqa_ask(async=true) 异步任务的流式结果：每次调用返回截至当前已生成的内容。status=running 表示仍在生成（返回 partialAnswer，可稍后再取）；done 表示完成（返回完整 answer，报告已自动下载到 outputDir，files 列出）；error 返回失败原因。taskId 或 conversationId 二选一。',
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          taskId: { type: 'string', description: '异步任务 ID（bicqa_ask 返回的 taskId）' },
          conversationId: { type: 'string', description: 'BIC-QA 会话 ID（taskId 不可用时的兜底，如插件重启后）' }
        }
      },
      output: outDef,
      timeoutMs: 30000,
      async execute(args, exec) {
        await loadConfig()
        await readState()
        const found = getTask(String(args.taskId || ''), args.conversationId ? String(args.conversationId) : null)
        if (!found) {
          return { ok: false, code: 'TASK_NOT_FOUND', message: '未找到任务（taskId=' + String(args.taskId || '-') + ', conversationId=' + String(args.conversationId || '-') + '）。若插件已重启，可用 bicqa_list_sessions / bicqa_session_detail 找回会话。' }
        }
        const t = found.task
        const base = { ok: true, taskId: found.id, conversationId: t.conversationId || null, updatedAt: t.updatedAt || null }
        if (t.status === 'done') {
          return Object.assign({}, base, { status: 'done', answer: t.answer || '', files: t.files || [], usage: t.usage || null, questionId: t.questionId || null })
        }
        if (t.status === 'error') {
          return Object.assign({}, base, { ok: false, code: 'TASK_ERROR', status: 'error', message: t.error || '未知错误' })
        }
        const partial = t.answer || ''
        return Object.assign({}, base, {
          status: 'running',
          partialAnswer: partial,
          chars: partial.length,
          message: partial ? '正在生成（已 ' + partial.length + ' 字），可稍后再取。' : '正在生成…（暂无内容，可稍后再取）'
        })
      }
    },
    {
      name: 'bicqa_create_session',
      description: '显式创建 BIC-QA 会话，返回 conversationId。一般无需手动调用，bicqa_ask 会自动创建。',
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
        title: { type: 'string', description: '会话初始标题' }
        },
        required: ['title']
      },
      output: outDef,
      timeoutMs: 60000,
      async execute(args, exec) {
        await loadConfig()
        if (!cfg || !cfg.apiKey) return { ok: false, code: 'CONFIG_MISSING', message: '请先配置 apiKey' }
        const res = await httpJson('POST', '/open-api/v1/session/create', { title: String(args.title || '') }, { signal: exec.signal })
        const uw = unwrap(res)
        if (uw.ok && uw.value && uw.value.conversationId) rememberSession(uw.value.conversationId, uw.value.chatTitle)
        return uw.ok ? { ok: true, conversationId: uw.value.conversationId, chatTitle: uw.value.chatTitle || null } : { ok: false, code: uw.code, message: uw.message }
      }
    },
    {
      name: 'bicqa_upload_attachment',
      description: '低层接口：向指定 batchId 批次上传一个附件（multipart/form-data）。同一轮多个文件复用同一 batchId；batchId 需为标准 UUID，可用 bicqa_ask 自动处理，一般无需手动调用。',
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
        batchId: { type: 'string', description: '批次 UUID，同一轮附件复用同一个' },
        filePath: { type: 'string', description: '本地文件路径' }
        },
        required: ['batchId', 'filePath']
      },
      output: outDef,
      timeoutMs: 180000,
      async execute(args, exec) {
        await loadConfig()
        const r = await uploadAttachment(String(args.batchId), String(args.filePath), { signal: exec.signal })
        if (!r.ok) return { ok: false, code: r.code, message: r.message }
        const v = r.value || {}
        return { ok: true, batchId: v.batchId || null, attachmentId: v.attachmentId || null, name: v.name || null, size: v.size || null, mime: v.mime || null, type: v.type || null, status: v.status || null }
      }
    },
    {
      name: 'bicqa_delete_attachment',
      description: '删除未发送的附件（幂等）。',
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
        attachmentId: { type: 'string', description: '上传返回的 attachmentId' }
        },
        required: ['attachmentId']
      },
      output: outDef,
      timeoutMs: 60000,
      async execute(args, exec) {
        await loadConfig()
        if (!cfg || !cfg.apiKey) return { ok: false, code: 'CONFIG_MISSING', message: '请先配置 apiKey' }
        const res = await httpJson('DELETE', '/open-api/v1/chat/attachments/' + encodeURIComponent(String(args.attachmentId)), null, { signal: exec.signal })
        const uw = unwrap(res)
        return uw.ok ? { ok: true } : { ok: false, code: uw.code, message: uw.message }
      }
    },
    {
      name: 'bicqa_download_file',
      description: '下载会话中 BIC-QA 生成的文件到本地。file 参数必须是从回答内容中按规则提取的完整文件路径（见 bicqa_session_detail 的 extractedFiles）。',
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
        conversationId: { type: 'string', description: '生成该文件的会话 ID' },
        file: { type: 'string', description: '完整文件路径标识（非文件名）' },
        outPath: { type: 'string', description: '保存路径；默认保存到 outputDir' }
        },
        required: ['conversationId', 'file']
      },
      output: outDef,
      timeoutMs: 180000,
      async execute(args, exec) {
        await loadConfig()
        if (!cfg || !cfg.apiKey) return { ok: false, code: 'CONFIG_MISSING', message: '请先配置 apiKey' }
        let outPath = args.outPath
        if (!outPath) {
          const dir = await outputDirPath()
          await ensureDir(dir)
          outPath = joinPath(dir, String(args.file).split('/').pop() || 'file')
        }
        const r = await httpDownload(String(args.conversationId), String(args.file), outPath, { signal: exec.signal })
        return r.ok ? { ok: true, localPath: outPath } : { ok: false, code: r.code, message: r.message }
      }
    },
    {
      name: 'bicqa_stop_session',
      description: '停止正在进行的远端 BIC-QA 回答（用户取消时使用）。',
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
        conversationId: { type: 'string' },
        reason: { type: 'string', enum: ['user-cancel', 'interrupt'], description: '停止原因，默认 user-cancel' }
        },
        required: ['conversationId']
      },
      output: outDef,
      timeoutMs: 60000,
      async execute(args, exec) {
        await loadConfig()
        if (!cfg || !cfg.apiKey) return { ok: false, code: 'CONFIG_MISSING', message: '请先配置 apiKey' }
        const body = { conversationId: String(args.conversationId) }
        if (args.reason) body.reason = String(args.reason)
        const res = await httpJson('POST', '/open-api/v1/session/stop', body, { signal: exec.signal })
        const uw = unwrap(res)
        return uw.ok ? { ok: true } : { ok: false, code: uw.code, message: uw.message }
      }
    },
    {
      name: 'bicqa_session_detail',
      description: '查询会话历史消息与文件元数据；extractedFiles 列出从内容中按官方正则提取的可下载文件路径（下载需用 bicqa_download_file）。downloadFiles=true 时顺带下载全部提取文件到本地。',
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
        conversationId: { type: 'string' },
        downloadFiles: { type: 'boolean', description: '是否顺带下载提取到的文件，默认 false' }
        },
        required: ['conversationId']
      },
      output: outDef,
      timeoutMs: 120000,
      async execute(args, exec) {
        await loadConfig()
        if (!cfg || !cfg.apiKey) return { ok: false, code: 'CONFIG_MISSING', message: '请先配置 apiKey' }
        const res = await httpJson('GET', '/open-api/v1/session/' + encodeURIComponent(String(args.conversationId)), null, { signal: exec.signal })
        const uw = unwrap(res)
        if (!uw.ok) return { ok: false, code: uw.code, message: uw.message }
        const v = uw.value || {}
        const chunks = []
        const messages = (v.messages || []).map((m) => {
          const row = { role: m.role || null, content: (m.content || '').slice(0, 50000), model: m.model || null, createdAt: m.createdAt || null }
          if (m.usage) row.usage = m.usage
          if (m.attachments && m.attachments.length) {
            row.attachments = m.attachments.map((a) => ({ name: a.name || null, size: a.size || null, type: a.type || null, truncated: a.truncated || null }))
            for (const a of m.attachments) if (typeof a.content === 'string' && a.content) chunks.push(a.content)
          }
          if (typeof m.content === 'string' && m.content) chunks.push(m.content)
          return row
        })
        const extractedFiles = extractFilePaths(chunks)
        const files = (v.files || []).map((f) => ({ createdAtMs: f.created_at_ms || null, file: f.file || null, filename: f.filename || null, toolUseId: f.tool_use_id || null }))
        const out = { ok: true, title: v.title || null, sessionId: v.session_id || null, runtimeSessionId: v.runtime_session_id || null, messageCount: messages.length, files, extractedFiles, messages }
        if (args.downloadFiles && extractedFiles.length) {
          const dir = await outputDirPath()
          await ensureDir(dir)
          const downloaded = []
          for (const p of extractedFiles) {
            const local = joinPath(dir, p.split('/').pop() || 'file')
            const dl = await httpDownload(String(args.conversationId), p, local, { signal: exec.signal })
            downloaded.push({ filename: p.split('/').pop() || null, remotePath: p, localPath: dl.ok ? local : null, error: dl.ok ? null : dl.message })
          }
          out.downloaded = downloaded
        }
        return out
      }
    },
    {
      name: 'bicqa_rename_session',
      description: '重命名 BIC-QA 会话。',
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
        conversationId: { type: 'string' },
        title: { type: 'string', description: '新标题' }
        },
        required: ['conversationId', 'title']
      },
      output: outDef,
      timeoutMs: 60000,
      async execute(args, exec) {
        await loadConfig()
        if (!cfg || !cfg.apiKey) return { ok: false, code: 'CONFIG_MISSING', message: '请先配置 apiKey' }
        const res = await httpJson('POST', '/open-api/v1/session/rename', { conversationId: String(args.conversationId), title: String(args.title) }, { signal: exec.signal })
        const uw = unwrap(res)
        if (uw.ok) rememberSession(String(args.conversationId), String(args.title))
        return uw.ok ? { ok: true } : { ok: false, code: uw.code, message: uw.message }
      }
    },
    {
      name: 'bicqa_list_sessions',
      description: '分页查询 BIC-QA 会话列表（可模糊匹配标题），用于找回 conversationId 以便续聊。',
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
        chatTitle: { type: 'string', description: '标题模糊匹配' },
        page: { type: 'integer', description: '页码，默认 1' },
        pageSize: { type: 'integer', description: '每页条数，默认 10，最大 100' }
        }
      },
      output: outDef,
      timeoutMs: 60000,
      async execute(args, exec) {
        await loadConfig()
        if (!cfg || !cfg.apiKey) return { ok: false, code: 'CONFIG_MISSING', message: '请先配置 apiKey' }
        const body = {}
        if (args.chatTitle) body.chatTitle = String(args.chatTitle)
        if (args.page !== undefined) body.page = Math.max(1, args.page)
        if (args.pageSize !== undefined) body.pageSize = Math.min(100, Math.max(1, args.pageSize))
        const res = await httpJson('POST', '/open-api/v1/sessions', body, { signal: exec.signal })
        const uw = unwrap(res)
        if (!uw.ok) return { ok: false, code: uw.code, message: uw.message }
        const v = uw.value || {}
        return {
          ok: true, total: v.total || 0, pageNum: v.pageNum || null, pageSize: v.pageSize || null, pages: v.pages || null,
          sessions: (v.list || []).map((s) => ({ conversationId: s.conversationId || null, chatTitle: s.chatTitle || null, updatedAt: s.updatedAt || null, isTop: s.isTop || null, source: s.source || null, userEmail: s.userEmail || null }))
        }
      }
    },
    {
      name: 'bicqa_reload_config',
      description: '重新加载 bicqa.config.json（修改 API Key 或参数后调用，或插件运行后首次使用前调用）。',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      output: outDef,
      timeoutMs: 15000,
      async execute() {
        await loadConfig()
        await readState()
        return { ok: true, configured: !!(cfg && cfg.apiKey), configPath: cfgProcessPath || null, apiKey: maskKey(cfg && cfg.apiKey), message: cfg ? '配置已加载' : '未找到有效配置：请在 ' + (cfgProcessPath || 'bicqa.config.json') + ' 填入 apiKey' }
      }
    }
  ]

  // ---------- register ----------
  const disposers = []
  const regResults = []
  for (const d of defs) {
    try {
      const normalized = defineToolLocal(d)
      const disp = ctx.tools.register(normalized)
      if (typeof disp === 'function') disposers.push(disp)
      regResults.push({ name: d.name, ok: true })
    } catch (e) {
      const msg = String((e && e.message) || e)
      regResults.push({ name: d.name, ok: false, error: msg })
      console.error('[bicqa] register tool failed: ' + d.name + ' :: ' + msg)
    }
  }
  writeApplyDiag({
    at: new Date().toISOString(),
    earlyReturn: false,
    subprocess: !!ctx.get('subprocess'),
    fs: !!ctx.get('fs'),
    tools: !!ctx.get('tools'),
    toolsProps: ctx.get('tools') ? Object.keys(ctx.get('tools')).slice(0, 20) : null,
    ctxToolsRegister: typeof (ctx.tools || {}).register,
    ctxToolsKeys: ctx.tools ? Object.keys(ctx.tools).slice(0, 20) : null,
    regResults,
    settings: { schemaLoaded: !!Schema, registerError: settingsErr, registered: !!settingsScope }
  })

  loadConfig()
  readState()

  return () => {
    for (const d of disposers) {
      try { d() } catch (e) { /* ignore */ }
    }
  }
}
