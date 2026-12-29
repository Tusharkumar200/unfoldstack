import { Copy } from '@/components/Copy';
import { Demo } from '@/components/Demo';
import { Motion } from '@/components/Motion';
import { Hero } from '@/components/Hero';
import { GitHubMark, Logo } from '@/components/Marks';
import { Questions } from '@/components/Questions';
import { Views } from '@/components/Views';
import { COMMANDS, HANDLE, REPO } from '@/data/site';

const PRIVACY = 'Your code stays on your computer. There is no account, no server and no telemetry.';

export default function Page() {
  return (
    <>
      <header className="nav">
        <a className="brand" href="#top"><Logo />UnfoldStack</a>
        <nav aria-label="Page">
          <a href="#demo">Demo</a>
          <a href="#diagrams">Diagrams</a>
          <a href="#questions">Questions</a>
          <a href="#privacy">Privacy</a>
          <a href="#install">Install</a>
        </nav>
        <a className="nav-git" href={REPO}><GitHubMark /><span>{HANDLE}</span></a>
      </header>

      <main>
        <Hero />
        <Demo />

        <section className="sheet explore">
          <Views />
          <p className="exports">Save any diagram as PNG, SVG, PDF, Mermaid or an editable PowerPoint. Sequences can also be saved as an animated GIF.</p>
          <Questions />
          <div className="privacy" id="privacy"><div className="privacy-in">
            <h2>{PRIVACY.split(' ').map((w, i) => <span key={i}><span className="word">{w}</span> </span>)}</h2>
            <ul>
              <li>Your source is parsed, never run.</li>
              <li>Environment files, private keys, .git and node_modules are always skipped.</li>
              <li>AI is optional and uses your own key. You see a preview of what will be sent and approve it first.</li>
            </ul>
          </div></div>
        </section>

        <section className="sheet install" id="install">
          <div className="install-body">
          <div className="install-in">
            <div className="install-text">
              <h2>Build it once, then open any project</h2>
              <p>UnfoldStack isn’t on the Marketplace yet, so you install it from source. You need VS Code 1.100 or later, Node.js 22 or later, pnpm 12 and Git.</p>
              <p>When it’s installed, open a JavaScript or TypeScript folder and run <strong>UnfoldStack: Analyze Project</strong> from the Command Palette.</p>
            </div>
            <div className="terminal">
              <pre tabIndex={0}><code>{COMMANDS}</code></pre>
              <Copy text={COMMANDS} />
            </div>
          </div>
          <div className="limits">
            <h3>What it can’t do yet</h3>
            <p>It reads JavaScript, TypeScript, JSX, TSX, Prisma and SQL, and no other languages. It has only been tested on Windows. AI providers have been tested against local stand-ins, not the live services.</p>
          </div>
          </div>
        </section>
      </main>

      <footer className="sheet foot">
        <Logo size={150} />
        <a className="foot-git" href={REPO}><GitHubMark size={44} /><span>{HANDLE}</span></a>
        <p>UnfoldStack is open source under the MIT License.</p>
      </footer>
      <Motion />
    </>
  );
}
