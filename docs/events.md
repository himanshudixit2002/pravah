# Domain event catalog

Generated from `packages/events/src/catalog` by `pnpm docs:events`. Every event travels in the envelope `{ id, name, version, occurredAt, organizationId, actorId, correlationId, causationId, payload }`; money is `{ amount: minor-units string, currency }`, quantities are `{ scaled: x1000 string, unit }`. Delivery is at least once through the transactional outbox (ADR-0004); handlers deduplicate by event id.

Total events: 71

## Accounting

### JournalPosted (v1)

- `organizationId`: string
- `journalId`: string
- `sourceType`: string
- `sourceId`: string \| null
- `postedAt`: string
- `totalDebit`: object
  - `amount`: string (regex)
  - `currency`: string

### PeriodLocked (v1)

- `organizationId`: string
- `periodId`: string
- `lockedAt`: string

## Billing

### SubscriptionChanged (v1)

- `organizationId`: string
- `subscriptionId`: string
- `fromPlanCode`: string \| null
- `toPlanCode`: string
- `status`: enum(trialing \| active \| past_due \| cancelled \| expired)
- `effectiveAt`: string
- `trialEndsAt`: string \| null
- `reason`: enum(registration \| upgrade \| downgrade \| renewal \| payment_failed \| cancellation \| admin_override \| trial_ended)

### PlanLimitReached (v1)

- `organizationId`: string
- `limitKey`: string
- `limit`: number
- `used`: number

## Catalog

### ProductPublished (v1)

- `organizationId`: string
- `productId`: string

### ProductUnpublished (v1)

- `organizationId`: string
- `productId`: string

### ProductUpdated (v1)

- `organizationId`: string
- `productId`: string
- `changedFields`: array of string

## Customers

### CustomerCreated (v1)

- `organizationId`: string
- `customerId`: string
- `source`: enum(manual \| pos \| import \| storefront \| claim \| link)

### CustomerLinked (v1)

- `organizationId`: string
- `customerId`: string
- `userId`: string
- `via`: enum(phone_otp \| email_otp \| invoice_qr)
- `linkedAt`: string

### CustomerMerged (v1)

- `organizationId`: string
- `survivorCustomerId`: string
- `mergedCustomerIds`: array of string

## Engagement

### DrawScheduled (v1)

- `organizationId`: string
- `drawId`: string
- `campaignId`: string
- `scheduledAt`: string
- `seedCommitmentHash`: string
- `entryListHash`: string \| null

### DrawCompleted (v1)

- `organizationId`: string
- `drawId`: string
- `campaignId`: string
- `completedAt`: string
- `entryCount`: number
- `winners`: array of object
  - `winnerId`: string
  - `entryId`: string
  - `customerId`: string
  - `prizeTierId`: string
  - `prizeId`: string \| null
  - `rank`: number
  - `isAlternate`: boolean
- `verificationPath`: string

### WinnerAnnounced (v1)

- `organizationId`: string
- `drawId`: string
- `winnerId`: string
- `customerId`: string
- `prizeId`: string \| null
- `prizeName`: string
- `claimDeadline`: string \| null

### PrizeClaimed (v1)

- `organizationId`: string
- `winnerId`: string
- `customerId`: string
- `prizeId`: string
- `fulfilmentMethod`: enum(pickup \| delivery)
- `claimedAt`: string

### PrizeFulfilled (v1)

- `organizationId`: string
- `winnerId`: string
- `customerId`: string
- `prizeId`: string
- `value`: object
  - `amount`: string (regex)
  - `currency`: string
- `costSource`: enum(inventory \| cash \| voucher)
- `productId`: string \| null
- `fulfilledAt`: string

### InstantWinPlayed (v1)

- `organizationId`: string
- `playId`: string
- `campaignId`: string
- `customerId`: string
- `game`: enum(scratch_card \| spin_wheel)
- `outcome`: enum(win \| lose)
- `prizeId`: string \| null
- `voucherId`: string \| null
- `playedAt`: string

### PointsEarned (v1)

- `organizationId`: string
- `customerId`: string
- `entryId`: string
- `points`: number
- `sourceType`: string
- `sourceId`: string \| null
- `balance`: number
- `expiresAt`: string \| null

### PointsRedeemed (v1)

- `organizationId`: string
- `customerId`: string
- `entryId`: string
- `points`: number
- `value`: object
  - `amount`: string (regex)
  - `currency`: string
- `invoiceId`: string \| null
- `balance`: number

### PointsExpired (v1)

- `organizationId`: string
- `customerId`: string
- `entryId`: string
- `points`: number
- `balance`: number

### LoyaltyTierChanged (v1)

- `organizationId`: string
- `customerId`: string
- `fromTierKey`: string \| null
- `toTierKey`: string
- `reason`: enum(points \| reward \| manual)

### ReferralCompleted (v1)

- `organizationId`: string
- `referralId`: string
- `referrerCustomerId`: string
- `referredCustomerId`: string
- `qualifyingInvoiceId`: string \| null

## Files

### FileUploaded (v1)

- `organizationId`: string \| null
- `fileId`: string
- `ownerType`: string
- `ownerId`: string \| null
- `contentType`: string
- `sizeBytes`: number
- `visibility`: enum(public \| private)

## Identity

### UserRegistered (v1)

- `userId`: string
- `email`: string \| null
- `phone`: string \| null
- `method`: enum(password \| magic_link \| phone_otp \| google)

### NewLoginDetected (v1)

- `userId`: string
- `sessionId`: string
- `deviceLabel`: string \| null
- `ipAddress`: string \| null
- `at`: string

## Inventory

### StockLow (v1)

- `organizationId`: string
- `locationId`: string
- `productId`: string
- `variantId`: string \| null
- `quantityOnHand`: object
  - `scaled`: string (regex)
  - `unit`: string
- `reorderLevel`: object
  - `scaled`: string (regex)
  - `unit`: string

### StockAdjusted (v1)

- `organizationId`: string
- `locationId`: string
- `productId`: string
- `variantId`: string \| null
- `movementId`: string
- `delta`: object
  - `scaled`: string (regex)
  - `unit`: string
- `reason`: string

### InventoryIssued (v1)

- `organizationId`: string
- `sourceType`: enum(invoice \| order \| prize)
- `sourceId`: string
- `lines`: array of object
  - `productId`: string
  - `variantId`: string \| null
  - `quantity`: object
    - `scaled`: string (regex)
    - `unit`: string
  - `unitCost`: object
    - `amount`: string (regex)
    - `currency`: string
  - `totalCost`: object
    - `amount`: string (regex)
    - `currency`: string
- `totalCost`: object
  - `amount`: string (regex)
  - `currency`: string

## Marketplace

### BusinessFollowed (v1)

- `organizationId`: string
- `userId`: string

### BusinessUnfollowed (v1)

- `organizationId`: string
- `userId`: string

### AnnouncementPublished (v1)

- `organizationId`: string
- `announcementId`: string
- `title`: string
- `publishedAt`: string
- `audience`: enum(followers \| segment)
- `segmentId`: string \| null

## Notifications

### NotificationDispatched (v1)

- `notificationId`: string
- `userId`: string
- `templateKey`: string
- `channels`: array of enum(push \| in_app \| email \| sms \| whatsapp)
- `at`: string

## Orders

### OrderPlaced (v1)

- `organizationId`: string
- `orderId`: string
- `orderNumber`: string
- `customerId`: string
- `branchId`: string \| null
- `fulfilmentMethod`: enum(pickup \| own_delivery \| courier)
- `paymentMode`: enum(enquiry \| pay_at_store \| pay_on_delivery \| pay_online)
- `total`: object
  - `amount`: string (regex)
  - `currency`: string
- `lines`: array of object
  - `productId`: string
  - `variantId`: string \| null
  - `quantity`: object
    - `scaled`: string (regex)
    - `unit`: string
  - `unitPrice`: object
    - `amount`: string (regex)
    - `currency`: string
- `placedAt`: string

### OrderStatusChanged (v1)

- `organizationId`: string
- `orderId`: string
- `customerId`: string
- `fromStatus`: enum(placed \| confirmed \| packed \| shipped \| out_for_delivery \| delivered \| cancelled \| returned) \| null
- `toStatus`: enum(placed \| confirmed \| packed \| shipped \| out_for_delivery \| delivered \| cancelled \| returned)
- `at`: string
- `note`: string \| null
- `trackingNumber`: string \| null
- `trackingUrl`: string \| null
- `invoiceId`: string \| null

### DeliveryProofCaptured (v1)

- `organizationId`: string
- `orderId`: string
- `method`: enum(photo \| otp)
- `fileId`: string \| null
- `at`: string

## Organizations and platform

### OrganizationCreated (v1)

- `organizationId`: string
- `name`: string
- `slug`: string
- `planCode`: string
- `ownerUserId`: string
- `categoryKeys`: array of string

### MemberJoined (v1)

- `organizationId`: string
- `userId`: string
- `roleKey`: string
- `branchIds`: array of string

### MemberRemoved (v1)

- `organizationId`: string
- `userId`: string

### MemberInvited (v1)

- `organizationId`: string
- `inviteId`: string
- `email`: string \| null
- `phone`: string \| null
- `roleKey`: string
- `branchIds`: array of string \| null
- `invitedBy`: string
- `expiresAt`: string
- `token`: string

### BranchCreated (v1)

- `organizationId`: string
- `branchId`: string
- `name`: string
- `isDefault`: boolean

### OrganizationVerified (v1)

- `organizationId`: string
- `verifiedAt`: string

### VerificationRequested (v1)

- `organizationId`: string
- `requestId`: string
- `requestedAt`: string

### VerificationDecided (v1)

- `organizationId`: string
- `requestId`: string
- `decision`: enum(approved \| rejected)
- `reason`: string \| null
- `decidedBy`: string
- `decidedAt`: string

### OrganizationSuspended (v1)

- `organizationId`: string
- `reason`: string
- `suspendedBy`: string
- `suspendedAt`: string

### OrganizationReactivated (v1)

- `organizationId`: string
- `reactivatedBy`: string
- `reactivatedAt`: string

## Payments

### PaymentCaptured (v1)

- `organizationId`: string
- `paymentId`: string
- `provider`: string
- `providerPaymentId`: string
- `flow`: enum(platform_billing \| business_collection)
- `referenceType`: enum(invoice \| order \| subscription \| storefront_checkout)
- `referenceId`: string
- `customerId`: string \| null
- `amount`: object
  - `amount`: string (regex)
  - `currency`: string
- `fee`: object \| null
- `tax`: object \| null
- `method`: enum(cash \| upi \| card \| netbanking \| wallet \| bank_transfer \| cheque \| credit \| other)
- `capturedAt`: string

### PaymentRefunded (v1)

- `organizationId`: string
- `paymentId`: string
- `refundId`: string
- `providerRefundId`: string \| null
- `flow`: enum(platform_billing \| business_collection)
- `referenceType`: enum(invoice \| order \| subscription \| storefront_checkout)
- `referenceId`: string
- `customerId`: string \| null
- `amount`: object
  - `amount`: string (regex)
  - `currency`: string
- `isPartial`: boolean
- `reason`: string
- `refundedAt`: string

### PaymentFailed (v1)

- `organizationId`: string
- `paymentId`: string
- `flow`: enum(platform_billing \| business_collection)
- `referenceType`: enum(invoice \| order \| subscription \| storefront_checkout)
- `referenceId`: string
- `reason`: string
- `failedAt`: string

## Purchasing

### VendorBillRecorded (v1)

- `organizationId`: string
- `billId`: string
- `billNumber`: string
- `vendorId`: string
- `billDate`: string
- `dueAt`: string \| null
- `subtotal`: object
  - `amount`: string (regex)
  - `currency`: string
- `taxTotal`: object
  - `amount`: string (regex)
  - `currency`: string
- `total`: object
  - `amount`: string (regex)
  - `currency`: string
- `taxBreakup`: array of object
  - `taxType`: enum(CGST \| SGST \| IGST \| CESS \| VAT \| NONE)
  - `rateBasisPoints`: string (regex)
  - `taxableAmount`: object
    - `amount`: string (regex)
    - `currency`: string
  - `taxAmount`: object
    - `amount`: string (regex)
    - `currency`: string
- `lines`: array of object
  - `kind`: enum(inventory \| expense \| asset)
  - `productId`: string \| null
  - `expenseCategoryKey`: string \| null
  - `description`: string
  - `quantity`: object \| null
  - `taxableAmount`: object
    - `amount`: string (regex)
    - `currency`: string
  - `taxAmount`: object
    - `amount`: string (regex)
    - `currency`: string
- `reverseCharge`: boolean

### VendorBillPaid (v1)

- `organizationId`: string
- `billId`: string
- `vendorId`: string
- `paymentId`: string
- `amount`: object
  - `amount`: string (regex)
  - `currency`: string
- `bankAccountId`: string \| null
- `paidAt`: string

### ExpenseRecorded (v1)

- `organizationId`: string
- `expenseId`: string
- `categoryKey`: string
- `amount`: object
  - `amount`: string (regex)
  - `currency`: string
- `taxAmount`: object
  - `amount`: string (regex)
  - `currency`: string
- `paidFromAccountId`: string \| null
- `at`: string
- `receiptFileId`: string \| null

### GoodsReceived (v1)

- `organizationId`: string
- `receiptId`: string
- `purchaseOrderId`: string \| null
- `locationId`: string
- `lines`: array of object
  - `productId`: string
  - `variantId`: string \| null
  - `quantity`: object
    - `scaled`: string (regex)
    - `unit`: string
  - `unitCost`: object
    - `amount`: string (regex)
    - `currency`: string
- `receivedAt`: string

## Reviews

### ReviewPosted (v1)

- `organizationId`: string
- `reviewId`: string
- `userId`: string
- `customerId`: string \| null
- `subjectType`: enum(business \| product)
- `subjectId`: string
- `rating`: number
- `verifiedPurchase`: boolean
- `invoiceId`: string \| null
- `postedAt`: string

### ReviewModerated (v1)

- `organizationId`: string
- `reviewId`: string
- `action`: enum(approved \| hidden \| removed)
- `reason`: string \| null
- `moderatedBy`: string

## Rewards

### CampaignActivated (v1)

- `organizationId`: string
- `campaignId`: string
- `name`: string
- `templateKey`: string \| null
- `startsAt`: string
- `endsAt`: string \| null

### CampaignPaused (v1)

- `organizationId`: string
- `campaignId`: string

### CampaignEnded (v1)

- `organizationId`: string
- `campaignId`: string
- `reason`: enum(schedule \| budget_exhausted \| issuance_cap \| manual)
- `endedAt`: string

### RewardGranted (v1)

- `organizationId`: string
- `campaignId`: string
- `ruleId`: string
- `customerId`: string
- `sourceType`: enum(invoice \| claim \| referral \| manual \| birthday \| visit)
- `sourceId`: string \| null
- `rewardType`: enum(coupon \| voucher \| draw_entries \| points \| points_multiplier \| instant_win_play \| tier_upgrade \| discount \| free_item \| free_delivery)
- `voucherId`: string \| null
- `couponId`: string \| null
- `drawEntries`: number \| null
- `drawId`: string \| null
- `points`: number \| null
- `pointsMultiplierBasisPoints`: string \| null
- `instantWinPlayId`: string \| null
- `tierKey`: string \| null
- `traceId`: string

### VoucherIssued (v1)

- `organizationId`: string
- `voucherId`: string
- `campaignId`: string
- `customerId`: string
- `tierKey`: string \| null
- `value`: object \| null
- `giftId`: string \| null
- `expiresAt`: string \| null
- `sourceInvoiceId`: string \| null

### VoucherRedeemed (v1)

- `organizationId`: string
- `voucherId`: string
- `campaignId`: string
- `customerId`: string
- `branchId`: string \| null
- `invoiceId`: string \| null
- `value`: object
  - `amount`: string (regex)
  - `currency`: string
- `accountingTreatment`: enum(discount_allowed \| promotional_expense)
- `redeemedAt`: string

### VoucherExpired (v1)

- `organizationId`: string
- `voucherId`: string
- `campaignId`: string
- `customerId`: string
- `expiredAt`: string

### VoucherRevoked (v1)

- `organizationId`: string
- `voucherId`: string
- `campaignId`: string
- `customerId`: string
- `reason`: enum(invoice_voided \| refund \| fraud \| manual)
- `sourceInvoiceId`: string \| null

### CouponRedeemed (v1)

- `organizationId`: string
- `couponId`: string
- `campaignId`: string
- `customerId`: string \| null
- `invoiceId`: string \| null
- `discount`: object
  - `amount`: string (regex)
  - `currency`: string
- `redeemedAt`: string

### ClaimSubmitted (v1)

- `organizationId`: string
- `claimId`: string
- `customerId`: string
- `campaignId`: string \| null
- `method`: enum(invoice_qr \| invoice_number \| external_upload)
- `invoiceId`: string \| null
- `riskScore`: number
- `requiresReview`: boolean
- `submittedAt`: string

### ClaimApproved (v1)

- `organizationId`: string
- `claimId`: string
- `customerId`: string
- `campaignId`: string \| null
- `invoiceId`: string \| null
- `approvedBy`: string
- `approvedAt`: string

### ClaimRejected (v1)

- `organizationId`: string
- `claimId`: string
- `customerId`: string
- `campaignId`: string \| null
- `reason`: string
- `rejectedBy`: string
- `rejectedAt`: string

## Sales

### InvoiceIssued (v1)

- `organizationId`: string
- `branchId`: string \| null
- `invoiceId`: string
- `invoiceNumber`: string
- `customerId`: string \| null
- `issuedAt`: string
- `dueAt`: string \| null
- `placeOfSupplyStateCode`: string \| null
- `reverseCharge`: boolean
- `currency`: string
- `subtotal`: object
  - `amount`: string (regex)
  - `currency`: string
- `discountTotal`: object
  - `amount`: string (regex)
  - `currency`: string
- `taxTotal`: object
  - `amount`: string (regex)
  - `currency`: string
- `roundOff`: object
  - `amount`: string (regex)
  - `currency`: string
- `grandTotal`: object
  - `amount`: string (regex)
  - `currency`: string
- `taxBreakup`: array of object
  - `taxType`: enum(CGST \| SGST \| IGST \| CESS \| VAT \| NONE)
  - `rateBasisPoints`: string (regex)
  - `taxableAmount`: object
    - `amount`: string (regex)
    - `currency`: string
  - `taxAmount`: object
    - `amount`: string (regex)
    - `currency`: string
- `lines`: array of object
  - `lineId`: string
  - `productId`: string \| null
  - `variantId`: string \| null
  - `categoryId`: string \| null
  - `description`: string
  - `hsnSac`: string \| null
  - `quantity`: object
    - `scaled`: string (regex)
    - `unit`: string
  - `unitPrice`: object
    - `amount`: string (regex)
    - `currency`: string
  - `discount`: object
    - `amount`: string (regex)
    - `currency`: string
  - `taxableAmount`: object
    - `amount`: string (regex)
    - `currency`: string
  - `taxAmount`: object
    - `amount`: string (regex)
    - `currency`: string
  - `total`: object
    - `amount`: string (regex)
    - `currency`: string
- `fingerprint`: string

### InvoicePaymentRecorded (v1)

- `organizationId`: string
- `invoiceId`: string
- `paymentId`: string
- `customerId`: string \| null
- `amount`: object
  - `amount`: string (regex)
  - `currency`: string
- `method`: enum(cash \| upi \| card \| netbanking \| wallet \| bank_transfer \| cheque \| credit \| other)
- `bankAccountId`: string \| null
- `remaining`: object
  - `amount`: string (regex)
  - `currency`: string
- `at`: string

### InvoicePaid (v1)

- `organizationId`: string
- `invoiceId`: string
- `customerId`: string \| null
- `paidAt`: string
- `totalPaid`: object
  - `amount`: string (regex)
  - `currency`: string
- `methods`: array of enum(cash \| upi \| card \| netbanking \| wallet \| bank_transfer \| cheque \| credit \| other)

### InvoiceOverdue (v1)

- `organizationId`: string
- `invoiceId`: string
- `customerId`: string \| null
- `dueAt`: string
- `outstanding`: object
  - `amount`: string (regex)
  - `currency`: string

### InvoiceVoided (v1)

- `organizationId`: string
- `invoiceId`: string
- `customerId`: string \| null
- `reason`: string
- `voidedAt`: string
- `grandTotal`: object
  - `amount`: string (regex)
  - `currency`: string

### CreditNoteIssued (v1)

- `organizationId`: string
- `creditNoteId`: string
- `creditNoteNumber`: string
- `invoiceId`: string
- `customerId`: string \| null
- `reason`: string
- `subtotal`: object
  - `amount`: string (regex)
  - `currency`: string
- `taxTotal`: object
  - `amount`: string (regex)
  - `currency`: string
- `total`: object
  - `amount`: string (regex)
  - `currency`: string
- `taxBreakup`: array of object
  - `taxType`: enum(CGST \| SGST \| IGST \| CESS \| VAT \| NONE)
  - `rateBasisPoints`: string (regex)
  - `taxableAmount`: object
    - `amount`: string (regex)
    - `currency`: string
  - `taxAmount`: object
    - `amount`: string (regex)
    - `currency`: string
- `issuedAt`: string

