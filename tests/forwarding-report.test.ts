import type { Header } from 'postal-mime'
import { describe, expect, it } from 'vitest'
import { inRange } from '../functions/_lib/mail/forwarding/ip'
import { parseAuthResults, parseReceived } from '../functions/_lib/mail/forwarding/headers'
import { failureReport } from '../functions/_lib/mail/forwarding/report'

const header = (line: string): Header => {
  const at = line.indexOf(':')
  const originalKey = line.slice(0, at)
  return { key: originalKey.toLowerCase(), originalKey, value: line.slice(at + 1).trim() }
}

// Without a hop, the report covers the top of the message down to its third Received.
const report = (lines: string[], detail: string | null = null) =>
  failureReport({
    headers: lines.map(header),
    hop: null,
    detail,
    keepIp: (ip) => inRange(ip, '104.30.0.0/19') || inRange(ip, '2405:8100:c000::/38'),
  })

describe('failureReport masking', () => {
  it('masks quoted local parts, escapes included', () => {
    const { report: text } = report(['Return-Path: <"Alice Smith"@private.example>', 'X-Forwarded-For: "a\\"b c"@private.example me@gmail.com'])
    expect(text).not.toMatch(/Alice|Smith|a\\"b|private/)
    expect(text).toMatch(/^Return-Path: <user\d+@domain\d+\.example>$/m)
  })

  it('masks the whole local part of a bare address with an equals sign', () => {
    const { report: text } = report([
      'X-Forwarded-For: alice=notifications@private.example me@gmail.com',
      'Authentication-Results: mx.google.com; spf=pass smtp.mailfrom=bounce@private.example',
    ])
    expect(text).not.toMatch(/alice|notifications|bounce/)
    expect(text).toMatch(/smtp\.mailfrom=user\d+@domain\d+\.example/)
  })

  it('finds domains in quoted properties and around spaced assignments', () => {
    const { report: text } = report(['Authentication-Results: mx.google.com; dkim=pass header.d="private.example"; dmarc=pass header.from = secret.example'])
    expect(text).not.toMatch(/private|secret/)
    expect(text).toContain('header.d="domain')
  })

  it('masks host names and authserv-ids on domains no address names', () => {
    const { detail, report: text } = report(
      [
        'Received: from mail.private.example (mail.private.example. [192.0.2.1]) by mx.selfhosted.example with ESMTPS id 1; date',
        'Authentication-Results: mx.selfhosted.example; spf=pass smtp.helo=mail.private.example',
      ],
      'mail.private.example [192.0.2.1]',
    )
    expect(text).not.toMatch(/private|selfhosted|192\.0\.2\.1/)
    expect(text).not.toMatch(/\bmail\.|\bmx\.domain/)
    expect(text).toMatch(/^Authentication-Results: sub\d+\.domain\d+\.example; spf=pass smtp\.helo=sub\d+\.domain\d+\.example$/m)
    expect(detail).toMatch(/^sub\d+\.domain\d+\.example \[ipv4\]$/)
  })

  it('masks subdomain labels, keeping which name is under which', () => {
    const { report: text } = report([
      'Received-SPF: pass (google.com: domain of b1a@cf-bounce.notifications.private.example designates 104.30.16.106 as permitted sender)',
      'Authentication-Results: mx.google.com; dkim=pass header.i=@notifications.private.example; dmarc=pass header.from=notifications.private.example; dkim=pass header.i=@private.example',
    ])
    expect(text).not.toMatch(/notifications|cf-bounce|private/)
    const outer = text.match(/header\.from=(sub\d+)\.(domain\d+)\.example/)
    expect(outer).not.toBeNull()
    const [, label, domain] = outer!
    expect(text).toMatch(new RegExp(`@sub\\d+\\.${label}\\.${domain}\\.example designates`))
    expect(text).toContain(`header.i=@${label}.${domain}.example`)
    expect(text).toContain(`header.i=@${domain}.example`)
    expect(text).toContain('mx.google.com')
  })

  it('keeps providers, property keys and Cloudflare addresses readable', () => {
    const { report: text } = report([
      'Received: from i-ba.cloudflare-email.net (i-ba.cloudflare-email.net. [104.30.8.10]) by mx.google.com with ESMTPS id 1; date',
      'Authentication-Results: mx.google.com; dkim=pass header.i=@cloudflare-email.net header.s=cf2024-1',
    ])
    expect(text).toContain('from i-ba.cloudflare-email.net (i-ba.cloudflare-email.net. [104.30.8.10]) by mx.google.com')
    expect(text).toContain('dkim=pass header.i=@cloudflare-email.net header.s=cf2024-1')
  })

  it('masks IPv6 literals outside the ranges, after the IPv6: prefix too', () => {
    const { report: text } = report([
      'Received: from a.example ([IPv6:2001:db8::1234]) by mx.google.com with ESMTPS id 1; date',
      'Received: from b.cloudflare-email.net ([IPv6:2405:8100:c000::1]) by mx.google.com with ESMTPS id 2; date',
    ])
    expect(text).not.toContain('2001:db8')
    expect(text).toContain('[IPv6:ipv6]')
    expect(text).toContain('[IPv6:2405:8100:c000::1]')
  })

  it("cuts DKIM's copied headers and spaced signature values", () => {
    const { report: text } = report([
      'DKIM-Signature: v=1; a=rsa-sha256; d=gmail.com; s=s1; z=From:Alice=20Smith=20<alice@private.example>|To:bob@gmail.com; bh = YWJj; b = ZGVm',
      'Authentication-Results: mx.google.com; dkim=pass header.i=@gmail.com header.b = "WVdKag"',
    ])
    expect(text).not.toMatch(/Alice|alice|bob|YWJj|ZGVm|WVdKag/)
    expect(text).toContain('z=…;')
    expect(text).toContain('header.b=…')
  })

  it('masks a quoted local part right after an authentication property', () => {
    const { report: text } = report(['Authentication-Results: mx.google.com; spf=pass smtp.mailfrom="Alice Smith"@private.example; dkim=pass header.i="Bob"@private.example'])
    expect(text).not.toMatch(/Alice|Bob|private/)
    expect(text).toMatch(/smtp\.mailfrom=user\d+@domain\d+\.example; dkim=pass header\.i=user\d+@domain\d+\.example/)
  })

  it('masks internationalised local parts and addresses on domain literals', () => {
    const { report: text } = report(['X-Forwarded-For: 用户@gmail.com alice@[192.0.2.1] josé@exämple.de'])
    expect(text).not.toMatch(/用户|alice|192\.0\.2\.1|josé|exämple/)
    expect(text).toMatch(/^X-Forwarded-For: user\d+@gmail\.com user\d+@\[ipv4\] user\d+@domain\d+\.example$/m)
  })

  it('masks a whole IPv6 address with a dotted IPv4 tail', () => {
    const { report: text } = report(['Received: from a.example ([2001:db8:abcd:1234::192.0.2.1]) by mx.google.com with SMTP id 1; date', 'Received: from b.example ([IPv6:2001:db8:abcd:1234::192.0.2.1]) by mx.google.com with SMTP id 2; date'])
    expect(text).not.toMatch(/2001|abcd|192\.0\.2|\.2\.1/)
    expect(text).toContain('([ipv6])')
    expect(text).toContain('([IPv6:ipv6])')
  })

  it("masks the sender's own DKIM selectors, keeping Cloudflare's and generic ones", () => {
    const { report: text } = report([
      'Authentication-Results: mx.google.com; dkim=pass header.i=@a.example header.s=alice-laptop; dkim=pass header.i=@cloudflare-email.net header.s=cf2024-1; dkim=pass header.i=@gmail.com header.s=20260707; dkim=pass header.i=@b.example header.s=selector1',
      'DKIM-Signature: v=1; a=rsa-sha256; s=alice-laptop; d=a.example; bh=x; b=y',
    ])
    expect(text).not.toContain('alice-laptop')
    expect(text).toContain('header.s=selector-1;')
    expect(text).toContain('s=selector-1; d=')
    expect(text).toMatch(/header\.s=cf2024-1.*header\.s=20260707.*header\.s=selector1/)
  })

  it("keeps a rotated Cloudflare selector, and a provider's only when the receiving server verified it", () => {
    const { report: text } = report([
      'Authentication-Results: mx.google.com; dkim=fail header.i=@private.example header.s=cf2025-1; dkim=pass header.i=@cloudflare-email.net header.s=cf2025-1; dkim=pass header.d=protonmail.com header.s=protonmail3; dkim=pass header.i=@private.example header.s=homelab',
      'DKIM-Signature: v=1; a=rsa-sha256; s=custom-key; d=google.com; bh=x; b=y',
    ])
    expect(text).toContain('header.s=cf2025-1; dkim=pass header.i=@cloudflare-email.net header.s=cf2025-1')
    // Without a receiving hop nothing is verified, so claims alone keep nothing readable.
    expect(text).not.toMatch(/protonmail3|custom-key|homelab/)
  })

  it('only treats the exact generic shapes as generic', () => {
    const { report: text } = report(['Authentication-Results: mx.google.com; dkim=pass header.i=@a.example header.s=07700900123; dkim=pass header.i=@a.example header.s=selector9; dkim=pass header.i=@a.example header.s=20260707; dkim=pass header.i=@a.example header.s=s2048'])
    expect(text).not.toMatch(/07700900123|selector9/)
    expect(text).toMatch(/header\.s=20260707.*header\.s=s2048/)
  })

  it('stays fast on long tokens', () => {
    const long = `${'a1-'.repeat(4000)}x`
    const started = Date.now()
    report([`Received: from ${long} (${long}.example [192.0.2.1]) by mx.google.com with ESMTPS id 1; date`, `X-Forwarded-For: ${long}@${long}.example`])
    expect(Date.now() - started).toBeLessThan(1000)
  })
})

describe('failureReport selectors with a receiving hop', () => {
  const lines = [
    'Received: from mail.protonmail.ch (mail.protonmail.ch. [185.70.43.1]) by mx.google.com with ESMTPS id 1; date',
    'Authentication-Results: mx.google.com; dkim=pass header.d=protonmail.com header.s=protonmail3; dkim=fail header.d=gmail.com header.s=alice-laptop',
    'DKIM-Signature: v=1; a=rsa-sha256; s=protonmail3; d=protonmail.com; bh=x; b=y',
    'DKIM-Signature: v=1; a=rsa-sha256; s=alice-laptop; d=gmail.com; bh=x; b=y',
    'DKIM-Signature: v=1; a=rsa-sha256; s=bob-desktop; d=google.com; bh=x; b=y',
  ]
  const headers = lines.map(header)
  const hop = {
    receiver: 'gmail',
    index: 0,
    received: parseReceived(headers[0].value),
    authResults: parseAuthResults(headers[1].value),
  }

  it("keeps a provider's selector only for a signature the receiving server passed", () => {
    const { report: text } = failureReport({ headers, hop, detail: null, keepIp: () => false })
    expect(text).toContain('header.s=protonmail3')
    expect(text).toContain('s=protonmail3; d=protonmail.com')
    expect(text).not.toMatch(/alice-laptop|bob-desktop/)
  })
})
