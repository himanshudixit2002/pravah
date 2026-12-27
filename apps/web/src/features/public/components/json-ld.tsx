/**
 * Inlines structured data (LocalBusiness, Product, Offer, Review, BreadcrumbList) built and
 * serialised by the marketplace module (`BuildJsonLd` + `serializeJsonLd`, which escapes `<`, `>`
 * and `&` so business text cannot break out of the element). A data block, not a script: the CSP
 * nonce is not needed because browsers never execute `application/ld+json`.
 */
export function JsonLd({ json }: { readonly json: string | null }) {
  if (!json) return null;
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
