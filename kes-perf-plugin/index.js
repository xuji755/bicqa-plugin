// KES 性能分析插件（@dbaiops/kes-perf-plugin）
// DSH / Cordis 静态插件包：KES KWR 报告生成 + BIC-QA 深度分析（异步取回官方 HTML 分析报告）。
// 用法（agent preset 或 host 组成中一行引用）：
//   - id: kes-perf
//     name: '@dbaiops/kes-perf-plugin'   （npm 安装）或 'file:///abs/path/kes-perf-plugin/index.js'（本地）
// 配置（优先级：插件行 config > bicqa.config.json > 环境变量 > 默认值）：
//   必填: apiKey（BIC-QA 密钥）、kes.dbUrl（KES 连接串，需读写权限）
//   可选: kes.mcpServerJs / kes.driverNodePath / kes.topn / outputDir / curlPath / baseUrl
//   环境变量: KES_NODE_EXE / KES_DRIVER_NODE_PATH / KES_DRIVER_NAME
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const _require = createRequire(import.meta.url)
const PLUGIN_DIR = fileURLToPath(new URL('.', import.meta.url))
function writeApplyDiag(obj) {
  try {
    _require('node:fs').writeFileSync(new URL('./apply-diag.json', import.meta.url), JSON.stringify(obj, null, 2), 'utf8')
  } catch (e) { /* ignore */ }
}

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

export const name = 'kes-perf-plugin'
export const inject = ['subprocess', 'fs', 'timer', 'tools']

export function apply(ctx, pluginConfig) {
  const subprocess = ctx.get('subprocess')
  const fsSvc = ctx.get('fs')
  const timerSvc = ctx.get('timer')
  if (!subprocess || !fsSvc) {
    console.error('[kes-perf] missing subprocess/fs service')
    writeApplyDiag({ at: new Date().toISOString(), earlyReturn: true, subprocess: !!subprocess, fs: !!fsSvc, timer: !!ctx.get('timer'), tools: !!ctx.get('tools') })
    return
  }

  let cfg = null
  let cfgProcessPath = null
  let latest = null
  const tasks = {}
  const pluginCfg = (pluginConfig && typeof pluginConfig === 'object') ? pluginConfig : {}
  const NODE_EXE = process.env.KES_NODE_EXE || 'node'
  const KES_DRIVER_NAME = process.env.KES_DRIVER_NAME || 'kb'
  // kb 驱动 node_modules 目录（含 kb 包）：优先插件行 config → 配置文件 → 环境变量 → 插件目录相对默认
  function driverNodePath() {
    const fromCfg = (cfg && cfg.kes && cfg.kes.driverNodePath) || (pluginCfg.kes && pluginCfg.kes.driverNodePath)
    if (fromCfg) return String(fromCfg)
    if (process.env.KES_DRIVER_NODE_PATH) return process.env.KES_DRIVER_NODE_PATH
    return PLUGIN_DIR + '..\\driver\\nodejs\\node_modules'
  }
  const PWSH_CANDIDATES = ['powershell.exe', 'pwsh', 'C:\\Program Files\\PowerShell\\7\\pwsh.exe']
  let pwshPath = null
  const KWR_PROMPT = '请对这份 KingbaseES KWR 报告（HTML 附件）做全面分析：1) 实例总体健康状况与风险等级 2) 负载画像（Load Profile）要点 3) Top 等待事件与 Top SQL 4) 发现的问题与优化建议，请按 AWR 分析报告风格输出。'
  const PERF_PROMPT = '请基于这份 KingbaseES V9 关键性能指标数据（LOAD PROFILE / 命中率 / TIME MODEL / 等待事件 / Top SQL，见附件）做诊断分析：1) 实例健康度与风险等级 2) 负载画像解读 3) 需要关注的等待事件与 SQL 4) 优化建议，请按 AWR 分析报告风格输出。'

  function dirOf(p) {
    const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
    return i >= 0 ? p.slice(0, i) : '.'
  }
  function joinPath(dir, name) {
    return dir.replace(/[\\/]$/, '') + '\\' + name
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
  function ts() {
    const d = new Date()
    const p = (n) => String(n).padStart(2, '0')
    return String(d.getFullYear()) + p(d.getMonth() + 1) + p(d.getDate()) + 'T' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds())
  }

  function cleanAnalysis(text) {
    let s = String(text || '').trim()
    if (!s) return s
    const idx = s.lastIndexOf('\n# ')
    if (idx > 0) { s = s.slice(idx + 1).trim(); return s }
    const m = s.match(/^# /)
    if (m) return s
    const any = s.indexOf('# ')
    if (any > 0) return s.slice(any).trim()
    return s
  }
  function escHtml(s) {
    return String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  }
  function inlineMd(s) {
    let t = escHtml(s)
    t = t.replace(/`([^`]+)`/g, '<code>$1</code>')
    t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    t = t.replace(/\*([^*]+)\*/g, '<em>$1</em>')
    return t
  }
  function mdToHtml(md) {
    const lines = String(md || '').split(/\r?\n/)
    const out = []
    let tableBuf = []
    let inCode = false
    let codeBuf = []
    const flushTable = () => {
      if (!tableBuf.length) return
      let h = '<table>'
      tableBuf.forEach((cells, i) => {
        const tag = i === 0 ? 'th' : 'td'
        h += '<tr>' + cells.map((c) => '<' + tag + '>' + c + '</' + tag + '>').join('') + '</tr>'
      })
      out.push(h + '</table>')
      tableBuf = []
    }
    for (const raw of lines) {
      const line = raw.trimEnd()
      if (/^```/.test(line)) {
        if (inCode) { out.push('<pre><code>' + codeBuf.join('\n') + '</code></pre>'); codeBuf = []; inCode = false }
        else inCode = true
        continue
      }
      if (inCode) { codeBuf.push(escHtml(line)); continue }
      if (/^\|/.test(line)) {
        const cells = line.split('|').slice(1, -1).map((c) => inlineMd(c.trim()))
        if (cells.length && cells.every((c) => /^:?-{2,}:?$/.test(String(c).replace(/&[^;]+;/g, '-')))) continue
        tableBuf.push(cells)
        continue
      }
      flushTable()
      const h = line.match(/^(#{1,6})\s+(.*)$/)
      if (h) { out.push('<h' + h[1].length + '>' + inlineMd(h[2]) + '</h' + h[1].length + '>'); continue }
      if (/^>\s?/.test(line)) { out.push('<blockquote>' + inlineMd(line.replace(/^>\s?/, '')) + '</blockquote>'); continue }
      if (/^[-*]\s+/.test(line)) { out.push('<li>' + inlineMd(line.replace(/^[-*]\s+/, '')) + '</li>'); continue }
      if (/^\d+\.\s+/.test(line)) { out.push('<li>' + inlineMd(line.replace(/^\d+\.\s+/, '')) + '</li>'); continue }
      if (/^---+\s*$/.test(line)) { out.push('<hr>'); continue }
      if (!line.trim()) { out.push(''); continue }
      out.push('<p>' + inlineMd(line) + '</p>')
    }
    if (inCode) out.push('<pre><code>' + codeBuf.join('\n') + '</code></pre>')
    flushTable()
    return out.join('\n')
  }
  function renderAnalysisHtml(title, body) {
    const t = escHtml(title || 'KES 性能分析报告')
    const b = mdToHtml(body || '')
    return '<!DOCTYPE html>\n<html lang="zh-CN"><head><meta charset="utf-8"><title>' + t + '</title><style>body{font-family:"Microsoft YaHei","PingFang SC",sans-serif;margin:28px auto;max-width:980px;line-height:1.7;color:#24292f;background:#fff;padding:0 20px}h1{font-size:24px;border-bottom:2px solid #0969da;padding-bottom:8px}h2{font-size:19px;border-bottom:1px solid #d0d7de;padding-bottom:4px;margin-top:26px}h3{font-size:16px;margin-top:18px}h4{font-size:14px;margin-top:14px}table{border-collapse:collapse;margin:10px 0;width:100%}td,th{border:1px solid #d0d7de;padding:6px 10px;font-size:14px}th{background:#f6f8fa}code{background:#f0f1f3;padding:1px 5px;border-radius:4px;font-size:13px}pre{background:#f6f8fa;border:1px solid #d0d7de;border-radius:6px;padding:12px;overflow:auto;font-size:13px}blockquote{border-left:3px solid #d0d7de;color:#57606a;margin:10px 0;padding:2px 12px}li{margin:2px 0}hr{border:none;border-top:1px solid #d0d7de;margin:18px 0}</style></head><body>' + b + '</body></html>'
  }

  // BIC-QA 官方文档约定的报告文件路径正则（含 out/ 子目录的分析报告）
  const FILE_PATH_PATTERN = /(?:^|[\s\\`"'(<\[\]{:：])((?:\/root\/\.bic\/web\/chats|\/data\/bic-qa\/deploy\/data\/qa\/bic\/web\/chats)\/[^\s\\`"'<>()\[\]，。；：！？]+?\.(?:html?|pdf|xlsx?|csv|docx?|zip|txt|log|sql|md))(?=$|[\s\\`"'<>()\[\]{}，。；：！？）】])/giu
  function extractReportPaths(text) {
    const out = []
    const seen = {}
    FILE_PATH_PATTERN.lastIndex = 0
    let m
    while ((m = FILE_PATH_PATTERN.exec(text)) !== null) {
      const p = m[1]
      if (seen[p]) continue
      seen[p] = true
      out.push(p)
    }
    return out.sort((a, b) => {
      const score = (s) => (s.indexOf('/out/') >= 0 && /\.html?$/i.test(s) ? 0 : (/\.html?$/i.test(s) ? 1 : 2))
      return score(a) - score(b)
    })
  }

  async function loadConfig() {
    cfg = null
    cfgProcessPath = null
    // 候选路径：插件行 config.configPath → 工作区根 bicqa.config.json
    const candidates = []
    if (pluginCfg.configPath) candidates.push(String(pluginCfg.configPath))
    candidates.push('bicqa.config.json')
    for (const rel of candidates) {
      try {
        const t = await fsSvc.resolve(rel)
        const pp = fsSvc.processPath(t)
        const text = await fsSvc.readText(t)
        const parsed = JSON.parse(text)
        if (parsed && typeof parsed === 'object') {
          cfg = parsed
          cfgProcessPath = pp
          // 插件行 config 覆盖文件配置（行级优先级最高）
          if (pluginCfg.apiKey !== undefined) cfg.apiKey = pluginCfg.apiKey
          if (pluginCfg.baseUrl !== undefined) cfg.baseUrl = pluginCfg.baseUrl
          if (pluginCfg.outputDir !== undefined) cfg.outputDir = pluginCfg.outputDir
          if (pluginCfg.curlPath !== undefined) cfg.curlPath = pluginCfg.curlPath
          if (pluginCfg.kes && typeof pluginCfg.kes === 'object') {
            cfg.kes = Object.assign({}, pluginCfg.kes, cfg.kes || {})
          }
          return
        }
      } catch (e) { /* try next */ }
    }
  }

  function outputDir() {
    const dir = (cfg && cfg.outputDir) || 'bicqa-reports'
    const base = cfgProcessPath ? dirOf(cfgProcessPath) : '.'
    return joinPath(base, dir)
  }
  function kesCfg(key, def) {
    if (cfg && cfg.kes && cfg.kes[key] !== undefined) return cfg.kes[key]
    if (pluginCfg.kes && pluginCfg.kes[key] !== undefined) return pluginCfg.kes[key]
    return def
  }
  function topn() { return Number(kesCfg('topn', 30)) || 30 }
  function mcpServerJs() {
    const v = kesCfg('mcpServerJs', null)
    if (!v) throw new Error('未配置 kes.mcpServerJs（MCP server 入口路径）。请在 bicqa.config.json 的 kes 段或插件行 config 中配置。')
    return String(v)
  }
  function dbUrl() {
    const v = kesCfg('dbUrl', null)
    if (!v) throw new Error('未配置 kes.dbUrl（KingbaseES 连接串，需读写权限）。请在 bicqa.config.json 的 kes 段或插件行 config 中配置。')
    return String(v)
  }
  function tasksFile() { return joinPath(outputDir(), 'kes_tasks.json') }

  async function spawnCollect(argv, opts) {
    opts = opts || {}
    const handle = subprocess.spawn({
      argv, cwd: '.',
      stdio: {
        stdin: opts.stdin !== undefined ? { data: opts.stdin } : 'ignore',
        stdout: { maxBytes: 67108864, spill: { maxBytes: 268435456 } }, stderr: { maxBytes: 16777216 }
      },
      graceMs: 5000, signal: opts.signal, env: opts.env || undefined
    })
    const out = await handle.done
    const stdout = (handle.collected.stdout && handle.collected.stdout.readFrom(0).text) || ''
    const stderr = (handle.collected.stderr && handle.collected.stderr.readFrom(0).text) || ''
    return { exitCode: out.exitCode, stdout, stderr }
  }

  async function runPwsh(cmd) {
    const candidates = pwshPath ? [pwshPath] : PWSH_CANDIDATES
    let lastErr = null
    for (const exe of candidates) {
      try {
        const h = subprocess.spawn({ argv: [exe, '-NoProfile', '-Command', cmd], cwd: '.', stdio: { stdin: 'ignore', stdout: { maxBytes: 1048576 }, stderr: { maxBytes: 1048576 } }, graceMs: 5000 })
        const out = await h.done
        pwshPath = exe
        const stdout = (h.collected.stdout && h.collected.stdout.readFrom(0).text) || ''
        const stderr = (h.collected.stderr && h.collected.stderr.readFrom(0).text) || ''
        return { exitCode: out.exitCode, stdout, stderr }
      } catch (e) { lastErr = e }
    }
    throw lastErr || new Error('no powershell available')
  }

  async function ensureDir(pathStr) {
    try {
      const q = String(pathStr).replace(/'/g, "''")
      const r = await runPwsh("New-Item -ItemType Directory -Force -Path '" + q + "' | Out-Null")
      return r.exitCode === 0
    } catch (e) { return false }
  }

  async function writeTextFile(pathStr, content) {
    const script = ["let d = '';", "process.stdin.on('data', c => { d += c; });", "process.stdin.on('end', () => { try { require('fs').writeFileSync(process.argv[1], d, 'utf8'); console.log('OK'); } catch (e) { console.error(String(e && e.message || e)); process.exit(3); } });"].join('\n')
    const r = await spawnCollect([NODE_EXE, '-e', script, String(pathStr)], { stdin: String(content) })
    if (r.exitCode !== 0) throw new Error('writeTextFile failed (' + r.exitCode + '): ' + r.stderr.slice(-500))
    return true
  }

  const KES_SCRIPT = [
    "const { Client } = require(process.env.KES_DRIVER);",
    "(async () => {",
    "  const c = new Client({ connectionString: process.env.KES_DB_URL, connectionTimeoutMillis: 60000 });",
    "  try {",
    "    await c.connect();",
    "    try { await c.query('SET statement_timeout = 0'); } catch (e) { /* best effort */ }",
    "    const r = await c.query(process.argv[1]);",
    "    const rows = (r.rows || []).map(row => { const o = {}; for (const k in row) { const v = row[k]; o[k] = (v === null || v === undefined) ? null : String(v); } return o; });",
    "    console.log(JSON.stringify(rows));",
    "  } catch (e) {",
    "    console.log(JSON.stringify({ __error: String(e && e.message || e) }));",
    "    process.exitCode = 2;",
    "  } finally {",
    "    await c.end().catch(() => {});",
    "  }",
    "})();"
  ].join('\n')

  async function kesQuery(sql, exec) {
    const r = await spawnCollect([NODE_EXE, '-e', KES_SCRIPT, String(sql)], {
      env: { NODE_PATH: driverNodePath(), KES_DB_URL: dbUrl(), KES_DRIVER: KES_DRIVER_NAME },
      signal: exec && exec.signal
    })
    let parsed = null
    const text = r.stdout.trim()
    try { parsed = JSON.parse(text) } catch (e) { parsed = null }
    if (parsed === null) {
      const m = text.match(/\[\s*\{.*\}\s*\]/s)
      if (m) { try { parsed = JSON.parse(m[0]) } catch (e2) { parsed = null } }
    }
    if (parsed === null || (parsed && parsed.__error)) {
      throw new Error('KES 驱动查询失败: ' + String((parsed && (parsed.__error || '')) || r.stderr || r.stdout).slice(0, 600))
    }
    return parsed
  }

  // ---------- own MCP client (read-only) ----------
  function mcpCall(sql, exec) {
    return new Promise((resolve, reject) => {
      let settled = false
      const h = subprocess.spawn({ argv: [NODE_EXE, mcpServerJs(), dbUrl()], cwd: '.', stdio: { stdin: 'pipe', stdout: 'pipe', stderr: 'ignore' }, graceMs: 3000, signal: exec && exec.signal })
      let buf = ''
      let errTail = ''
      let timerDisp = null
      const cleanup = () => { try { h.stdin.end() } catch (e) {}; try { h.terminate() } catch (e) {} }
      const done = (v) => { if (!settled) { settled = true; if (timerDisp) try { timerDisp() } catch (e) {}; cleanup(); resolve(v) } }
      const fail = (e) => { if (!settled) { settled = true; if (timerDisp) try { timerDisp() } catch (e) {}; cleanup(); reject(e) } }
      if (timerSvc && typeof timerSvc.timeout === 'function') {
        timerDisp = timerSvc.timeout(() => fail(new Error('MCP 查询超时（60s）: ' + String(sql).slice(0, 120))), 60000)
      }
      if (h.stderr) h.stderr.on('data', (d) => { errTail = (errTail + d.toString()).slice(-2000) })
      if (h.stdout) h.stdout.on('data', (d) => {
        buf += d.toString()
        let idx
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx); buf = buf.slice(idx + 1)
          if (!line.trim()) continue
          let msg
          try { msg = JSON.parse(line) } catch (e) { continue }
          if (msg.id === 1) {
            try {
              h.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
              h.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'query', arguments: { sql } } }) + '\n')
            } catch (e) { fail(e) }
          } else if (msg.id === 2) {
            if (msg.error) return fail(new Error('MCP error: ' + JSON.stringify(msg.error).slice(0, 400)))
            const content = (msg.result && msg.result.content) || []
            const text = content.map((c) => (c && c.text) || '').join('')
            if (msg.result && msg.result.isError) return fail(new Error('SQL 执行错误: ' + text.slice(0, 800)))
            let parsed = null
            try { parsed = JSON.parse(text) } catch (e) { parsed = null }
            done(parsed !== null ? parsed : text)
          }
        }
      })
      h.done.then(() => { if (!settled) fail(new Error('MCP 进程提前退出: ' + errTail.slice(-400))) }).catch((e) => { if (!settled) fail(new Error('MCP 进程失败: ' + String((e && e.message) || e) + ' ' + errTail.slice(-400))) })
      try {
        h.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'kes-perf', version: '1.0' } } }) + '\n')
      } catch (e) { fail(e) }
    })
  }

  async function ksql(sql, exec) { return mcpCall(sql, exec) }

  async function resolveWindow(beginSnap, endSnap, exec) {
    if (beginSnap && endSnap) return { begin: Number(beginSnap), end: Number(endSnap) }
    const rows = await ksql('SELECT snap_id, snap_time FROM perf.kwr_snapshots ORDER BY snap_id DESC LIMIT 2', exec)
    if (!Array.isArray(rows) || rows.length < 2) throw new Error('无法获取快照窗口（需要至少 2 个快照）')
    const a = rows[0]; const b = rows[1]
    const s1 = Number(a.snap_id); const s2 = Number(b.snap_id)
    return s1 < s2 ? { begin: s1, end: s2, timeBegin: a.snap_time, timeEnd: b.snap_time } : { begin: s2, end: s1, timeBegin: b.snap_time, timeEnd: a.snap_time }
  }

  // ---------- shared metric collection ----------
  async function collectMetrics(w, exec) {
    const metaRows = await ksql('SELECT s1.snap_time AS begin_time, s2.snap_time AS end_time, EXTRACT(EPOCH FROM (s2.snap_time - s1.snap_time)) AS elapsed_s FROM perf.kwr_snapshots s1, perf.kwr_snapshots s2 WHERE s1.snap_id = ' + w.begin + ' AND s2.snap_id = ' + w.end, exec)
    const meta = (Array.isArray(metaRows) && metaRows[0]) ? metaRows[0] : {}
    const elapsedS = Number(meta.elapsed_s) || 3600
    const loadRows = await ksql('SELECT SUM(c.xact_commit - p.xact_commit) AS commits, SUM(c.xact_rollback - p.xact_rollback) AS rollbacks, SUM(c.blks_read - p.blks_read) AS blks_read, SUM(c.blks_hit - p.blks_hit) AS blks_hit, SUM(c.tup_returned - p.tup_returned) AS tup_returned, SUM(c.tup_fetched - p.tup_fetched) AS tup_fetched, SUM(c.tup_inserted - p.tup_inserted) AS tup_inserted, SUM(c.tup_updated - p.tup_updated) AS tup_updated, SUM(c.tup_deleted - p.tup_deleted) AS tup_deleted, SUM(c.temp_files - p.temp_files) AS temp_files, SUM(c.temp_bytes - p.temp_bytes) AS temp_bytes, SUM(c.deadlocks - p.deadlocks) AS deadlocks FROM perf.kwr_snap_database c JOIN perf.kwr_snap_database p ON c.datid = p.datid AND p.snap_id = ' + w.begin + ' WHERE c.snap_id = ' + w.end + " AND c.datname NOT IN ('template0','template1')", exec)
    const load = (Array.isArray(loadRows) && loadRows[0]) ? loadRows[0] : {}
    const perDbRows = await ksql('SELECT c.datname, (c.xact_commit - p.xact_commit) AS commits, (c.blks_read - p.blks_read) AS blks_read, (c.blks_hit - p.blks_hit) AS blks_hit, (c.tup_inserted - p.tup_inserted) AS tup_inserted, (c.temp_files - p.temp_files) AS temp_files, (c.deadlocks - p.deadlocks) AS deadlocks FROM perf.kwr_snap_database c JOIN perf.kwr_snap_database p ON c.datid = p.datid AND p.snap_id = ' + w.begin + ' WHERE c.snap_id = ' + w.end + " AND c.datname NOT IN ('template0','template1') ORDER BY (c.xact_commit - p.xact_commit) DESC", exec)
    const timeRows = await ksql('SELECT e.event_name, SUM(e.times - p.times) AS times_us FROM perf.kwr_snap_inst_event e JOIN perf.kwr_snap_inst_event p ON e.event_name = p.event_name AND e.event_type = p.event_type AND e.background = p.background AND e.datid = p.datid AND p.snap_id = ' + w.begin + ' WHERE e.snap_id = ' + w.end + " AND e.event_type = 'DB Time' AND e.background = false GROUP BY e.event_name HAVING SUM(e.times - p.times) > 0 ORDER BY SUM(e.times - p.times) DESC LIMIT 15", exec)
    const waitRows = await ksql('SELECT e.event_type, e.event_name, e.background, SUM(e.calls - p.calls) AS calls, SUM(e.times - p.times) AS times_us FROM perf.kwr_snap_inst_event e JOIN perf.kwr_snap_inst_event p ON e.event_name = p.event_name AND e.event_type = p.event_type AND e.background = p.background AND e.datid = p.datid AND p.snap_id = ' + w.begin + ' WHERE e.snap_id = ' + w.end + ' GROUP BY e.event_type, e.event_name, e.background HAVING SUM(e.times - p.times) > 0 ORDER BY SUM(e.times - p.times) DESC LIMIT 15', exec)
    const sqlRows = await ksql('SELECT s.query, COUNT(*) AS samples FROM perf.ksh_history_data h JOIN perf.ksh_statements s ON s.query_id = h.query_id WHERE h.ts >= (SELECT snap_time FROM perf.kwr_snapshots WHERE snap_id = ' + w.begin + ') AND h.ts < (SELECT snap_time FROM perf.kwr_snapshots WHERE snap_id = ' + w.end + ') GROUP BY s.query ORDER BY samples DESC LIMIT 10', exec)
    return { meta, elapsedS, load, perDbRows, timeRows, waitRows, sqlRows }
  }

  function buildMetricsMd(w, m) {
    const num = (v) => (typeof v === 'number') ? v : Number(v || 0)
    const rate = (v) => (m.elapsedS > 0 ? (num(v) / m.elapsedS) : 0).toFixed(4)
    const pct = (v) => (num(v) * 100).toFixed(2) + '%'
    const ms = (v) => (num(v) / 1000).toFixed(1) + ' ms'
    const hitRatio = num(m.load.blks_hit) + num(m.load.blks_read) > 0 ? pct(num(m.load.blks_hit) / (num(m.load.blks_hit) + num(m.load.blks_read))) : 'N/A'
    const totalDbTimeUs = (m.timeRows || []).reduce((s, r) => s + num(r.times_us), 0)
    const L = []
    L.push('# KingbaseES V9 性能采集报告（快照 ' + w.begin + '→' + w.end + '）')
    L.push('')
    L.push('- 数据库: KingbaseES（经 MCP server 采集）')
    L.push('- 窗口: ' + w.begin + '（' + String(m.meta.begin_time || '') + '）→ ' + w.end + '（' + String(m.meta.end_time || '') + '），约 ' + Math.round(m.elapsedS) + ' 秒')
    L.push('')
    L.push('## 1. LOAD PROFILE（每秒平均值）')
    L.push('')
    L.push('| 指标 | 窗口累计 | 每秒 |')
    L.push('|---|---|---|')
    L.push('| 提交事务 | ' + num(m.load.commits) + ' | ' + rate(m.load.commits) + ' |')
    L.push('| 回滚事务 | ' + num(m.load.rollbacks) + ' | ' + rate(m.load.rollbacks) + ' |')
    L.push('| 物理读(块) | ' + num(m.load.blks_read) + ' | ' + rate(m.load.blks_read) + ' |')
    L.push('| 缓冲区命中(块) | ' + num(m.load.blks_hit) + ' | ' + rate(m.load.blks_hit) + ' |')
    L.push('| 行插入 | ' + num(m.load.tup_inserted) + ' | ' + rate(m.load.tup_inserted) + ' |')
    L.push('| 行更新 | ' + num(m.load.tup_updated) + ' | ' + rate(m.load.tup_updated) + ' |')
    L.push('| 行删除 | ' + num(m.load.tup_deleted) + ' | ' + rate(m.load.tup_deleted) + ' |')
    L.push('| 临时文件 | ' + num(m.load.temp_files) + ' | ' + rate(m.load.temp_files) + ' |')
    L.push('| 死锁 | ' + num(m.load.deadlocks) + ' | ' + rate(m.load.deadlocks) + ' |')
    L.push('')
    L.push('**缓冲区命中率: ' + hitRatio + '**')
    L.push('')
    L.push('## 2. 各数据库活动（窗口累计）')
    L.push('')
    L.push('| 数据库 | 提交 | 物理读 | 命中 | 插入 | 临时文件 | 死锁 |')
    L.push('|---|---|---|---|---|---|---|')
    for (const r of (m.perDbRows || [])) {
      L.push('| ' + String(r.datname || '') + ' | ' + num(r.commits) + ' | ' + num(r.blks_read) + ' | ' + num(r.blks_hit) + ' | ' + num(r.tup_inserted) + ' | ' + num(r.temp_files) + ' | ' + num(r.deadlocks) + ' |')
    }
    L.push('')
    L.push('## 3. TIME MODEL（前台 DB Time 分布）')
    L.push('')
    L.push('| 阶段 | 时间(ms) | 占比 |')
    L.push('|---|---|---|')
    for (const r of (m.timeRows || [])) {
      L.push('| ' + String(r.event_name || '') + ' | ' + ms(r.times_us) + ' | ' + (totalDbTimeUs > 0 ? pct(num(r.times_us) / totalDbTimeUs) : '0%') + ' |')
    }
    L.push('')
    L.push('## 4. Top 等待事件（窗口增量）')
    L.push('')
    L.push('| 类型 | 事件 | 前台/后台 | 次数 | 时间(ms) |')
    L.push('|---|---|---|---|---|')
    for (const r of (m.waitRows || [])) {
      L.push('| ' + String(r.event_type || '') + ' | ' + String(r.event_name || '') + ' | ' + (r.background ? '后台' : '前台') + ' | ' + num(r.calls) + ' | ' + ms(r.times_us) + ' |')
    }
    L.push('')
    L.push('## 5. Top SQL（按 ASH 采样数，窗口内）')
    L.push('')
    L.push('| 采样数 | SQL 文本 |')
    L.push('|---|---|')
    for (const r of (m.sqlRows || [])) {
      const q = String(r.query || '').replace(/\s+/g, ' ').slice(0, 120)
      L.push('| ' + num(r.samples) + ' | ' + q + ' |')
    }
    L.push('')
    L.push('> 说明: 以上为原始采集数据，供分析使用。')
    return { md: L.join('\n'), hitRatio }
  }

  // ---------- own BIC-QA client ----------
  async function execCurl(args, opts) {
    opts = opts || {}
    const timeoutMs = opts.timeoutMs || 120000
    const curlPath = (cfg && cfg.curlPath) || (process.platform === 'win32' ? 'curl.exe' : 'curl')
    const argv = [curlPath, '-sS', '-L'].concat(args)
    if (opts.noBuffer) argv.push('-N')
    argv.push('--max-time', String(Math.max(30, Math.floor(timeoutMs / 1000))))
    const handle = subprocess.spawn({ argv, cwd: '.', stdio: { stdin: opts.stdin !== undefined ? { data: opts.stdin } : 'ignore', stdout: { maxBytes: 67108864, spill: { maxBytes: 268435456 } }, stderr: { maxBytes: 8388608 } }, graceMs: 5000, signal: opts.signal })
    const out = await handle.done
    const stdout = (handle.collected.stdout && handle.collected.stdout.readFrom(0).text) || ''
    const stderr = (handle.collected.stderr && handle.collected.stderr.readFrom(0).text) || ''
    return { exitCode: out.exitCode, stdout, stderr }
  }

  function parseStatusSentinel(text) {
    const marker = '__BICQA_STATUS__'
    const idx = text.lastIndexOf('\n' + marker)
    if (idx >= 0) { const statusText = text.slice(idx + 1 + marker.length).trim(); return { status: parseInt(statusText, 10) || 0, body: text.slice(0, idx) } }
    return { status: 0, body: text }
  }

  function bicqaBase() { return (cfg && cfg.baseUrl) || 'https://api.bic-qa.com' }
  function bicqaLang() { return (cfg && cfg.language) || 'zh-CN' }
  function bicqaKey() {
    const k = cfg && cfg.apiKey
    if (!k || typeof k !== 'string' || !k.trim()) throw new Error('bicqa.config.json 缺少 apiKey')
    return k
  }

  async function bicqaHttp(method, path, bodyObj, key, exec) {
    const args = ['-X', method, bicqaBase() + path, '-H', 'Authorization: Bearer ' + key, '-H', 'Content-Type: application/json', '-H', 'Accept: application/json', '-H', 'Accept-Language: ' + bicqaLang(), '-w', '\n__BICQA_STATUS__%{http_code}']
    let stdin
    if (bodyObj !== undefined && bodyObj !== null) { stdin = JSON.stringify(bodyObj); args.push('--data-binary', '@-') }
    const res = await execCurl(args, { stdin, signal: exec && exec.signal })
    const parsed = parseStatusSentinel(res.stdout)
    let data = null
    try { data = JSON.parse(parsed.body) } catch (e) { data = null }
    if (res.exitCode !== 0 || parsed.status >= 400 || (data && data.status === 'error')) {
      throw new Error(((data && data.code) || ('HTTP_' + parsed.status)) + ': ' + String(((data && data.message) || parsed.body || res.stderr)).slice(0, 300))
    }
    return data ? data.data : null
  }

  async function bicqaUpload(batchId, filePath, key, exec) {
    let target
    try { target = await fsSvc.resolve(String(filePath)) } catch (e) { throw new Error('无法解析文件: ' + filePath) }
    const abs = fsSvc.processPath(target)
    const name = String(filePath).split(/[\\/]/).pop() || 'file'
    const args = ['-X', 'POST', bicqaBase() + '/open-api/v1/chat/attachments', '-H', 'Authorization: Bearer ' + key, '-H', 'Accept-Language: ' + bicqaLang(), '-F', 'batchId=' + batchId, '-F', 'file=@' + abs + ';filename=' + name, '-w', '\n__BICQA_STATUS__%{http_code}']
    const res = await execCurl(args, { signal: exec && exec.signal, timeoutMs: 180000 })
    const parsed = parseStatusSentinel(res.stdout)
    let data = null
    try { data = JSON.parse(parsed.body) } catch (e) { data = null }
    if (res.exitCode !== 0 || parsed.status >= 400 || (data && data.status === 'error')) {
      throw new Error('附件上传失败: ' + String(((data && data.message) || parsed.body || res.stderr)).slice(0, 300))
    }
    return data.data
  }

  async function bicqaChatSSE(payload, key, exec, timeoutMs) {
    const args = ['-X', 'POST', bicqaBase() + '/open-api/v1/chat', '-H', 'Authorization: Bearer ' + key, '-H', 'Content-Type: application/json', '-H', 'Accept: text/event-stream', '-H', 'Cache-Control: no-cache', '-H', 'Accept-Language: ' + bicqaLang(), '--data-binary', '@-']
    const res = await execCurl(args, { stdin: JSON.stringify(payload), signal: exec && exec.signal, timeoutMs: timeoutMs || 900000, noBuffer: true })
    const answer = []
    const files = []
    let error = null
    let usage = null
    let questionId = null
    let sawDone = false
    for (const chunk of res.stdout.split(/\r?\n\r?\n/)) {
      const dataLines = []
      for (const line of chunk.split(/\r?\n/)) { if (line.indexOf('data:') === 0) dataLines.push(line.slice(5).replace(/^ /, '')) }
      if (!dataLines.length) continue
      let ev
      try { ev = JSON.parse(dataLines.join('\n')) } catch (e) { continue }
      const t = ev.type
      if (t === 'delta' && ev.delta && typeof ev.delta.content === 'string') answer.push(ev.delta.content)
      else if (t === 'file') files.push({ filename: ev.filename || null, path: ev.file || null, toolUseId: ev.toolUseId || null })
      else if (t === 'error') error = { code: ev.errorCode || 'STREAM_ERROR', message: ev.content || '流式错误' }
      else if (t === 'done') { sawDone = true; usage = ev.summary || null; questionId = ev.questionId || null }
    }
    // 只要收到 done 或已收集到回答内容（含报告下载链接），即使 curl 退出码非 0 也视为成功
    if (res.exitCode !== 0 && !sawDone && answer.join('').trim() === '' && !files.length) {
      throw new Error('聊天请求失败: ' + (res.stderr + res.stdout).slice(-400))
    }
    if (error) throw new Error(error.code + ': ' + error.message)
    return { answer: answer.join(''), files, usage, questionId, sawDone }
  }

  async function bicqaCreateSession(title, exec) {
    const key = bicqaKey()
    const conv = await bicqaHttp('POST', '/open-api/v1/session/create', { title: title || 'KES 分析' }, key, exec)
    return conv && conv.conversationId
  }

  async function bicqaAskExisting(conversationId, question, filePaths, exec, timeoutMs) {
    const key = bicqaKey()
    let batchId = null
    if (filePaths && filePaths.length) { batchId = uuid(); for (const fp of filePaths) await bicqaUpload(batchId, fp, key, exec) }
    const payload = { question, conversationId }
    if (batchId) payload.batchId = batchId
    const chat = await bicqaChatSSE(payload, key, exec, timeoutMs)
    return { answer: chat.answer, files: chat.files || [], conversationId, usage: chat.usage, questionId: chat.questionId }
  }

  // 文档 6.5：专门的报告文件下载 API
  async function bicqaDownload(conversationId, file, outPath, exec) {
    const key = bicqaKey()
    const args = ['-X', 'POST', bicqaBase() + '/open-api/v1/files/download', '-H', 'Authorization: Bearer ' + key, '-H', 'Content-Type: application/json', '-H', 'Accept: application/octet-stream', '-H', 'Accept-Language: ' + bicqaLang(), '--data-binary', '@-', '-o', outPath, '-w', '\n__BICQA_STATUS__%{http_code}']
    const res = await execCurl(args, { stdin: JSON.stringify({ conversationId, file }), signal: exec && exec.signal, timeoutMs: 180000 })
    const parsed = parseStatusSentinel(res.stdout)
    if (res.exitCode !== 0 || parsed.status >= 400) {
      throw new Error('文件下载失败: HTTP_' + parsed.status + ' ' + String((parsed.body || res.stderr) || '').slice(0, 200))
    }
    return outPath
  }

  // ---------- task persistence ----------
  async function saveTasks() {
    try {
      const dir = outputDir()
      await ensureDir(dir)
      const slim = {}
      for (const id in tasks) {
        const t = tasks[id]
        slim[id] = { taskId: id, kind: t.kind || null, beginSnap: t.beginSnap || null, endSnap: t.endSnap || null, conversationId: t.conversationId || null, status: t.status || 'running', updatedAt: t.updatedAt || null, reportFile: t.reportFile || null, analysisFile: t.analysisFile || null, error: t.error || null, analysisHead: t.analysis ? String(t.analysis).slice(0, 200) : null }
      }
      await writeTextFile(tasksFile(), JSON.stringify(slim, null, 2))
    } catch (e) { /* ignore persist errors */ }
  }

  async function readTasks() {
    try {
      const t = await fsSvc.resolve(tasksFile())
      const text = await fsSvc.readText(t)
      const parsed = JSON.parse(text)
      if (parsed && typeof parsed === 'object') {
        for (const id in parsed) { if (!tasks[id] && parsed[id] && parsed[id].taskId) tasks[id] = parsed[id] }
      }
    } catch (e) { /* no file yet */ }
  }

  function touchTask(id, patch) {
    const t = tasks[id] || { taskId: id }
    for (const k in patch) t[k] = patch[k]
    t.updatedAt = Date.now()
    tasks[id] = t
    saveTasks()
    return t
  }

  // ---------- background analysis worker ----------
  function startAnalysisTask(taskId, spec) {
    const worker = (async () => {
      try {
        const ans = await bicqaAskExisting(spec.conversationId, spec.question, spec.filePaths, null, spec.timeoutMs || 900000)
        const raw = ans.answer || ''
        const analysis = cleanAnalysis(raw)
        let analysisFile = null
        let downloadNote = null
        // 从返回信息中提取 BIC-QA 生成的报告文件 URL（优先 out/ 下的 *_analysis.html）并下载
        const paths = extractReportPaths(raw)
        const htmlPath = paths.find((p) => /\.html?$/i.test(p))
        if (htmlPath && spec.analysisFile) {
          try {
            await bicqaDownload(spec.conversationId, htmlPath, spec.analysisFile, null)
            analysisFile = spec.analysisFile
            downloadNote = '官方HTML分析报告（从回答链接提取，files/download 下载）'
          } catch (e) {
            downloadNote = '官方HTML下载失败（' + String((e && e.message) || e).slice(0, 120) + '），已用回答正文渲染'
          }
        }
        if (!analysisFile && ans.files && ans.files.length && spec.analysisFile) {
          const htmlFile = ans.files.find((f) => f.path && /\.html?$/i.test(f.path))
          if (htmlFile && htmlFile.path) {
            try {
              await bicqaDownload(spec.conversationId, htmlFile.path, spec.analysisFile, null)
              analysisFile = spec.analysisFile
              downloadNote = '官方HTML分析报告（file 事件，files/download 下载）'
            } catch (e) {
              downloadNote = '官方HTML下载失败（' + String((e && e.message) || e).slice(0, 120) + '），已用回答正文渲染'
            }
          }
        }
        if (!analysisFile && spec.analysisFile) {
          await writeTextFile(spec.analysisFile, renderAnalysisHtml(spec.title || 'KES 性能分析报告', analysis))
          analysisFile = spec.analysisFile
          downloadNote = '回答正文渲染（未在返回信息中找到官方 HTML 链接）'
        }
        if (!analysis && !analysisFile) throw new Error('BIC-QA 返回空分析')
        touchTask(taskId, { status: 'done', analysisFile: analysisFile || null, analysis: analysis, error: null, downloadNote: downloadNote || null })
        latest = { hasReport: true, kind: spec.kind, beginSnap: spec.beginSnap, endSnap: spec.endSnap, reportFile: spec.reportFile, analysisFile: analysisFile, analysis: analysis, conversationId: spec.conversationId, updatedAt: Date.now(), status: 'done', note: spec.note || null, downloadNote: downloadNote || null }
      } catch (e) {
        const msg = String((e && e.message) || e)
        touchTask(taskId, { status: 'error', error: msg })
        if (latest && latest.status === 'running') {
          latest = Object.assign({}, latest, { status: 'error', error: msg, updatedAt: Date.now() })
        }
      }
    })()
    tasks[taskId]._worker = worker
    return worker
  }

  // ---------- Feature 1 ----------
  async function runKwrReport(args, exec) {
    await loadConfig()
    const w = await resolveWindow(args.beginSnap, args.endSnap, exec)
    const dir = outputDir()
    await ensureDir(dir)
    const stamp = ts()
    let out = null
    let sourceNote = ''
    try {
      const rows = await kesQuery("SELECT * FROM perf.kwr_report(" + w.begin + ", " + w.end + ", 'html')", exec)
      const first = (Array.isArray(rows) && rows[0]) ? rows[0] : null
      const html = first ? String(first[Object.keys(first)[0]] || '') : ''
      if (!html || html.length < 500) throw new Error('kwr_report 返回为空/过短（rows=' + JSON.stringify(rows).slice(0, 200) + '）')
      const reportFile = joinPath(dir, 'kwr_report_' + w.begin + '_' + w.end + '_' + stamp + '.html')
      await writeTextFile(reportFile, html)
      out = { ok: true, kind: 'kwr', beginSnap: w.begin, endSnap: w.end, reportFile, reportBytes: html.length, reportSource: 'official', driver: 'kb (node-kingbase, 已修复)' }
    } catch (e) {
      sourceNote = '官方 kwr_report(html) 生成失败（' + String((e && e.message) || e).slice(0, 600) + '），已降级为综合采集合成报告'
      const m = await collectMetrics(w, exec)
      const built = buildMetricsMd(w, m)
      const dataFile = joinPath(dir, 'kwr_synth_' + w.begin + '_' + w.end + '_' + stamp + '.md')
      await writeTextFile(dataFile, built.md)
      out = { ok: true, kind: 'kwr-synth', beginSnap: w.begin, endSnap: w.end, reportFile: dataFile, reportBytes: built.md.length, reportSource: 'synthesized', bufferHitRatio: built.hitRatio, fallbackNote: sourceNote }
    }
    const doAnalyze = args.analyze !== false
    if (!doAnalyze) {
      latest = { hasReport: true, kind: out.kind, beginSnap: w.begin, endSnap: w.end, reportFile: out.reportFile, analysisFile: null, analysis: null, updatedAt: Date.now(), status: 'done', note: sourceNote }
      return out
    }
    const q = args.question || KWR_PROMPT
    const title = args.title || ('KES KWR ' + w.begin + '-' + w.end + ' 分析')
    const asyncMode = args.async !== false
    if (asyncMode) {
      const conversationId = await bicqaCreateSession(title, exec)
      const taskId = 'kwr-' + uuid().slice(0, 8)
      const analysisFile = joinPath(dir, 'kwr_analysis_' + w.begin + '_' + w.end + '_' + stamp + '.html')
      touchTask(taskId, { kind: out.kind, beginSnap: w.begin, endSnap: w.end, conversationId: conversationId || null, status: 'running', reportFile: out.reportFile, analysisFile: analysisFile, note: sourceNote })
      latest = { hasReport: true, kind: out.kind, beginSnap: w.begin, endSnap: w.end, reportFile: out.reportFile, analysisFile: null, analysis: null, conversationId: conversationId || null, updatedAt: Date.now(), status: 'running', note: sourceNote }
      startAnalysisTask(taskId, { kind: out.kind, question: q, conversationId: conversationId, filePaths: [out.reportFile], title: title, timeoutMs: 900000, beginSnap: w.begin, endSnap: w.end, reportFile: out.reportFile, analysisFile: analysisFile, note: sourceNote })
      return Object.assign({}, out, { async: true, taskId: taskId, conversationId: conversationId || null, status: 'running', estimatedMinutes: '5-10', note: sourceNote })
    }
    const conv0 = await bicqaCreateSession(title, exec)
    const ans = await bicqaAskExisting(conv0, q, [out.reportFile], exec, 900000)
    out.analysis = cleanAnalysis(ans.answer)
    out.conversationId = ans.conversationId
    const mdFile = joinPath(dir, 'kwr_analysis_' + w.begin + '_' + w.end + '_' + stamp + '.html')
    const htmlPath = extractReportPaths(ans.answer || '').find((p) => /\.html?$/i.test(p))
    if (htmlPath) {
      try { await bicqaDownload(conv0, htmlPath, mdFile, exec); out.downloadNote = '官方HTML分析报告（files/download）' } catch (e) { await writeTextFile(mdFile, renderAnalysisHtml(title, out.analysis)); out.downloadNote = '回答正文渲染' }
    } else {
      await writeTextFile(mdFile, renderAnalysisHtml(title, out.analysis))
    }
    out.analysisFile = mdFile
    latest = { hasReport: true, kind: out.kind, beginSnap: w.begin, endSnap: w.end, reportFile: out.reportFile, analysisFile: mdFile, analysis: out.analysis, conversationId: ans.conversationId, updatedAt: Date.now(), status: 'done', note: sourceNote, downloadNote: out.downloadNote || null }
    return out
  }

  // ---------- Feature 2 ----------
  async function runPerfAnalyze(args, exec) {
    await loadConfig()
    const w = await resolveWindow(args.beginSnap, args.endSnap, exec)
    const m = await collectMetrics(w, exec)
    const built = buildMetricsMd(w, m)
    const dir = outputDir()
    await ensureDir(dir)
    const stamp = ts()
    const dataFile = joinPath(dir, 'kes_perf_' + w.begin + '_' + w.end + '_' + stamp + '.md')
    await writeTextFile(dataFile, built.md)
    const num = (v) => (typeof v === 'number') ? v : Number(v || 0)
    const rate = (v) => (m.elapsedS > 0 ? (num(v) / m.elapsedS) : 0).toFixed(4)
    const base = { ok: true, kind: 'perf', beginSnap: w.begin, endSnap: w.end, elapsedSeconds: Math.round(m.elapsedS), dataFile, bufferHitRatio: built.hitRatio, loadProfile: { commitsPerSec: rate(m.load.commits), readsPerSec: rate(m.load.blks_read), hitsPerSec: rate(m.load.blks_hit), deadlocks: num(m.load.deadlocks) } }
    const doAnalyze = args.analyze !== false
    if (!doAnalyze) {
      latest = { hasReport: true, kind: 'perf', beginSnap: w.begin, endSnap: w.end, reportFile: dataFile, analysisFile: null, analysis: null, updatedAt: Date.now(), status: 'done' }
      return base
    }
    const q = args.question || PERF_PROMPT
    const title = args.title || ('KES 性能分析 ' + w.begin + '-' + w.end)
    const asyncMode = args.async !== false
    if (asyncMode) {
      const conversationId = await bicqaCreateSession(title, exec)
      const taskId = 'perf-' + uuid().slice(0, 8)
      const analysisFile = joinPath(dir, 'kes_perf_analysis_' + w.begin + '_' + w.end + '_' + stamp + '.html')
      touchTask(taskId, { kind: 'perf', beginSnap: w.begin, endSnap: w.end, conversationId: conversationId || null, status: 'running', reportFile: dataFile, analysisFile: analysisFile })
      latest = { hasReport: true, kind: 'perf', beginSnap: w.begin, endSnap: w.end, reportFile: dataFile, analysisFile: null, analysis: null, conversationId: conversationId || null, updatedAt: Date.now(), status: 'running' }
      startAnalysisTask(taskId, { kind: 'perf', question: q, conversationId: conversationId, filePaths: [dataFile], title: title, timeoutMs: 900000, beginSnap: w.begin, endSnap: w.end, reportFile: dataFile, analysisFile: analysisFile, note: null })
      return Object.assign({}, base, { async: true, taskId: taskId, conversationId: conversationId || null, status: 'running', estimatedMinutes: '5-10' })
    }
    const conv0 = await bicqaCreateSession(title, exec)
    const ans = await bicqaAskExisting(conv0, q, [dataFile], exec, 900000)
    const analysis = cleanAnalysis(ans.answer)
    const mdFile = joinPath(dir, 'kes_perf_analysis_' + w.begin + '_' + w.end + '_' + stamp + '.html')
    const htmlPath = extractReportPaths(ans.answer || '').find((p) => /\.html?$/i.test(p))
    if (htmlPath) {
      try { await bicqaDownload(conv0, htmlPath, mdFile, exec) } catch (e) { await writeTextFile(mdFile, renderAnalysisHtml(title, analysis)) }
    } else {
      await writeTextFile(mdFile, renderAnalysisHtml(title, analysis))
    }
    const out = Object.assign({}, base, { analysisFile: mdFile, analysis: analysis, conversationId: ans.conversationId })
    latest = { hasReport: true, kind: 'perf', beginSnap: w.begin, endSnap: w.end, reportFile: dataFile, analysisFile: mdFile, analysis: analysis, conversationId: ans.conversationId, updatedAt: Date.now(), status: 'done' }
    return out
  }

  // ---------- tool registration ----------
  const outDef = { schema: {}, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }] }

  const defs = [
    {
      name: 'kes_kwr_report',
      description: 'KES 性能分析【功能一】：用修复后的 KES 官方驱动（kb）直连调用 perf.kwr_report(begin, end, html) 生成官方 HTML KWR 报告（文件名带时间戳）并保存本地，交给 BIC-QA 分析。默认异步：立即返回 taskId/conversationId，后台分析约 5-10 分钟，之后用 kes_perf_fetch 取回：插件从 BIC-QA 返回信息中提取报告 URL，用 files/download API 下载官方 HTML 分析报告；async=false 则同步等待。',
      parameters: {
        type: 'object', additionalProperties: false,
        properties: {
          beginSnap: { type: 'integer', description: '起始快照 ID；缺省自动取最近两个快照' },
          endSnap: { type: 'integer', description: '结束快照 ID' },
          analyze: { type: 'boolean', description: '是否交给 BIC-QA 分析，默认 true' },
          async: { type: 'boolean', description: '异步发起（默认 true，立即返回；false 则阻塞等待完整结果）' },
          question: { type: 'string', description: '自定义分析问题' },
          title: { type: 'string', description: 'BIC-QA 会话标题' }
        }
      },
      output: outDef, timeoutMs: 1500000,
      async execute(args, exec) { return runKwrReport(args, exec) }
    },
    {
      name: 'kes_perf_analyze',
      description: 'KES 性能分析【功能二】：通过 MCP server 采集关键指标（LOAD PROFILE 每秒均值、缓冲区命中率、TIME MODEL、Top 等待事件、Top SQL），组装数据文件（文件名带时间戳）并交给 BIC-QA 分析。默认异步：立即返回 taskId/conversationId，后台分析约 5-10 分钟，之后用 kes_perf_fetch 取结果；async=false 则同步等待。',
      parameters: {
        type: 'object', additionalProperties: false,
        properties: {
          beginSnap: { type: 'integer', description: '起始快照 ID；缺省自动取最近两个快照' },
          endSnap: { type: 'integer', description: '结束快照 ID' },
          analyze: { type: 'boolean', description: '是否交给 BIC-QA 分析，默认 true' },
          async: { type: 'boolean', description: '异步发起（默认 true）' },
          question: { type: 'string', description: '自定义分析问题' },
          title: { type: 'string', description: 'BIC-QA 会话标题' }
        }
      },
      output: outDef, timeoutMs: 600000,
      async execute(args, exec) { return runPerfAnalyze(args, exec) }
    },
    {
      name: 'kes_perf_fetch',
      description: '取回异步分析任务结果：传入 kes_kwr_report / kes_perf_analyze 返回的 taskId（或 conversationId）。任务 done 时返回完整分析（BIC-QA 官方 HTML 分析报告已下载到本地）并更新前端面板；running 时返回进度提示；error 时返回失败原因。',
      parameters: {
        type: 'object', additionalProperties: false,
        properties: {
          taskId: { type: 'string', description: '异步任务 ID（kes_kwr_report/kes_perf_analyze 返回）' },
          conversationId: { type: 'string', description: 'BIC-QA 会话 ID（taskId 不可用时的兜底）' }
        }
      },
      output: outDef, timeoutMs: 120000,
      async execute(args, exec) {
        await loadConfig()
        await readTasks()
        let id = String(args.taskId || '')
        let task = id ? tasks[id] : null
        if (!task && args.conversationId) {
          for (const k in tasks) { if (tasks[k] && tasks[k].conversationId === String(args.conversationId)) { task = tasks[k]; id = k; break } }
        }
        if (!task) {
          return { ok: false, code: 'TASK_NOT_FOUND', message: '未找到任务（taskId=' + (id || '-') + ', conversationId=' + String(args.conversationId || '-') + '）。若插件已重启，请用 conversationId 查询 BIC-QA 会话（bicqa_session_detail）。' }
        }
        if (task.status === 'done') {
          if (task.analysis) {
            latest = { hasReport: true, kind: task.kind, beginSnap: task.beginSnap, endSnap: task.endSnap, reportFile: task.reportFile, analysisFile: task.analysisFile, analysis: task.analysis, conversationId: task.conversationId, updatedAt: Date.now(), status: 'done', note: task.note || null, downloadNote: task.downloadNote || null }
          }
          return { ok: true, taskId: id, status: 'done', kind: task.kind || null, beginSnap: task.beginSnap || null, endSnap: task.endSnap || null, reportFile: task.reportFile || null, analysisFile: task.analysisFile || null, conversationId: task.conversationId || null, analysis: task.analysis || null, updatedAt: task.updatedAt || null, downloadNote: task.downloadNote || null }
        }
        if (task.status === 'error') {
          return { ok: false, code: 'TASK_ERROR', taskId: id, status: 'error', message: task.error || '未知错误', conversationId: task.conversationId || null }
        }
        return { ok: true, taskId: id, status: 'running', message: '分析仍在进行中（BIC-QA 深度分析约需 5-10 分钟）。请稍后再调用 kes_perf_fetch。', conversationId: task.conversationId || null, startedAt: task.updatedAt || null }
      }
    },
    {
      name: 'kes_sql_debug',
      description: '调试工具：用修复后的 KES 官方驱动（kb）执行任意 SQL，返回行数与错误详情。',
      parameters: {
        type: 'object', additionalProperties: false,
        properties: { sql: { type: 'string', description: '要执行的 SQL' } },
        required: ['sql']
      },
      output: outDef, timeoutMs: 600000,
      async execute(args, exec) {
        await loadConfig()
        try { const r = await kesQuery(String(args.sql), exec); return { ok: true, result: r } }
        catch (e) { return { ok: false, error: String((e && e.message) || e) } }
      }
    },
    {
      name: 'kes_perf_status',
      description: '查看 KES 性能分析插件状态：配置（dbUrl/KES 驱动/MCP server/TopN/输出目录）、最近一次分析概要、进行中的异步任务（不联网）。',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      output: outDef, timeoutMs: 15000,
      async execute() {
        await loadConfig()
        await readTasks()
        const running = []
        for (const id in tasks) { if (tasks[id] && tasks[id].status === 'running') running.push({ taskId: id, kind: tasks[id].kind || null, conversationId: tasks[id].conversationId || null, startedAt: tasks[id].updatedAt || null }) }
        const l = latest ? { kind: latest.kind, beginSnap: latest.beginSnap, endSnap: latest.endSnap, reportFile: latest.reportFile, analysisFile: latest.analysisFile, conversationId: latest.conversationId, updatedAt: latest.updatedAt, status: latest.status, error: latest.error || null, analysisHead: latest.analysis ? String(latest.analysis).slice(0, 200) : null } : null
        return { ok: true, configLoaded: !!cfg, configPath: cfgProcessPath || null, dbUrl: dbUrl(), driver: 'kb (node-kingbase, 已修复)', driverNodePath: driverNodePath(), mcpServerJs: mcpServerJs(), topn: topn(), outputDir: outputDir(), bicqaKeySet: !!(cfg && cfg.apiKey), runningTasks: running, latest: l }
      }
    }
  ]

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
      console.error('[kes-perf] register tool failed: ' + d.name + ' :: ' + msg)
    }
  }
  writeApplyDiag({
    at: new Date().toISOString(),
    earlyReturn: false,
    subprocess: !!ctx.get('subprocess'),
    fs: !!ctx.get('fs'),
    timer: !!ctx.get('timer'),
    tools: !!ctx.get('tools'),
    toolsProps: ctx.get('tools') ? Object.keys(ctx.get('tools')).slice(0, 20) : null,
    ctxToolsRegister: typeof (ctx.tools || {}).register,
    ctxToolsKeys: ctx.tools ? Object.keys(ctx.tools).slice(0, 20) : null,
    regResults
  })

  loadConfig()
  readTasks()

  return () => { for (const d of disposers) { try { d() } catch (e) { /* ignore */ } } }
}
