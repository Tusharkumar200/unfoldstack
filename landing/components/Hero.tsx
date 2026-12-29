'use client';

import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { GRAPHS } from '@/data/graph';
import { Edges, Nodes } from './Graph';

gsap.registerPlugin(ScrollTrigger, useGSAP);

const SYSTEM = GRAPHS['high-level']!;
const PAD = 60;
const VIEW = { w: SYSTEM.width + PAD * 2, h: SYSTEM.height + PAD * 2 };
const BOX = `${-PAD} ${-PAD} ${VIEW.w} ${VIEW.h}`;

/** The link the story ends on, and the point halfway along it. */
const FROM = 'layer:api/module:server/controllers';
const TO = 'layer:logic/module:server/services';
const FOCUS = { x: 825, y: 606 };

/** One request at a time: browser, API, services, then storage and outside services together. */
const trail = (id: string) => {
  if (id.startsWith('user>')) return 2.6;
  if (id.includes('client/src/api>')) return 3.7;
  if (id === `${FROM}>${TO}`) return 4.8;
  if (id.startsWith(TO)) return 5.7;
  if (id.includes('middleware>')) return 7.6;
  return 8.8;
};

/** When the diagram lies flat, in timeline seconds from the start of the scroll. */
const LIVE = [1.3, 2.7] as const;
const LINES = ['Your architecture,', 'unfolded.'];
const CODE = [
  "const orderService = require('../services/orderService');",
  '',
  'const createOrder = async (req, res) => {',
  '  const order = await orderService.place(req.user, req.body.items);',
  '  res.status(201).json(order);',
  '};',
];

export function Hero() {
  const root = useRef<HTMLElement>(null);
  const film = useRef<HTMLVideoElement>(null);
  const stopped = useRef(false); // The visitor paused it, so coming back into view must not restart it.
  const [playing, setPlaying] = useState(false);

  // The film plays only while the opening screen is showing it.
  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      const v = film.current!;
      const show = scrollY < innerHeight * 0.9 && !stopped.current && !still.matches;
      if (show && v.paused) void v.play().catch(() => {});
      else if (!show && !v.paused) v.pause();
    };
    sync();
    addEventListener('scroll', sync, { passive: true });
    return () => removeEventListener('scroll', sync);
  }, []);
  const toggle = () => {
    stopped.current = playing;
    if (playing) film.current!.pause();
    else void film.current!.play();
  };

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const plane = root.current!.querySelector<HTMLElement>('.plane')!;
        // The two components and the link between them stay lit at the end.
        plane.querySelectorAll<SVGElement>('[data-id]').forEach((el) => el.classList.toggle('keep', [FROM, TO, `${FROM}>${TO}`].includes(el.dataset.id!)));
        const wide = () => innerWidth >= 900;
        const flat = () => Math.min(1, (innerWidth * 0.94) / plane.offsetWidth, (innerHeight * 0.74) / plane.offsetHeight);
        const zoom = () => (wide() ? 1.75 : 2.6) * flat();
        const unit = () => (plane.offsetWidth / VIEW.w) * zoom();
        const midX = VIEW.w / 2 - PAD;
        const midY = VIEW.h / 2 - PAD;

        gsap
          .timeline({
            defaults: { ease: 'power2.inOut' },
            scrollTrigger: { trigger: root.current, start: 'top top', end: () => `+=${innerHeight * 3.7}`, scrub: 0.3, invalidateOnRefresh: true },
            // Light trails run only while the whole diagram is on show.
            onUpdate() {
              const t = this.time();
              root.current!.classList.toggle('live', t > LIVE[0] && t < LIVE[1]);
            },
          })
          // The film gives way to the mark, and the mark opens into the diagram.
          .to('.hero-copy', { yPercent: -45, autoAlpha: 0, duration: 0.45 }, -0.7)
          .to('.film', { autoAlpha: 0, scale: 1.12, duration: 0.6 }, -0.7)
          .fromTo('.stage', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.2 }, -0.4)
          .fromTo('.unfold', { rotateZ: 69, scaleX: 0.13, scaleY: 0.24 }, { rotateZ: 0, scaleX: 1, scaleY: 1, duration: 0.95 }, -0.25)
          .fromTo('.ink', { opacity: 1 }, { opacity: 0, duration: 0.4 }, 0.2)
          .fromTo('.layer', { opacity: 0 }, { opacity: 1, duration: 0.4 }, 0.3)
          .fromTo('.plane', { rotateX: 58, y: 0, scale: 1 }, { rotateX: 0, scale: flat, duration: 0.95 }, 0.25)
          .fromTo('.spin', { rotateZ: -24 }, { rotateZ: 0, duration: 0.95 }, 0.25)
          .to('.layer-nodes', { z: 0, duration: 0.95 }, 0.25)
          .to('.under', { z: -1, autoAlpha: 0, duration: 0.6 }, 0.6)
          .fromTo('.legend', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.2 }, 1.15)
          .to('.legend', { autoAlpha: 0, duration: 0.2 }, 1.65)
          .to('.plane', { scale: zoom, x: () => (wide() ? -innerWidth * 0.23 : 0) - (FOCUS.x - midX) * unit(), y: () => (wide() ? 0 : -innerHeight * 0.2) - (FOCUS.y - midY) * unit(), duration: 1 }, 1.7)
          .to('.plane .g-node:not(.keep), .plane .g-edge:not(.keep), .plane .g-zone', { opacity: 0.13, duration: 0.6 }, 1.9)
          .to('.plane .g-edge.keep .g-line', { stroke: '#FFFFFF', strokeWidth: 3, duration: 0.4 }, 2.1)
          .to('.plane .g-edge.keep .g-head', { fill: '#FFFFFF', duration: 0.4 }, 2.1)
          .fromTo('.scrim', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.5 }, 1.9)
          .fromTo('.proof', { autoAlpha: 0, rotateY: -80 }, { autoAlpha: 1, rotateY: 0, ease: 'power3.out', duration: 0.6 }, 2.3)
          .to({}, { duration: 0.5 });

      });
    },
    { scope: root },
  );

  let k = 0;
  return (
    <section className="hero" ref={root} id="top">
      <div className="hero-pin">
        <video className="film" ref={film} muted loop playsInline preload="auto" poster="/video/hero-poster.webp" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} aria-hidden="true" tabIndex={-1}>
          <source src="/video/hero-loop.mp4" type="video/mp4" />
        </video>
        <div className="hero-copy">
          <h1>
            <span className="sr">{LINES.join(' ')}</span>
            {LINES.map((line) => (
              <span className="h1-line" key={line} aria-hidden="true">
                {line.split(' ').map((word, w) => (
                  <span className="h1-word" key={word}>
                    {w > 0 && ' '}
                    {[...word].map((c, i) => <span className="h1-char" key={i} style={{ '--i': k++ } as CSSProperties}>{c}</span>)}
                  </span>
                ))}
              </span>
            ))}
          </h1>
          <p>UnfoldStack is a VS Code extension that reads your JavaScript or TypeScript project, draws the architecture it finds, and links every component back to the source.</p>
          <div className="actions">
            <a className="btn btn-main" href="#install">Install from source</a>
            <a className="btn btn-quiet" href="#demo">Watch the demo</a>
          </div>
          <button className="film-toggle" onClick={toggle}>{playing ? 'Pause background video' : 'Play background video'}</button>
        </div>

        <div className="stage" role="img" aria-label="System overview of a sample shop project: a request travels from the user through the React pages, the API and its services to MongoDB, Stripe and email.">
          <div className="plane"><div className="spin">
            <div className="unfold" style={{ aspectRatio: `${VIEW.w} / ${VIEW.h}` }}>
              <div className="under under-low" />
              <div className="under under-mid" />
              <div className="board" />
              <div className="board ink" />
              <svg className="layer" viewBox={BOX}><Edges graph={SYSTEM} trail={trail} /></svg>
              <svg className="layer layer-nodes" viewBox={BOX}><Nodes graph={SYSTEM} /></svg>
            </div>
          </div></div>
        </div>

        <div className="scrim" />
        <p className="legend">Solid lines were found in the code. Dashed lines are inferred.</p>

        <div className="proof">
          <h2>Each solid line starts as a line of code</h2>
          <p>Controllers point to services because of this import. Select a component in the diagram to open the file behind it.</p>
          <figure>
            <figcaption>server/controllers/orderController.js</figcaption>
            <pre tabIndex={0}><code>{CODE.map((c, i) => <span key={i} className={i === 0 ? 'hit' : undefined}><i aria-hidden="true">{i + 1}</i>{c}{'\n'}</span>)}</code></pre>
          </figure>
        </div>
      </div>
    </section>
  );
}
