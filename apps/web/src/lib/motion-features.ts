import { domAnimation } from 'motion/react';

/**
 * Motion's animation features (animations, gestures, exit), loaded by `MotionProvider` after
 * hydration instead of shipping in every page's first-load JavaScript. Default export, as
 * `LazyMotion` expects.
 */
export default domAnimation;
