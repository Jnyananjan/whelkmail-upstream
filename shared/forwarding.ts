/**
 * Forwarder verdicts, as the server computes them (`forwardingVerdicts()` in
 * `functions/_lib/mail/forwarding`) and the reply alias pickers apply them.
 */

/** Why a forwarder's checks failed, for the notice on the message. */
export interface ForwarderFailure {
  /**
   * The check that failed, such as `hop`, `spf` or `routing-received`. Codes
   * are the forwarder's own, plus `receiver` (no receiver recognised the
   * receiving server's hop) and `alias-domain` (the alias isn't on the domain
   * the hop is tied to).
   */
  check: string
  /** What the check found instead, masked, when there's something useful to show. */
  detail: string | null
  /** Id of the receiver that recognised the receiving server's hop, or null. */
  receiver: string | null
  /**
   * The headers the checks read, one per line, with addresses, the user's
   * domains, other IP addresses and delivery ids masked and signatures cut,
   * ready to be copied into a report.
   */
  report: string
}

export interface ForwarderVerdict {
  /** Forwarder id, such as `cloudflare`. */
  forwarder: string
  /**
   * Domains whose forwarding headers this verdict governs, lower case, or null
   * for every domain.
   */
  scope: string[] | null
  /**
   * The forwarder's validated record of the alias, or null when validation
   * failed or couldn't run. Null means no forwarding header in scope is trusted.
   */
  record: { alias: string; domain: string } | null
  /** Why validation failed. Only set when `record` is null. */
  failure?: ForwarderFailure
}

const domainOf = (email: string): string => {
  const at = email.lastIndexOf('@')
  return at === -1 ? '' : email.slice(at + 1).trim().toLowerCase()
}

/**
 * The forwarding addresses that are left once the forwarder verdicts are
 * applied, still in header order.
 *
 * An address on a domain that a verdict governs is kept only when every
 * governing verdict has a validated record of exactly that address. So once a
 * forwarder identifies a message, a lower header on the domain can't be
 * trusted on its own, even when the domain passes DKIM, and a failed
 * validation trusts none. The receiving mailbox's own address is left as it
 * is: the pickers handle it themselves. Without verdicts the list is unchanged.
 */
export function governedForwarded(forwarded: string[], verdicts: ForwarderVerdict[], receivingEmail = ''): string[] {
  if (verdicts.length === 0) {
    return forwarded
  }
  const receiving = receivingEmail.trim().toLowerCase()
  return forwarded.filter((email) => {
    const address = email.trim().toLowerCase()
    if (address === receiving) {
      return true
    }
    const domain = domainOf(address)
    const governing = verdicts.filter((verdict) => verdict.scope === null || verdict.scope.includes(domain))
    return governing.every((verdict) => verdict.record?.alias === address)
  })
}

/**
 * Failed verdicts that cost the message a forwarding address: a governed
 * address was dropped because the forwarder's checks failed. A failed verdict
 * that drops nothing, such as on mail sent directly through Cloudflare Email
 * Sending, changes nothing for the reply and isn't worth a notice.
 */
export function failedForwards(forwarded: string[], verdicts: ForwarderVerdict[], receivingEmail = ''): ForwarderVerdict[] {
  const receiving = receivingEmail.trim().toLowerCase()
  const addresses = forwarded.map((email) => email.trim().toLowerCase()).filter((email) => email !== '' && email !== receiving)
  return verdicts.filter(
    (verdict) =>
      verdict.record === null && addresses.some((email) => verdict.scope === null || verdict.scope.includes(domainOf(email))),
  )
}
