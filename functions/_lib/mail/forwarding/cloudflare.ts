import { domainOf } from '../../../../shared/from-address'
import { type AuthResult, type AuthResults, dkimDomain, parseReceived } from './headers'
import type { Forwarder, ForwarderContext, ForwarderRecord, ReceivingHop } from './index'
import { inRange } from './ip'

/**
 * Cloudflare Email Routing as a forwarder.
 *
 * Read from the receiving server's hop, a forwarded message looks like this:
 *
 *   Received: from x.cloudflare-email.net (x.cloudflare-email.net. [104.30.x.x]) by <receiver>   the hop
 *   Authentication-Results: <receiver>; dkim=pass header.i=@<zone> header.s=cf2024-1;
 *     dkim=pass header.i=@cloudflare-email.net header.s=cf2024-1; spf=pass smtp.mailfrom=…@<zone>
 *   DKIM-Signature: d=<zone>; s=cf2024-1; …       Cloudflare's block: neither signature covers
 *   DKIM-Signature: d=cloudflare-email.net; …      X-Forwarded-For or Received
 *   X-Forwarded-To: <destination>
 *   X-Forwarded-For: <alias> <destination>
 *   Received: from <sender> (<ip>) by cloudflare-email.net (cloudflare) id … for <alias>
 *   …                                              the sender's headers, where forgeries go
 *
 * The envelope sender is on the zone: `cfbounces+…@<zone>`, or an SRS address
 * (`SRS0=…@<zone>`) for mail from elsewhere. Cloudflare Email Sending uses the
 * same IP range from `*.cloudflare-smtp.net`, so the range alone doesn't show a
 * forward.
 *
 * The values below are what the checks depend on; update them here if
 * Cloudflare changes its servers, addresses or signing key.
 */

/** Cloudflare's email servers, from `_spf.mx.cloudflare.net`. */
const CLOUDFLARE_RANGES = ['104.30.0.0/19', '2405:8100:c000::/38']

/** Host name of Email Routing: its servers' reverse DNS suffix, and the `by` name of its own `Received`. */
const ROUTING_HOST = 'cloudflare-email.net'

/** Selector Cloudflare signs with, as the zone and as itself. */
const SELECTOR = 'cf2024-1'

/** Cloudflare's own signing domains, for Email Routing and Email Sending. */
const CLOUDFLARE_DKIM_DOMAINS = ['cloudflare-email.net', 'cloudflare-smtp.net']

const inCloudflareRange = (ip: string | null): boolean => ip !== null && CLOUDFLARE_RANGES.some((range) => inRange(ip, range))

const isRoutingHost = (host: string | null): boolean => host !== null && host.endsWith(`.${ROUTING_HOST}`)

const cloudflareSigned = (result: AuthResult): boolean =>
  result.method === 'dkim' && result.result === 'pass' && result.props['header.s']?.toLowerCase() === SELECTOR

/**
 * Signs of Email Routing, any of which marks the message as Cloudflare's: the
 * receiving server's hop is from Cloudflare, Email Routing's own `Received`
 * appears anywhere, or the receiving server saw a passing Cloudflare signature
 * for a domain other than Cloudflare's own. Every domain is then governed.
 */
function identify({ headers, hop }: ForwarderContext): { scope: string[] | null } | undefined {
  const fromCloudflare = hop !== null && (inCloudflareRange(hop.received.ip) || isRoutingHost(hop.received.host))
  const routingHop = headers.some((header) => header.key === 'received' && parseReceived(header.value).by === ROUTING_HOST)
  const zoneSigned =
    hop?.authResults?.results.some((result) => {
      const domain = dkimDomain(result)
      return cloudflareSigned(result) && domain !== null && !CLOUDFLARE_DKIM_DOMAINS.includes(domain)
    }) ?? false
  return fromCloudflare || routingHop || zoneSigned ? { scope: null } : undefined
}

/** The zone the forward is tied to: the domain of the envelope sender, when SPF passed. */
function zoneOf(authResults: AuthResults): string | null {
  const spf = authResults.results.find((result) => result.method === 'spf')
  const mailFrom = spf?.result === 'pass' ? spf.props['smtp.mailfrom'] : undefined
  const zone = mailFrom ? domainOf(mailFrom).replace(/\.$/, '') : ''
  return zone === '' ? null : zone
}

/**
 * Email Routing's record of the alias. Every check reads only what the
 * receiving server wrote, or the header directly below its hop:
 *
 * - the hop is from Cloudflare's range and its reverse DNS is Email Routing's;
 * - SPF passed, and the envelope sender's domain is the zone;
 * - Cloudflare's signatures as the zone and as Email Routing passed;
 * - the first `Received` below the hop is Email Routing's, and its `for`
 *   address is the alias.
 */
function validate({ headers, hop }: ForwarderContext & { hop: ReceivingHop }): ForwarderRecord | null {
  if (!inCloudflareRange(hop.received.ip) || !isRoutingHost(hop.received.host) || !hop.authResults) {
    return null
  }
  const zone = zoneOf(hop.authResults)
  if (!zone) {
    return null
  }
  const signed = (domain: string) => hop.authResults!.results.some((result) => cloudflareSigned(result) && dkimDomain(result) === domain)
  if (!signed(zone) || !signed(ROUTING_HOST)) {
    return null
  }
  const below = headers.slice(hop.index + 1).find((header) => header.key === 'received')
  const routing = below ? parseReceived(below.value) : null
  if (routing?.by !== ROUTING_HOST || !routing.for) {
    return null
  }
  return { alias: routing.for, domain: zone }
}

export const cloudflare: Forwarder = { id: 'cloudflare', identify, validate }
