import type Lenis from 'lenis';

/** The page's one smooth scroller, shared so a click can glide to a place in a pinned section. */
export const scroller: { current: Lenis | null } = { current: null };

export const glide = (y: number) => (scroller.current ? scroller.current.scrollTo(y, { duration: 1.1 }) : scrollTo({ top: y }));
