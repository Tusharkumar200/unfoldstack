'use client';

import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { CHAPTERS, DEMO_LENGTH } from '@/data/site';

gsap.registerPlugin(ScrollTrigger, useGSAP);

const Icon = ({ d }: { d: string }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const ICONS = {
  play: 'M7 4.5v15l12.5-7.5z',
  pause: 'M8 5v14M16 5v14',
  sound: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11',
  muted: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  words: 'M3.5 5.5h17v13h-17zM7 11h4M14 11h3M7 14.5h7',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
};

export function Demo() {
  const root = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stopped = useRef(false); // The visitor pressed pause, so scrolling must not start it again.
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [captions, setCaptions] = useState(false);
  const [watching, setWatching] = useState(false);
  const [at, setAt] = useState(0);

  // A silent preview runs while the player is on screen. Anything playing stops when it leaves.
  useEffect(() => {
    const v = video.current!;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const seen = new IntersectionObserver(
      ([e]) => {
        if (!e!.isIntersecting) v.pause();
        else if (!still.matches && !stopped.current && !v.ended) void v.play().catch(() => {});
      },
      { threshold: 0.45 },
    );
    seen.observe(v);
    return () => seen.disconnect();
  }, []);

  // Fills the chapter lines frame by frame, without re-rendering for each one.
  useEffect(() => {
    let id = 0;
    const bars = root.current!.querySelectorAll<HTMLElement>('.chapter');
    const tick = () => {
      const t = video.current!.currentTime;
      CHAPTERS.forEach((c, i) => {
        const end = CHAPTERS[i + 1]?.at ?? DEMO_LENGTH;
        bars[i]!.style.setProperty('--done', String(Math.min(1, Math.max(0, (t - c.at) / (end - c.at)))));
      });
      setAt(CHAPTERS.findLastIndex((c) => t >= c.at - 0.01));
      if (playing) id = requestAnimationFrame(tick);
    };
    tick();
    const v = video.current!;
    v.addEventListener('seeked', tick);
    return () => {
      cancelAnimationFrame(id);
      v.removeEventListener('seeked', tick);
    };
  }, [playing]);

  useGSAP(
    () => {
      gsap.matchMedia().add('(prefers-reduced-motion: no-preference)', () => {
        gsap
          .timeline({ defaults: { ease: 'none' }, scrollTrigger: { trigger: root.current, start: 'top 60%', end: () => `top+=${innerHeight * 0.9} top`, scrub: 0.3, invalidateOnRefresh: true } })
          .fromTo('.screen', { y: () => innerHeight * 0.46, scale: 0.56, rotateX: 48 }, { y: 0, scale: 1, rotateX: 0, duration: 0.72, ease: 'power1.inOut' }, 0.28)
          .fromTo('.demo-a', { x: 0 }, { x: () => -innerWidth * 0.5, duration: 0.3, ease: 'power2.in' }, 0.36)
          .fromTo('.demo-b', { x: 0 }, { x: () => innerWidth * 0.5, duration: 0.3, ease: 'power2.in' }, 0.36)
          .fromTo('.demo h2', { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.18 }, 0.42)
          .fromTo('.bar', { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: 0.15 }, 0.85);
      });
    },
    { scope: root },
  );

  const play = () => {
    stopped.current = false;
    void video.current!.play();
  };
  const toggle = () => {
    if (!video.current!.paused) {
      stopped.current = true;
      video.current!.pause();
    } else play();
  };
  const sound = (on: boolean) => {
    video.current!.muted = !on;
    setMuted(!on);
    if (on) setWatching(true);
  };
  const watch = () => {
    video.current!.currentTime = 0;
    sound(true);
    play();
  };
  const jump = (time: number) => {
    video.current!.currentTime = time;
    play();
  };
  const words = () => {
    video.current!.textTracks[0]!.mode = captions ? 'hidden' : 'showing';
    setCaptions(!captions);
  };
  const full = () => {
    const v = video.current! as HTMLVideoElement & { webkitEnterFullscreen?: () => void };
    if (v.requestFullscreen) void v.requestFullscreen();
    else v.webkitEnterFullscreen?.();
  };

  return (
    <section className="sheet demo" ref={root}>
      {/* Links land where the player has finished opening. */}
      <span className="demo-anchor" id="demo" />
      <div className="demo-pin">
        <h2><span className="demo-a">Watch a project </span><span className="demo-b">unfold</span></h2>
        <div className="player">
          <div className="screen">
            <video ref={video} muted loop={!watching} playsInline preload="metadata" poster="/video/poster.webp" onClick={toggle} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} aria-label="UnfoldStack demo, one minute, narrated">
              <source src="/video/unfoldstack-launch-preview.mp4" type="video/mp4" />
              <track kind="captions" src="/video/captions.vtt" srcLang="en" label="English" />
            </video>
            {!watching && <button className="watch" onClick={watch}><Icon d={ICONS.play} />Watch with sound</button>}
          </div>
          <div className="bar">
            <ol>
              {CHAPTERS.map((c, i) => (
                <li key={c.name}><button className="chapter" style={{ '--done': 0 } as CSSProperties} aria-current={i === at ? 'step' : undefined} onClick={() => jump(c.at)}>{c.name}</button></li>
              ))}
            </ol>
            <div className="controls">
              <button onClick={toggle}><Icon d={playing ? ICONS.pause : ICONS.play} />{playing ? 'Pause' : 'Play'}</button>
              <button onClick={() => sound(muted)}><Icon d={muted ? ICONS.muted : ICONS.sound} />{muted ? 'Turn sound on' : 'Turn sound off'}</button>
              <button aria-pressed={captions} onClick={words}><Icon d={ICONS.words} />{captions ? 'Hide captions' : 'Show captions'}</button>
              <button onClick={full}><Icon d={ICONS.full} />Full screen</button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
