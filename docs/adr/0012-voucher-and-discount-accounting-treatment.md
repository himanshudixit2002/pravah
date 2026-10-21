# ADR-0012: Accounting treatment of coupons, vouchers, gifts and points

Status: Accepted · Date: 2026-10-21

## Decision

| Reward | At issue | At redemption / fulfilment |
| --- | --- | --- |
| Coupon or voucher used as a price reduction on an invoice | No entry (contingent) | Invoice is issued net of the discount: the discount reduces the taxable value line by line. Journal: Dr Accounts Receivable (net) Cr Sales (net) Cr GST Output. The discount is reported as `Discount Allowed` memo on the invoice (`accountingTreatment = 'discount_allowed'`). |
| Voucher redeemed as payment towards an invoice issued at full price (in-store scan after billing) | No entry | Dr Promotional Expense, Cr Accounts Receivable (`accountingTreatment = 'promotional_expense'`). |
| Gift or prize fulfilled from stock | No entry; prize stock is tracked in engagement | Dr Promotional Expense, Cr Inventory at cost (via `PrizeFulfilled` with `costSource = 'inventory'`). |
| Cash prize | No entry | Dr Promotional Expense, Cr Bank/Cash. |
| Loyalty points earned | Dr Loyalty Expense, Cr Loyalty Liability at the points' redemption value | Dr Loyalty Liability, Cr Accounts Receivable when redeemed; Dr Loyalty Liability, Cr Loyalty Expense (reversal) on expiry. |

GST on discounts follows CGST Act s.15(3): a discount agreed before supply and shown on the invoice reduces the taxable value; post-supply discounts (promotional expense route) do not reduce GST already charged. The `rewards` module tags each redemption with the treatment; `accounting` handlers post accordingly.

## Consequences

- Campaign ROI uses the same cost figures the ledger shows.
