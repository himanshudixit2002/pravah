import { defineError } from '@pravah/kernel';

/**
 * Every expected failure of the rewards context. Codes are stable: the UI translates them, SQL functions
 * raise the same codes (`raise exception 'CODE: detail'`) and the Supabase adapters map them back.
 */
export const RewardsErrors = {
  // Campaigns
  CampaignNotFound: defineError('CAMPAIGN_NOT_FOUND', 'Campaign not found'),
  CampaignInvalid: defineError('CAMPAIGN_INVALID', 'Some campaign settings are invalid'),
  CampaignNotEditable: defineError(
    'CAMPAIGN_NOT_EDITABLE',
    'Pause the campaign (or keep it in draft) to edit it',
  ),
  CampaignInactive: defineError('CAMPAIGN_INACTIVE', 'This campaign is not running'),
  CampaignTermsRequired: defineError(
    'CAMPAIGN_TERMS_REQUIRED',
    'Add terms and conditions before publishing',
  ),
  CampaignRulesRequired: defineError('CAMPAIGN_RULES_REQUIRED', 'Add at least one rule to publish'),
  CampaignScheduleEnded: defineError('CAMPAIGN_SCHEDULE_ENDED', 'The campaign end date has passed'),
  CampaignBudgetExhausted: defineError(
    'CAMPAIGN_BUDGET_EXHAUSTED',
    'The campaign budget is used up',
  ),
  IssuanceCapReached: defineError('ISSUANCE_CAP_REACHED', 'The campaign issuance cap is reached'),
  PerCustomerLimit: defineError('PER_CUSTOMER_LIMIT', 'This customer reached the campaign limit'),
  PerDayLimit: defineError('PER_DAY_LIMIT', "Today's campaign limit is reached"),
  RulesInvalid: defineError('RULES_INVALID', 'The campaign rules are invalid'),
  TemplateNotFound: defineError('TEMPLATE_NOT_FOUND', 'Campaign template not found'),

  GrantNotFound: defineError('GRANT_NOT_FOUND', 'Reward not found'),

  // Codes, vouchers, coupons, redemption
  VoucherNotFound: defineError('VOUCHER_NOT_FOUND', 'Voucher not found'),
  CouponNotFound: defineError('COUPON_NOT_FOUND', 'Coupon not found'),
  CodeNotFound: defineError('CODE_NOT_FOUND', 'This code does not exist'),
  CodeTaken: defineError('CODE_TAKEN', 'This code is already in use'),
  CodeInvalid: defineError('CODE_INVALID', 'This code is not valid here'),
  CodeSpecInvalid: defineError('CODE_SPEC_INVALID', 'Code prefix or length is invalid'),
  Expired: defineError('EXPIRED', 'This code has expired'),
  AlreadyRedeemed: defineError('ALREADY_REDEEMED', 'This code was already used'),
  NotForCustomer: defineError('NOT_FOR_CUSTOMER', 'This code belongs to another customer'),
  MinSpendNotMet: defineError('MIN_SPEND_NOT_MET', 'The bill does not meet the minimum spend'),
  BranchNotEligible: defineError('BRANCH_NOT_ELIGIBLE', 'This code is not valid at this branch'),
  StackingNotAllowed: defineError(
    'STACKING_NOT_ALLOWED',
    'This code cannot be combined with the other offers on this bill',
  ),
  DailyLimitReached: defineError('DAILY_LIMIT_REACHED', "Today's limit for this offer is reached"),
  CodeReserved: defineError('CODE_RESERVED', 'This code is being used at another counter'),
  VoucherRevoked: defineError('VOUCHER_REVOKED', 'This voucher was cancelled'),
  UsageLimitReached: defineError('USAGE_LIMIT_REACHED', 'This code has no uses left'),
  NotApplicable: defineError('NOT_APPLICABLE', 'This code gives no discount on this bill'),
  CustomerRequired: defineError('CUSTOMER_REQUIRED', 'Attach the customer to use this code'),
  ReservationNotFound: defineError('RESERVATION_NOT_FOUND', 'Reservation not found'),
  ReservationExpired: defineError('RESERVATION_EXPIRED', 'The hold on this code expired'),
  RedemptionRouteMismatch: defineError(
    'REDEMPTION_ROUTE_MISMATCH',
    'This voucher must be redeemed the way its campaign specifies',
  ),
  VoucherQrInvalid: defineError('VOUCHER_QR_INVALID', 'This voucher QR code is not valid'),
  ValidationRateLimited: defineError(
    'VALIDATION_RATE_LIMITED',
    'Too many attempts; try again later',
  ),

  // Claims and anti-fraud
  ClaimNotFound: defineError('CLAIM_NOT_FOUND', 'Claim not found'),
  ClaimDuplicate: defineError('CLAIM_DUPLICATE', 'This purchase was already claimed'),
  ClaimInvoiceNotFound: defineError(
    'CLAIM_INVOICE_NOT_FOUND',
    'We could not find this invoice at the business',
  ),
  ClaimInvoiceVoid: defineError('CLAIM_INVOICE_VOID', 'This invoice was cancelled'),
  ClaimInvoiceMismatch: defineError(
    'CLAIM_INVOICE_MISMATCH',
    'The amount or date does not match the invoice',
  ),
  ClaimQrInvalid: defineError('CLAIM_QR_INVALID', 'This invoice QR code is not valid'),
  ClaimCustomerNotLinked: defineError(
    'CLAIM_CUSTOMER_NOT_LINKED',
    'Link your account to this business before claiming',
  ),
  ClaimCaptchaFailed: defineError('CLAIM_CAPTCHA_FAILED', 'Please complete the CAPTCHA again'),
  ClaimVelocityExceeded: defineError(
    'CLAIM_VELOCITY_EXCEEDED',
    'Too many claims in a short time; try again later',
  ),
  ClaimAlreadyDecided: defineError('CLAIM_ALREADY_DECIDED', 'This claim was already decided'),
  ClaimReasonRequired: defineError(
    'CLAIM_REASON_REQUIRED',
    'Give the customer a reason for the rejection',
  ),
  ClaimFilesInvalid: defineError('CLAIM_FILES_INVALID', 'Attach your invoice photo or PDF again'),
  ClaimInvoiceDateInvalid: defineError(
    'CLAIM_INVOICE_DATE_INVALID',
    'The invoice date is not valid',
  ),

  // Bulk codes and imports
  CodeJobNotFound: defineError('CODE_JOB_NOT_FOUND', 'Code generation job not found'),
  CodeJobTooLarge: defineError('CODE_JOB_TOO_LARGE', 'A job can generate at most 100,000 codes'),
  ImportInvalid: defineError('IMPORT_INVALID', 'The sales file has errors'),
} as const;

export type RewardsErrorCode = (typeof RewardsErrors)[keyof typeof RewardsErrors]['code'];
