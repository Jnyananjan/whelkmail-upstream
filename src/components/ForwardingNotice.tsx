import { useState } from 'react'
import { ChevronDown, Copy, ExternalLink, ShieldAlert } from 'lucide-react'
import type { ForwarderVerdict } from '../../shared/forwarding'
import { UPSTREAM_REPO } from '../../shared/update-links'
import { useI18n } from '../i18n'

/** Display names of the forwarders WhelkMail checks. */
const FORWARDER_NAMES: Record<string, string> = {
  cloudflare: 'Cloudflare Email Routing',
}

// GitHub rejects longer new-issue links; the report is pasted by hand instead.
const MAX_ISSUE_URL = 8000

const forwarderName = (id: string): string => FORWARDER_NAMES[id] ?? id

/** The prefilled new-issue link for a failed check. The issue is written in English for the maintainers. */
function issueUrl(verdict: ForwarderVerdict, version: string): string {
  const failure = verdict.failure!
  const name = forwarderName(verdict.forwarder)
  const title = `Forwarding check failed: ${name} (${failure.check})`
  const intro = [
    `WhelkMail couldn't verify a message forwarded by ${name}, so it didn't reply from the forwarding address.`,
    '',
    `- WhelkMail version: ${version}`,
    `- Failed check: \`${failure.check}\`${failure.detail ? ` (${failure.detail})` : ''}`,
    '',
  ]
  const withReport = [...intro, 'Report (addresses and domains masked):', '', '```text', failure.report, '```'].join('\n')
  const url = (body: string) =>
    `https://github.com/${UPSTREAM_REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`
  const full = url(withReport)
  return full.length <= MAX_ISSUE_URL
    ? full
    : url([...intro, 'Report: copy it from WhelkMail (**Copy report**) and paste it here.'].join('\n'))
}

/**
 * Shown on a message whose forwarding headers a forwarder's checks rejected,
 * so the reply doesn't use the forwarding address. It explains why, and lets
 * the user copy a masked report or open a prefilled issue. There's no way to
 * trust the message anyway: a forged message fails the same checks.
 */
export function ForwardingNotice({ verdicts }: { verdicts: ForwarderVerdict[] }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState<string | null>(null)
  const failed = verdicts.filter((verdict) => verdict.failure)
  if (failed.length === 0) {
    return null
  }

  async function copy(verdict: ForwarderVerdict) {
    try {
      await navigator.clipboard.writeText(verdict.failure!.report)
      setCopied(verdict.forwarder)
    } catch {
      setCopied(null)
    }
  }

  return (
    <details className="group mb-3 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900">
      <summary className="flex cursor-pointer list-none items-start gap-2 px-3 py-2">
        <ShieldAlert size={14} className="mt-0.5 shrink-0" />
        <span className="min-w-0 flex-1">{t('forwarding.notice')}</span>
        <ChevronDown size={14} className="mt-0.5 shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-3 border-t border-amber-200 px-3 py-2">
        <p>{t('forwarding.noticeHelp')}</p>
        {failed.map((verdict) => {
          const failure = verdict.failure!
          const key = `forwarding.check.${failure.check}`
          const explanation = t(key, { forwarder: forwarderName(verdict.forwarder) })
          return (
            <div key={verdict.forwarder} className="space-y-2">
              <p>
                <span className="font-medium">{forwarderName(verdict.forwarder)}:</span>{' '}
                {explanation === key ? t('forwarding.check.unknown') : explanation}
                {failure.detail ? (
                  <>
                    {' '}
                    <code className="break-all rounded bg-amber-100 px-1">{failure.detail}</code>
                  </>
                ) : null}
              </p>
              <details>
                <summary className="w-fit cursor-pointer font-medium underline">{t('forwarding.showReport')}</summary>
                <p className="mt-2">{t('forwarding.masked')}</p>
                <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-white/70 p-2 font-mono text-[11px] text-slate-800">
                  {failure.report}
                </pre>
              </details>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void copy(verdict)}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 font-medium underline hover:bg-amber-100"
                >
                  <Copy size={12} />
                  {copied === verdict.forwarder ? t('forwarding.copied') : t('forwarding.copy')}
                </button>
                <a
                  href={issueUrl(verdict, __APP_VERSION__)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1 rounded-lg bg-amber-900 px-2.5 py-1 font-medium text-white hover:bg-amber-800"
                >
                  <ExternalLink size={12} />
                  {t('forwarding.reportIssue')}
                </a>
              </div>
            </div>
          )
        })}
      </div>
    </details>
  )
}
