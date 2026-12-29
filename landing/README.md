# UnfoldStack landing page

A single-page Next.js and TypeScript site for the UnfoldStack VS Code extension. It is separate from the extension: nothing here imports from `extension/` or `marketing/`.

```sh
npm install
npm run dev        # http://localhost:3000
npm run build      # static site in out/
npm run preview    # serve out/ locally
npm run typecheck
```

`out/` is plain files, so any static host works. The page expects to be served from the root of a domain.

| Path | What it holds |
| --- | --- |
| `app/` | Layout, the page, all styles, the icon |
| `components/` | Hero, demo player, diagrams, questions, copy button, and `Motion.tsx` for smooth scrolling and section changes |
| `data/site.ts` | GitHub link, install commands, diagram names, questions and the demo chapters |
| `data/diagrams.json` | Diagrams exported by the extension's own engine from `extension/test-fixtures/mern-application` |
| `public/video/` | `hero-loop.mp4` (silent film behind the headline), `unfoldstack-launch-preview.mp4` (the demo), their posters, and `captions.vtt` |
| `public/` | Product screenshots |

When the extension is on the Marketplace, update the install section in `app/page.tsx` and the hero button in `components/Hero.tsx`.

To use a different demo film, replace the file in `public/video/`, then update `captions.vtt` and the chapter times and `DEMO_LENGTH` in `data/site.ts`.

Scrolling drives the animation, using GSAP ScrollTrigger and Lenis. Visitors who ask for reduced motion get a still page with the same content.
