import type { Header } from 'postal-mime'
import { isIpAddress } from './headers'
import type { ReceivingHop } from './index'

/**
 * The diagnostic report for a failed forwarder check: the headers the checks
 * read, masked so the user can paste it into a public issue.
 *
 * Masked: every address's local part, every domain that isn't a known mail
 * provider's (the user's own domains, and anything the sender chose), and IP
 * addresses outside the forwarders' published ranges. Signature values are
 * cut. Provider host names, `by` names, selectors and authentication results
 * stay, as they're what a report needs.
 */

/** Headers a report includes; everything else is left out. */
const REPORTED = new Set([
  'received',
  'authentication-results',
  'arc-authentication-results',
  'received-spf',
  'dkim-signature',
  'x-forwarded-for',
  'x-forwarded-to',
  'return-path',
])

/** Mail providers' own domains, and their subdomains, which stay readable. */
const PROVIDER_DOMAINS = [
  'cloudflare-email.net',
  'cloudflare-email.org',
  'cloudflare-email.com',
  'cloudflare-smtp.net',
  'cloudflare-smtp.com',
  'cloudflare.net',
  'google.com',
  'gmail.com',
  'googlemail.com',
  '1e100.net',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'yahoo.com',
  'proton.me',
  'protonmail.com',
  'protonmail.ch',
  'infomaniak.com',
  'infomaniak.ch',
  'ikmail.com',
]

/** Local parts that say nothing about the user. */
const PUBLIC_LOCAL_PARTS = new Set(['postmaster', 'mailer-daemon'])

/** How many `Received` headers a report covers when no receiver recognised the hop. */
const UNRECOGNISED_RECEIVED = 3

const isProviderDomain = (domain: string): boolean =>
  PROVIDER_DOMAINS.some((provider) => domain === provider || domain.endsWith(`.${provider}`))

/**
 * The part of a domain its owner registered, roughly: the last two labels, or
 * three under a two-letter country code with a short second level (`co.uk`).
 */
function registeredDomain(domain: string): string {
  const labels = domain.split('.')
  const keep = labels.length > 2 && labels.at(-1)!.length === 2 && labels.at(-2)!.length <= 3 ? 3 : 2
  return labels.slice(-keep).join('.')
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// An address, with the characters a local part may hold. A property key in
// front of it (`smtp.mailfrom=`, `header.i=`) is split off before masking.
const ADDRESS = /([A-Za-z0-9._%+=!#$&'*/?^`{|}~-]*)@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g
const PROPERTY_KEY = /^(?:[a-z0-9_-]+\.)?[a-z0-9_.-]+=/i
// Domains named on their own: DKIM `d=`, and properties of results.
const DOMAIN_PROPERTY = /\b(?:d|header\.d|header\.from|spfdomain|dkdomain|fromdomain)=([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/gi
const IPV4 = /(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?![\w.])/g
const IPV6 = /(?<![\w:.])(?:[0-9a-f]{0,4}:){2,7}(?:[0-9a-f]{1,4}|\d{1,3}(?:\.\d{1,3}){3})?(?![\w:])/gi

class Masker {
  private readonly domains = new Map<string, string>()
  private readonly locals = new Map<string, string>()
  private readonly keepIp: (ip: string) => boolean

  constructor(keepIp: (ip: string) => boolean) {
    this.keepIp = keepIp
  }

  /** Registers the domains in `texts`, so each is masked the same way everywhere. */
  learn(texts: string[]): void {
    for (const text of texts) {
      for (const [, , domain] of text.matchAll(ADDRESS)) {
        this.learnDomain(domain)
      }
      for (const [, domain] of text.matchAll(DOMAIN_PROPERTY)) {
        this.learnDomain(domain)
      }
    }
  }

  private learnDomain(value: string): void {
    const domain = value.toLowerCase().replace(/\.$/, '')
    if (isProviderDomain(domain)) {
      return
    }
    const registered = registeredDomain(domain)
    if (!this.domains.has(registered)) {
      this.domains.set(registered, `domain${this.domains.size + 1}.example`)
    }
  }

  mask(text: string): string {
    let masked = text
      // Signature values: long, and of no use in a report.
      .replace(/(^|[\s;])(bh?)=[^;]*/g, '$1$2=…')
      .replace(/\bheader\.b=(?:"[^"]*"|[^\s;]+)/gi, 'header.b=…')
    // Longest first, so a domain inside another is handled with it.
    for (const [domain, placeholder] of [...this.domains].sort(([a], [b]) => b.length - a.length)) {
      masked = masked.replace(new RegExp(`(?<![A-Za-z0-9-])${escape(domain)}(?![A-Za-z0-9-])`, 'gi'), placeholder)
    }
    masked = masked.replace(ADDRESS, (_match, local: string, domain: string) => {
      const key = local.match(PROPERTY_KEY)?.[0] ?? ''
      return `${key}${this.maskLocal(local.slice(key.length))}@${domain}`
    })
    return masked
      .replace(IPV4, (ip) => (!isIpAddress(ip) || this.keepIp(ip) ? ip : 'ipv4'))
      .replace(IPV6, (ip) => (!isIpAddress(ip) || this.keepIp(ip) ? ip : 'ipv6'))
  }

  private maskLocal(local: string): string {
    if (local === '' || PUBLIC_LOCAL_PARTS.has(local.toLowerCase())) {
      return local
    }
    const key = local.toLowerCase()
    if (!this.locals.has(key)) {
      this.locals.set(key, `user${this.locals.size + 1}`)
    }
    // Keep the shape of a forwarder's envelope sender, which the checks read.
    const prefix = local.match(/^(?:srs[01]=|cfbounces\+)/i)?.[0] ?? ''
    return `${prefix}${this.locals.get(key)}`
  }
}

/**
 * The headers the checks read: from the receiving server's hop down to the
 * first `Received` below it, or, without a recognised hop, the top of the
 * message down to its third `Received`.
 */
function reportedHeaders(headers: Header[], hop: ReceivingHop | null): Header[] {
  let slice: Header[]
  if (hop) {
    const below = headers.findIndex((header, index) => index > hop.index && header.key === 'received')
    slice = headers.slice(hop.index, below === -1 ? undefined : below + 1)
  } else {
    let seen = 0
    const end = headers.findIndex((header) => header.key === 'received' && ++seen === UNRECOGNISED_RECEIVED)
    slice = headers.slice(0, end === -1 ? undefined : end + 1)
  }
  return slice.filter((header) => REPORTED.has(header.key))
}

export interface FailureReport {
  detail: string | null
  report: string
}

/** The masked report for a failed check, and its masked detail. */
export function failureReport({
  headers,
  hop,
  forwarder,
  check,
  detail,
  keepIp,
}: {
  headers: Header[]
  hop: ReceivingHop | null
  forwarder: string
  check: string
  detail: string | null
  keepIp: (ip: string) => boolean
}): FailureReport {
  const lines = reportedHeaders(headers, hop).map(
    (header) => `${header.originalKey ?? header.key}: ${header.value.replace(/\s+/g, ' ').trim()}`,
  )
  const masker = new Masker(keepIp)
  masker.learn([...lines, detail ?? ''])
  const maskedDetail = detail === null ? null : masker.mask(detail)
  const summary = [
    `Forwarder: ${forwarder}`,
    `Receiving server: ${hop?.receiver ?? 'not recognised'}`,
    `Failed check: ${check}${maskedDetail ? ` (${maskedDetail})` : ''}`,
  ]
  return { detail: maskedDetail, report: [...summary, '', ...lines.map((line) => masker.mask(line))].join('\n') }
}
