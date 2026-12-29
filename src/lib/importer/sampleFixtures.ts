import { ProcessSingleFileInput } from './fileImporter';

const SAMPLE_EML_CLOUD_AUG = `From: "NimbusCloud Billing" <billing@nimbuscloud.io>
To: alex@example.com
Subject: Your NimbusCloud Pro Monthly Receipt - August 2026
Date: Sat, 15 Aug 2026 09:00:00 +0000
Message-ID: <inv-2026-08-15@nimbuscloud.io>
MIME-Version: 1.0
Content-Type: text/html; charset="UTF-8"

<html>
  <body>
    <p>Thank you for your payment to NimbusCloud Inc.</p>
    <p>Invoice Number: INV-NC-8011</p>
    <p>Plan: NimbusCloud Pro Monthly Subscription (billed monthly)</p>
    <p>Amount Paid: $14.00 USD</p>
    <p>Next billing date: September 15, 2026</p>
    <p>To manage your plan or payment method, visit <a href="https://nimbuscloud.io/account/billing">Manage Billing Portal</a>.</p>
    <p>If you wish to cancel your subscription before the next renewal, use <a href="https://nimbuscloud.io/account/cancel-subscription">Cancel Subscription</a>.</p>
  </body>
</html>`;

const SAMPLE_EML_CLOUD_SEP = `From: "NimbusCloud Billing" <billing@nimbuscloud.io>
To: alex@example.com
Subject: Your NimbusCloud Pro Monthly Receipt - September 2026
Date: Tue, 15 Sep 2026 09:00:00 +0000
Message-ID: <inv-2026-09-15@nimbuscloud.io>
MIME-Version: 1.0
Content-Type: text/html; charset="UTF-8"

<html>
  <body>
    <p>Thank you for your payment to NimbusCloud Inc.</p>
    <p>Invoice Number: INV-NC-9042</p>
    <p>Plan: NimbusCloud Pro Monthly Subscription (billed monthly)</p>
    <p>Amount Paid: $14.00 USD</p>
    <p>Next billing date: October 15, 2026</p>
    <p>Cancel anytime at <a href="https://nimbuscloud.io/account/cancel-subscription">Cancel Subscription</a>.</p>
  </body>
</html>`;

const SAMPLE_EML_CLOUD_OCT_PRICE_UP = `From: "NimbusCloud Billing" <billing@nimbuscloud.io>
To: alex@example.com
Subject: Your NimbusCloud Pro Monthly Receipt - October 2026 (Updated Rate)
Date: Thu, 15 Oct 2026 09:00:00 +0000
Message-ID: <inv-2026-10-15@nimbuscloud.io>
MIME-Version: 1.0
Content-Type: text/html; charset="UTF-8"

<html>
  <body>
    <p>Thank you for your recurring payment to NimbusCloud Inc.</p>
    <p>Invoice Number: INV-NC-10088</p>
    <p>Plan: NimbusCloud Pro Monthly Subscription (billed monthly, includes sales tax)</p>
    <p>Notice: Your monthly subscription price increased from $14.00 to $18.00 USD.</p>
    <p>Total Amount Paid: $18.00 USD</p>
    <p>Next billing date: November 15, 2026</p>
    <p>To cancel your subscription, visit <a href="https://nimbuscloud.io/account/cancel-subscription">Cancel NimbusCloud Subscription</a>.</p>
    <p>To opt out of marketing emails, click <a href="https://click.mail.nimbuscloud.io/unsubscribe?utm_source=newsletter">Unsubscribe from marketing updates</a>.</p>
  </body>
</html>`;

const SAMPLE_MBOX_BUNDLE = `From billing@streamwave.tv Sun Sep 28 14:10:00 2026
From: "StreamWave Media" <billing@streamwave.tv>
To: alex@example.com
Subject: StreamWave 4K Membership Receipt
Date: Sun, 28 Sep 2026 14:10:00 +0000
Message-ID: <sw-2026-09-28@streamwave.tv>
Content-Type: text/plain; charset="UTF-8"

Thank you for your StreamWave monthly membership payment.
Receipt ID: SW-998120
Amount Charged: EUR 12,99
Billing Cycle: Monthly subscription (12,99 EUR / month)
Next billing date: 28 October 2026
Cancel membership: https://streamwave.tv/account/cancel-membership
Manage plan: https://streamwave.tv/account/plan

From billing@streamwave.tv Wed Oct 21 11:00:00 2026
From: "StreamWave Media" <billing@streamwave.tv>
To: alex@example.com
Subject: Upcoming renewal & price update for StreamWave 4K
Date: Wed, 21 Oct 2026 11:00:00 +0000
Message-ID: <sw-notice-2026-10-21@streamwave.tv>
Content-Type: text/plain; charset="UTF-8"

Upcoming renewal reminder: Your StreamWave 4K monthly subscription will automatically renew on 28 October 2026.
Price Update: Your subscription price is changing from EUR 12,99 to EUR 15,99 per month.
If you want to cancel your subscription before 28 October 2026, visit:
https://streamwave.tv/account/cancel-membership
Suspicious third-party link example: http://198.51.100.42/verify-billing

From noreply@designfolio.app Tue Oct 20 08:30:00 2026
From: "DesignFolio Studio" <noreply@designfolio.app>
To: alex@example.com
Subject: Your 14-day free trial of DesignFolio Pro is ending soon
Date: Tue, 20 Oct 2026 08:30:00 +0000
Message-ID: <df-trial-2026-10-20@designfolio.app>
Content-Type: text/plain; charset="UTF-8"

Your DesignFolio Pro free trial ends on October 29, 2026.
No paid charge has been made yet. After your trial ends, you will be billed $29.00 USD / month unless you cancel.
Cancel trial anytime: https://designfolio.app/settings/billing/cancel-subscription

From billing@SINGLE-INVOICE-VENDOR.com Mon Oct 12 16:45:00 2026
From: "VectorForge Tools" <billing@vectorforge.dev>
To: alex@example.com
Subject: Invoice #VF-4012 from VectorForge Tools
Date: Mon, 12 Oct 2026 16:45:00 +0000
Message-ID: <vf-single-2026-10-12@vectorforge.dev>
Content-Type: text/plain; charset="UTF-8"

Invoice ID: VF-4012
Thank you for your payment to VectorForge Tools LLC.
Plan: Annual Pro License (billed annually)
Total Paid: $120.00 USD
Manage billing: https://vectorforge.dev/billing
`;

export function buildMinimalTextPdfBuffer(lines: string[]): ArrayBuffer {
  const escapedLines = lines
    .map((l) => l.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'))
    .map((l) => `(${l}) Tj 0 -16 Td`)
    .join('\n');

  const pdfString = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >> endobj
4 0 obj << /Length ${escapedLines.length + 40} >>
stream
BT
/F1 12 Tf
50 720 Td
${escapedLines}
ET
endstream
endobj
trailer << /Root 1 0 R >>
%%EOF`;

  const encoder = new TextEncoder();
  return encoder.encode(pdfString).buffer;
}

/**
 * Creates an in-memory batch of real-format .eml, .mbox, and .pdf files for user-initiated inspection.
 */
export function createSampleInspectionFiles(): ProcessSingleFileInput[] {
  const pdfBuffer = buildMinimalTextPdfBuffer([
    'Chronos Security VPN Ltd - Annual Invoice',
    'Invoice Date: 2026-10-05',
    'Receipt ID: CHR-2026-8841',
    'Subscription Plan: Chronos VPN Annual Plan (billed annually)',
    'Total Amount Paid: GBP 59.88',
    'Next billing date: 2027-10-05',
    'Cancel subscription: https://chronosvpn.co.uk/account/cancel-subscription',
  ]);

  const makeTextFile = (filename: string, mimeType: string, content: string): ProcessSingleFileInput => {
    const encoded = new TextEncoder().encode(content);
    return {
      filename,
      sizeBytes: encoded.byteLength,
      mimeType,
      readText: async () => content,
      readArrayBuffer: async () => encoded.buffer,
    };
  };

  return [
    makeTextFile('nimbuscloud-receipt-2026-08.eml', 'message/rfc822', SAMPLE_EML_CLOUD_AUG),
    makeTextFile('nimbuscloud-receipt-2026-09.eml', 'message/rfc822', SAMPLE_EML_CLOUD_SEP),
    makeTextFile('nimbuscloud-receipt-2026-10-price-increase.eml', 'message/rfc822', SAMPLE_EML_CLOUD_OCT_PRICE_UP),
    makeTextFile('mailbox-subscriptions-export-2026.mbox', 'application/mbox', SAMPLE_MBOX_BUNDLE),
    {
      filename: 'chronos-vpn-annual-invoice.pdf',
      sizeBytes: pdfBuffer.byteLength,
      mimeType: 'application/pdf',
      readText: async () => '',
      readArrayBuffer: async () => pdfBuffer,
    },
  ];
}
