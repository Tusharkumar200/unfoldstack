'use client';

import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { scroller } from './scroll';

gsap.registerPlugin(ScrollTrigger, useGSAP);

/** Page-wide movement. Everything here follows the scroll position; nothing plays by itself. */
export function Motion() {
  useGSAP(() => {
    gsap.matchMedia().add('(prefers-reduced-motion: no-preference)', () => {
      const lenis = new Lenis({ lerp: 0.085, anchors: { duration: 1.5, easing: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2) } });
      const frame = (time: number) => lenis.raf(time * 1000);
      scroller.current = lenis;
      lenis.on('scroll', ScrollTrigger.update);
      gsap.ticker.add(frame);
      gsap.ticker.lagSmoothing(0);

      // While the page moves, diagrams travel as ready-made layers. At rest they are redrawn sharp.
      const moving = (on: boolean) => () => document.documentElement.classList.toggle('moving', on);
      const [start, end] = [moving(true), moving(false)];
      ScrollTrigger.addEventListener('scrollStart', start);
      ScrollTrigger.addEventListener('scrollEnd', end);

      // Section changes: the arriving sheet peels its corner while the one below sinks back and dims.
      gsap.utils.toArray<HTMLElement>('.sheet').forEach((el) => {
        gsap.fromTo(el, { '--peel': 0 }, { '--peel': 1, ease: 'none', scrollTrigger: { trigger: el, start: 'top 95%', end: 'top 10%', scrub: true } });
      });
      const sink = (below: string, above: string, to: gsap.TweenVars, start = 'top bottom', end = 'top top') =>
        gsap.to(below, { ...to, ease: 'none', scrollTrigger: { trigger: above, start, end, scrub: true, invalidateOnRefresh: true } });
      sink('.hero-pin', '.demo', { scale: 0.88, opacity: 0.3 });
      sink('.demo-pin', '.explore', { scale: 0.88, opacity: 0.3 });
      sink('.privacy-in', '.install', { y: () => innerHeight * 0.2, opacity: 0.2 }, 'top 45%');
      sink('.install-body', '.foot', { y: () => innerHeight * 0.16, opacity: 0.2 }, 'top 55%', 'bottom bottom');

      const enter = (target: gsap.TweenTarget, from: gsap.TweenVars, trigger: string, start: string, end: string, more: gsap.TweenVars = {}) =>
        gsap.from(target, { ...from, ease: 'none', ...more, scrollTrigger: { trigger, start, end, scrub: 0.3 } });
      enter('.privacy h2 .word', { opacity: 0.14 }, '.privacy h2', 'top 82%', 'bottom 42%', { stagger: 0.5 });
      enter('.privacy li', { opacity: 0, y: 60 }, '.privacy ul', 'top 92%', 'top 60%', { stagger: 0.3 });
      enter('.install-text', { opacity: 0, x: () => -Math.min(90, innerWidth * 0.04) }, '.install', 'top 92%', 'top 48%');
      enter('.terminal', { rotateX: -72, opacity: 0 }, '.install', 'top 88%', 'top 34%', { ease: 'power1.out' });
      enter('.limits', { opacity: 0, y: 70 }, '.limits', 'top 98%', 'top 74%');
      enter('.foot .logo-mid', { y: -30, opacity: 0 }, '.foot', 'top 60%', 'bottom bottom');
      enter('.foot .logo-low', { y: -62, opacity: 0 }, '.foot', 'top 60%', 'bottom bottom');
      enter('.foot-git', { fontStretch: '75%', opacity: 0 }, '.foot', 'top 70%', 'bottom bottom');

      return () => {
        ScrollTrigger.removeEventListener('scrollStart', start);
        ScrollTrigger.removeEventListener('scrollEnd', end);
        end();
        gsap.ticker.remove(frame);
        lenis.destroy();
        scroller.current = null;
      };
    });
  });
  return null;
}
