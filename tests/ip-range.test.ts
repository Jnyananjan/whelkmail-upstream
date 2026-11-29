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

  it.each(['104.30.0.0/bogus', '104.30.0.0', '104.30.0.0/', '104.30.0.0/-1', '104.30.0.0/33', '104.30.0.0/1.5', '104.30.0.0/19/1', '2405:8100:c000::/129', 'bogus/19'])(
    'matches nothing with the malformed range %s',
    (range) => {
      expect(inRange('198.51.100.7', range)).toBe(false)
      expect(inRange('104.30.8.10', range)).toBe(false)
      expect(inRange('2405:8100:c000::1', range)).toBe(false)
    },
  )

  it('accepts the full range of prefix lengths', () => {
    expect(inRange('198.51.100.7', '0.0.0.0/0')).toBe(true)
    expect(inRange('104.30.8.10', '104.30.8.10/32')).toBe(true)
    expect(inRange('104.30.8.11', '104.30.8.10/32')).toBe(false)
    expect(inRange('2405:8100:c000::1', '2405:8100:c000::1/128')).toBe(true)
    expect(inRange('2405:8100:c000::2', '2405:8100:c000::1/128')).toBe(false)
  })

  it("doesn't match across address families or invalid addresses", () => {
    expect(inRange('104.30.8.10', '2405:8100:c000::/38')).toBe(false)
    expect(inRange('2405:8100:c000::1', '104.30.0.0/19')).toBe(false)
    expect(inRange('104.30.8.256', '104.30.0.0/19')).toBe(false)
  })
})
