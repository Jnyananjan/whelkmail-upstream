import { isIpAddress } from './headers'

/** The address as 32-bit groups of bits (one for IPv4, four for IPv6), or null. */
function words(address: string): { v6: boolean; bits: number[] } | null {
  if (!isIpAddress(address)) {
    return null
  }
  if (!address.includes(':')) {
    const octets = address.split('.').map(Number)
    return { v6: false, bits: [((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0] }
  }
  let text = address.toLowerCase().replace(/^ipv6:/, '')
  // An IPv4 tail stands for the last two groups.
  const tail = text.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
  if (tail) {
    const [a, b, c, d] = tail.slice(1).map(Number)
    text = `${text.slice(0, tail.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const [head, rest] = text.split('::')
  const left = head ? head.split(':') : []
  const right = rest ? rest.split(':') : []
  const groups = [...left, ...Array(8 - left.length - right.length).fill('0'), ...right].map((group) => parseInt(group, 16))
  const bits: number[] = []
  for (let i = 0; i < 8; i += 2) {
    bits.push(((groups[i] << 16) | groups[i + 1]) >>> 0)
  }
  return { v6: true, bits }
}

/**
 * Whether `address` is inside `range` (`192.0.2.0/24`, `2001:db8::/32`). A
 * malformed range, such as one with a missing, non-numeric or too long prefix,
 * matches nothing.
 */
export function inRange(address: string, range: string): boolean {
  const parts = range.split('/')
  if (parts.length !== 2 || !/^\d{1,3}$/.test(parts[1])) {
    return false
  }
  const ip = words(address)
  const net = words(parts[0])
  if (!ip || !net || ip.v6 !== net.v6 || Number(parts[1]) > (net.v6 ? 128 : 32)) {
    return false
  }
  let remaining = Number(parts[1])
  for (let i = 0; i < ip.bits.length && remaining > 0; i++) {
    const take = Math.min(remaining, 32)
    const mask = take === 32 ? 0xffffffff : ~(0xffffffff >>> take) >>> 0
    if (((ip.bits[i] & mask) >>> 0) !== ((net.bits[i] & mask) >>> 0)) {
      return false
    }
    remaining -= take
  }
  return true
}
