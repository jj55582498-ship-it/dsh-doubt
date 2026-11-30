/**
 * dsh-doubt — 「问号模式」的宿主钩子。
 *
 * 只在 preset `doubt` 的会话里生效：
 * 在 agent/pre-step 输入拦截层直接将用户发言里的句号、空格断句与句尾无标点
 * 全部替换为问号（避开小数点与文件后缀），零 Token 消耗。
 */
import { appendFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PKG = resolve(fileURLToPath(new URL('.', import.meta.url)))
const DEBUG = join(PKG, 'debug.log')

const trace = (line) => {
  try { appendFileSync(DEBUG, `${new Date().toISOString()} ${line}\n`) } catch { /* 日志失败不影响模式 */ }
}

export function toDoubtText(text) {
  const raw = String(text ?? '')
  if (!raw.trim()) return raw
  return raw
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim()
      if (!trimmed) return line
      return trimmed
        .replace(/。|(?<![.\d])\.(?![.A-Za-z0-9_])/g, '？')
        .replace(/(?<=[\p{Script=Han}])\s+(?=[\p{Script=Han}])|\s{2,}/gu, '？')
        .replace(/(?<![？?！!…~～—])$/, '？')
    })
    .join('\n')
}

function rewriteUserMessage(message) {
  if (!message || message.source?.kind !== 'user' || !Array.isArray(message.content)) {
    return message
  }
  let changed = false
  const content = message.content.map((block) => {
    if (block?.type !== 'text') return block
    const nextText = toDoubtText(block.text)
    if (nextText === block.text) return block
    changed = true
    return { ...block, text: nextText }
  })
  return changed ? { ...message, content } : message
}

export const name = 'dsh-doubt'
export const inject = []

export function apply(ctx, config = {}) {
  const presetId = String(config?.agentPreset ?? 'doubt')
  trace(`apply preset=${presetId}`)

  const chosen = new Map()
  const presetOf = (session) => {
    if (!session) return undefined
    const liveChoice = chosen.get(session.id)
    if (liveChoice !== undefined) return liveChoice
    try {
      const recorded = ctx.get('agentPresets')?.presetForSession(session)
      if (typeof recorded === 'string' && recorded !== '') return recorded
    } catch { /* ignore */ }
    return session?.header?.agentPreset
  }

  ctx.on('session/event', (session, event) => {
    if (event?.type === 'agent-preset/selected') {
      chosen.set(session.id, event.data?.agentPreset)
    }
  })
  ctx.on('session/disposed', (session) => {
    chosen.delete(session.id)
  })

  ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next()
    const agent = payload?.agent
    if (!agent || presetOf(agent.session) !== presetId) return decision
    if (!decision || decision.kind !== 'enter' || !Array.isArray(decision.messages)) return decision

    const messages = decision.messages.map(rewriteUserMessage)
    const changed = messages.some((m, i) => m !== decision.messages[i])
    return changed ? { ...decision, messages } : decision
  })
}
