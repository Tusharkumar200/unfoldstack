'use client';

import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useRef } from 'react';
import { QUESTIONS } from '@/data/site';

gsap.registerPlugin(ScrollTrigger, useGSAP);

const TURN = 0.5;

/** One question per stretch of scroll. The text changes while the screen turns over to the next answer. */
export function Questions() {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      gsap.matchMedia().add('(prefers-reduced-motion: no-preference)', () => {
        const texts = gsap.utils.toArray<HTMLElement>('.q-text');
        const shots = gsap.utils.toArray<HTMLElement>('.q img');
        const tl = gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: { trigger: root.current, start: 'top 60%', end: 'bottom bottom', scrub: 0.3 } });
        texts.forEach((text, i) => {
          const shot = shots[i]!;
          tl.fromTo(text, { opacity: 0, y: 44 }, { opacity: 1, y: 0, duration: TURN / 2 }, i - TURN / 2);
          tl.fromTo(shot, { opacity: 0, rotateX: -80 }, { opacity: 1, rotateX: 0, ease: 'power1.out', duration: TURN * 0.75 }, i - TURN / 2);
          if (i < texts.length - 1) {
            tl.to(text, { opacity: 0, y: -14, duration: TURN / 2 }, i + 1 - TURN);
            tl.to(shot, { opacity: 0, y: -14, scale: 0.96, duration: TURN / 2 }, i + 1 - TURN);
          }
        });
        tl.to({}, { duration: 0.7 });
      });
    },
    { scope: root },
  );

  return (
    <div className="questions" id="questions" ref={root}>
      <div className="questions-pin">
        <h2>Four questions it can answer</h2>
        <div className="qs">
          {QUESTIONS.map((q) => (
            <div className="q" key={q.id}>
              <div className="q-text">
                <h3>{q.ask}</h3>
                <p>{q.answer}</p>
              </div>
              <div className="q-shot"><img src={`/shots/${q.id}.webp`} alt={q.alt} width={1800} height={q.height} loading="lazy" /></div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
