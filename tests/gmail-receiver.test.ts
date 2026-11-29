import { describe, expect, it } from 'vitest'
import { findReceivingHop } from '../functions/_lib/mail/forwarding'
import { gmail } from '../functions/_lib/mail/forwarding/gmail'
import { parseHeaders } from '../functions/_lib/mail/parse'

// Gmail's headers from real messages, top down, with addresses replaced and
// signatures, ARC seals and unrelated headers left out.
const top = [
  'Delivered-To: me@gmail.example',
  'Received: by 2002:a05:6376:e0d0:b0:640:a071:94ef with SMTP id h16csp11640431gdt; Sun, 29 Nov 2026 05:42:09 -0800 (PST)',
  'X-Received: by 2002:a05:6820:c2d3:20b0:71a:fb85:d05b with SMTP id 006d021491bc7-71b39501d97mr18398469eaf.54.1795959729388; Sun, 29 Nov 2026 05:42:09 -0800 (PST)',
  'ARC-Authentication-Results: i=2; mx.google.com; dkim=pass header.i=@sender.example header.s=s1',
]

const message = (...lines: string[]) => parseHeaders([...lines, 'Subject: test', '', ''].join('\r\n'))

// Gmail to Gmail: Google's own outbound server, over SMTPS.
const gmailToGmail = [
  ...top,
  'Return-Path: <friend@gmail.example>',
  'Received: from mail-sor-f41.google.com (mail-sor-f41.google.com. [209.85.220.41]) by mx.google.com with SMTPS id 006d021491bc7-71b38286927sor4851379eaf.3.2026.11.29.05.42.09 for <me@gmail.example> (Google Transport Security); Sun, 29 Nov 2026 05:42:09 -0800 (PST)',
  'Received-SPF: pass (google.com: domain of friend@gmail.example designates 209.85.220.41 as permitted sender) client-ip=209.85.220.41;',
  'Authentication-Results: mx.google.com; dkim=pass header.i=@gmail.example header.s=20260707 header.b=n3xJOaYZ; spf=pass (google.com: domain of friend@gmail.example designates 209.85.220.41 as permitted sender) smtp.mailfrom=friend@gmail.example; dmarc=pass (p=NONE sp=QUARANTINE dis=NONE) header.from=gmail.example',
  'X-Received: by 2002:a05:6820:612:b0:71b:5ec8:ce32 with SMTP id 006d021491bc7-71b5ec8d12cmr18107224eaf.65.1795959729023; Sun, 29 Nov 2026 05:42:09 -0800 (PST)',
  'From: Friend <friend@gmail.example>',
]

// Outlook.com, connecting over IPv6, with Microsoft's own hops below.
const outlook = [
  ...top,
  'Return-Path: <me@hotmail.example>',
  'Received: from LO2P265CU024.outbound.protection.outlook.com (mail-uksouthazolkn190110001.outbound.protection.outlook.com. [2a01:111:f403:d204::1]) by mx.google.com with ESMTPS id 956f58d0204a3-67df33e0b61si13458694d50.207.2026.11.29.05.52.28 for <me@gmail.example> (version=TLS1_3 cipher=TLS_AES_256_GCM_SHA384 bits=256/256); Sun, 29 Nov 2026 05:52:28 -0800 (PST)',
  'Received-SPF: pass (google.com: domain of me@hotmail.example designates 2a01:111:f403:d204::1 as permitted sender) client-ip=2a01:111:f403:d204::1;',
  'Authentication-Results: mx.google.com; dkim=pass header.i=@hotmail.example header.s=selector1 header.b=j19rVA5m; arc=pass (i=1); spf=pass smtp.mailfrom=me@hotmail.example; dmarc=pass (p=NONE sp=NONE dis=NONE) header.from=hotmail.example',
  'ARC-Authentication-Results: i=1; mx.microsoft.com 1; spf=none; dmarc=none; dkim=none; arc=none',
  'Received: from LO2P265MB3167.GBRP265.PROD.OUTLOOK.COM (2603:10a6:600:163::10) by LO0P265MB7224.GBRP265.PROD.OUTLOOK.COM (2603:10a6:600:334::13) with Microsoft SMTP Server id 15.21.662.12; Sun, 29 Nov 2026 13:52:27 +0000',
  'From: Me <me@hotmail.example>',
]

// Forwarded by Cloudflare Email Routing: Gmail adds X-Forwarded-Encrypted above
// its hop, and Cloudflare's own block follows Gmail's verdict.
const cloudflare = [
  'Delivered-To: me@gmail.example',
  'Received: by 2002:a05:6376:e0d0:b0:640:a071:94ef with SMTP id h16csp7865292gdt; Thu, 26 Nov 2026 15:00:21 -0800 (PST)',
  'X-Forwarded-Encrypted: i=3; AAAAexampleexampleexampleexample==@gmail.example',
  'X-Received: by 2002:a05:600c:e41a:b0:4bb:9959:54b8 with SMTP id 5b1f17b1804b1-4bb9959552emr253015545e9.32.1795734021315; Thu, 26 Nov 2026 15:00:21 -0800 (PST)',
  'Return-Path: <cfbounces+ndrdrop@mydomain.example>',
  'Received: from ba-bcc.cloudflare-email.net (ba-bcc.cloudflare-email.net. [104.30.10.122]) by mx.google.com with ESMTPS id ffacd0b85a97d-4ab68311030si43958054f8f.29.2026.11.26.15.00.20 for <me@gmail.example> (version=TLS1_3 cipher=TLS_AES_128_GCM_SHA256 bits=128/128); Thu, 26 Nov 2026 15:00:21 -0800 (PST)',
  'Received-SPF: pass (google.com: domain of cfbounces+ndrdrop@mydomain.example designates 104.30.10.122 as permitted sender) client-ip=104.30.10.122;',
  'Authentication-Results: mx.google.com; dkim=pass header.i=@mydomain.example header.s=cf2024-1 header.b=Jl6J8N9X; spf=pass (google.com: domain of cfbounces+ndrdrop@mydomain.example designates 104.30.10.122 as permitted sender) smtp.mailfrom=cfbounces+ndrdrop@mydomain.example',
  'X-Forwarded-To: me@gmail.example',
  'X-Forwarded-For: proxmox@mydomain.example me@gmail.example',
  'Received: from bg-bag.cloudflare-smtp.net (104.30.16.106) by cloudflare-email.net (cloudflare) id pnimie3TT1Z5 for <proxmox@mydomain.example>; Thu, 26 Nov 2026 23:00:20 +0000',
  'Authentication-Results: mx.cloudflare.net; dkim=pass header.d=notifications.mydomain.example header.s=cf-bounce',
  'From: "Proxmox Backup" <pbs.noreply@notifications.mydomain.example>',
]

// A newsletter sent over UTF8SMTPS, with the sender's own hops below.
const newsletter = [
  ...top,
  'Return-Path: <bounce+b6d03d.94ce230-me=gmail.example@creator.patreon.example>',
  'Received: from 201-192.static.patreon.example (201-192.static.patreon.example. [161.38.201.192]) by mx.google.com with UTF8SMTPS id d9443c01a7336-2f03f172167si522278835ad.111.2026.11.27.10.10.28 for <me@gmail.example> (version=TLS1_2 cipher=ECDHE-ECDSA-AES128-GCM-SHA256 bits=128/128); Fri, 27 Nov 2026 10:10:28 -0800 (PST)',
  'Received-SPF: pass (google.com: domain of bounce+b6d03d.94ce230-me=gmail.example@creator.patreon.example designates 161.38.201.192 as permitted sender) client-ip=161.38.201.192;',
  'Authentication-Results: mx.google.com; dkim=pass header.i=@creator.patreon.example header.s=pdk1 header.b=JmtrpruN; spf=pass smtp.mailfrom="bounce+b6d03d.94ce230-me=gmail.example@creator.patreon.example"',
  'Received: by 345e3456b784c21e4e0e644a573a5f79cbdc2ab2f1fd5f96e4eaa9c47f00d45b with HTTP id 6b09c794300d2d7c299d8e5b; Fri, 27 Nov 2026 18:10:28 GMT',
  'From: Creator <creator@creator.patreon.example>',
]

// Sent from Yahoo and Infomaniak, from samples shared in #10. Only Gmail's hop
// and verdict were shared, so Gmail's internal hops above them are the ones
// from the other samples.
const yahoo = [
  ...top,
  'Return-Path: <me@yahoo.example>',
  'Received: from sonic310-11.consmr.mail.ir2.yahoo.com (sonic310-11.consmr.mail.ir2.yahoo.com. [77.238.177.32]) by mx.google.com with ESMTPS id ffacd0b85a97d-4b3d5f16510si40098305f8f.342.2026.11.29.08.43.49 for <me@gmail.example> (version=TLS1_3 cipher=TLS_AES_128_GCM_SHA256 bits=128/128); Sun, 29 Nov 2026 08:43:49 -0800 (PST)',
  'Received-SPF: pass (google.com: domain of me@yahoo.example designates 77.238.177.32 as permitted sender) client-ip=77.238.177.32;',
  'Authentication-Results: mx.google.com; dkim=pass header.i=@yahoo.example header.s=s2048 header.b=fu7ZIhBE; spf=pass (google.com: domain of me@yahoo.example designates 77.238.177.32 as permitted sender) smtp.mailfrom=me@yahoo.example; dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=yahoo.example',
  'From: Me <me@yahoo.example>',
]

const infomaniak = [
  ...top,
  'Return-Path: <me@ikmail.example>',
  'Received: from smtp-bc0d.mail.infomaniak.ch (smtp-bc0d.mail.infomaniak.ch. [45.157.188.13]) by mx.google.com with ESMTPS id ffacd0b85a97d-4ab7343e0desi61980572f8f.418.2026.11.29.08.44.34 for <me@gmail.example> (version=TLS1_3 cipher=TLS_AES_256_GCM_SHA384 bits=256/256); Sun, 29 Nov 2026 08:44:35 -0800 (PST)',
  'Received-SPF: pass (google.com: domain of me@ikmail.example designates 45.157.188.13 as permitted sender) client-ip=45.157.188.13;',
  'Authentication-Results: mx.google.com; dkim=pass header.i=@ikmail.example header.s=20210927 header.b=BSAWeiHc; spf=pass (google.com: domain of me@ikmail.example designates 45.157.188.13 as permitted sender) smtp.mailfrom=me@ikmail.example; dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=ikmail.example',
  'From: Me <me@ikmail.example>',
]

describe('Gmail receiver', () => {
  it.each([
    ['Gmail to Gmail', gmailToGmail, 5, 'mail-sor-f41.google.com', '209.85.220.41', 'gmail.example'],
    ['Outlook.com over IPv6', outlook, 5, 'mail-uksouthazolkn190110001.outbound.protection.outlook.com', '2a01:111:f403:d204::1', 'hotmail.example'],
    ['a Cloudflare Email Routing forward', cloudflare, 5, 'ba-bcc.cloudflare-email.net', '104.30.10.122', 'mydomain.example'],
    ['a newsletter over UTF8SMTPS', newsletter, 5, '201-192.static.patreon.example', '161.38.201.192', 'creator.patreon.example'],
    ['Yahoo', yahoo, 5, 'sonic310-11.consmr.mail.ir2.yahoo.com', '77.238.177.32', 'yahoo.example'],
    ['Infomaniak', infomaniak, 5, 'smtp-bc0d.mail.infomaniak.ch', '45.157.188.13', 'ikmail.example'],
  ])('finds the hop and verdict of %s', async (_name, lines, index, host, ip, dkimDomain) => {
    const headers = (await message(...lines)).headers
    const hop = gmail.findHop(headers)
    expect(hop).toMatchObject({ receiver: 'gmail', index, received: { host, ip, by: 'mx.google.com' } })
    expect(headers[hop!.index].key).toBe('received')
    expect(hop!.authResults).toMatchObject({ authservId: 'mx.google.com' })
    expect(hop!.authResults!.results[0]).toMatchObject({ method: 'dkim', result: 'pass', props: { 'header.i': `@${dkimDomain}` } })
  })

  it('is the registered receiver', async () => {
    expect(findReceivingHop((await message(...cloudflare)).headers)?.receiver).toBe('gmail')
  })

  it('reads the topmost hop, not a forged one lower down', async () => {
    const forged = [
      ...gmailToGmail.slice(0, -1),
      'Received: from mail.mydomain.example (mail.mydomain.example. [192.0.2.1]) by mx.google.com with ESMTPS id x for <me@gmail.example>; date',
      'Authentication-Results: mx.google.com; dkim=pass header.i=@mydomain.example header.s=s1',
      'From: Friend <friend@gmail.example>',
    ]
    const hop = gmail.findHop((await message(...forged)).headers)
    expect(hop?.received.ip).toBe('209.85.220.41')
    expect(hop?.authResults?.results[0].props['header.i']).toBe('@gmail.example')
  })

  it("doesn't read a sender's verdict below Gmail's", async () => {
    const forged = [
      ...gmailToGmail.slice(0, 8),
      'Authentication-Results: mx.google.com; dkim=pass header.i=@mydomain.example header.s=s1',
      ...gmailToGmail.slice(8),
    ]
    const hop = gmail.findHop((await message(...forged)).headers)
    expect(hop?.authResults?.results[0].props['header.i']).toBe('@gmail.example')
  })

  it('gives no hop when the first verdict below it is not Gmail’s', async () => {
    const lines = gmailToGmail.map((line) =>
      line.startsWith('Authentication-Results:') ? 'Authentication-Results: mx.mydomain.example; dkim=pass header.i=@mydomain.example' : line,
    )
    expect(gmail.findHop((await message(...lines)).headers)).toBeNull()
  })

  it('gives no hop without a verdict before the next Received', async () => {
    const lines = outlook.filter((line) => !line.startsWith('Authentication-Results:'))
    expect(gmail.findHop((await message(...lines)).headers)).toBeNull()
  })

  it("gives no hop when another server's hop is above Gmail's", async () => {
    // As for mail fetched or imported from another mailbox.
    const lines = [
      top[0],
      'Received: from pop.other.example (pop.other.example. [198.51.100.1]) by mail.other.example with POP3 id y; date',
      ...gmailToGmail.slice(1),
    ]
    expect(gmail.findHop((await message(...lines)).headers)).toBeNull()
  })

  it.each([
    ['an LMTP delivery by an IPv4 server', 'Received: by 192.0.2.10 with LMTP id y; date'],
    ['an IPv6 server using another protocol', 'Received: by 2001:db8::10 with LMTP id y; date'],
    ['a local transport with no HELO', 'Received: from (local transport) sender.example by 192.0.2.10 with SMTP id y; date'],
    ['a from clause before an IPv6 by name', 'Received: from sender.example by 2001:db8::10 with SMTP id y; date'],
  ])("doesn't take %s for one of Gmail's internal hops", async (_name, trace) => {
    const lines = [top[0], trace, ...gmailToGmail.slice(1)]
    expect(gmail.findHop((await message(...lines)).headers)).toBeNull()
  })

  it("gives no hop when the first hop isn't Gmail's", async () => {
    const lines = [
      'Received: from mail.mydomain.example (mail.mydomain.example. [192.0.2.1]) by mx.mydomain.example with ESMTPS id z; date',
      'Authentication-Results: mx.mydomain.example; dkim=pass header.i=@mydomain.example',
    ]
    expect(gmail.findHop((await message(...lines)).headers)).toBeNull()
  })

  it('gives no hop without a recorded IP or any hop at all', async () => {
    const noIp = gmailToGmail.map((line) =>
      line.includes('by mx.google.com') ? 'Received: from mail-sor-f41.google.com by mx.google.com with SMTPS id a; date' : line,
    )
    expect(gmail.findHop((await message(...noIp)).headers)).toBeNull()
    expect(gmail.findHop((await message('Delivered-To: me@gmail.example', top[1])).headers)).toBeNull()
  })
})
