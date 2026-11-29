import { describe, expect, it } from 'vitest'
import { inRange } from '../functions/_lib/mail/forwarding/ip'

describe('inRange', () => {
  it('matches IPv4 and IPv6 addresses against a range', () => {
    expect(inRange('104.30.8.10', '104.30.0.0/19')).toBe(true)
    expect(inRange('104.30.31.255', '104.30.0.0/19')).toBe(true)
    expect(inRange('104.30.32.0', '104.30.0.0/19')).toBe(false)
    expect(inRange('2405:8100:c000::1', '2405:8100:c000::/38')).toBe(true)
    expect(inRange('2405:8100:c3ff:ffff::1', '2405:8100:c000::/38')).toBe(true)
    expect(inRange('2405:8100:c400::1', '2405:8100:c000::/38')).toBe(false)
    expect(inRange('::ffff:104.30.8.10', '::ffff:104.30.0.0/115')).toBe(true)
  })

  it("doesn't match across address families or invalid addresses", () => {
    expect(inRange('104.30.8.10', '2405:8100:c000::/38')).toBe(false)
    expect(inRange('2405:8100:c000::1', '104.30.0.0/19')).toBe(false)
    expect(inRange('104.30.8.256', '104.30.0.0/19')).toBe(false)
  })
})
