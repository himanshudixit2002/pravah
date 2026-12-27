'use client';

import { LazyMotion, m } from 'motion/react';
import { type ReactNode } from 'react';
import { ProductCard } from '../components/product-card';
import { type ProductCardView } from '../model/types';

/** Layout animations need Motion's `domMax` features; loaded on demand, only where they are used. */
const loadDomMax = () => import('motion/react').then((mod) => mod.domMax);

/** The `layoutId` a product's card and its product-page gallery share (list → detail continuity). */
export function productLayoutId(productId: string): string {
  return `product-${productId}`;
}

/**
 * A shared-layout scope: inside it, elements with the same `layoutId` on the storefront and the
 * product page morph into each other on navigation (transform only; instant with reduced motion,
 * which the root `MotionConfig` honours).
 */
export function SharedLayoutScope({ children }: { readonly children: ReactNode }) {
  return (
    <LazyMotion features={loadDomMax} strict>
      {children}
    </LazyMotion>
  );
}

export function ShowcaseProducts({ products }: { readonly products: readonly ProductCardView[] }) {
  return (
    <SharedLayoutScope>
      <ul className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
        {products.map((product) => (
          <li key={product.id}>
            <m.div layoutId={productLayoutId(product.id)} layout="position" className="h-full">
              <ProductCard product={product} />
            </m.div>
          </li>
        ))}
      </ul>
    </SharedLayoutScope>
  );
}
