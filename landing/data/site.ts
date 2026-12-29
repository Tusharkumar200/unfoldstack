export const REPO = 'https://github.com/Tusharkumar200/unfoldstack';
export const HANDLE = '@Tusharkumar200';

export const COMMANDS = `git clone https://github.com/Tusharkumar200/unfoldstack.git
cd unfoldstack/extension
pnpm install
pnpm run package
code --install-extension unfoldstack.vsix`;

/** Keys match data/diagrams.json. */
export const VIEWS = [
  { id: 'high-level', name: 'System overview', about: 'Every module, grouped by layer, from the browser to the database.' },
  { id: 'sequence', name: 'Request sequence', about: 'One request, step by step. This is POST /api/orders.' },
  { id: 'api-flow', name: 'API flow', about: 'Each endpoint and the handlers, services and models behind it.' },
  { id: 'data-flow', name: 'Data flow', about: 'Where data is read, where it is written, and what sits in between.' },
  { id: 'er', name: 'Database entities', about: 'Models and how they refer to each other.' },
  { id: 'c4-container', name: 'C4 containers', about: 'The apps, the database and the outside services they talk to.' },
  { id: 'modules', name: 'Module dependencies', about: 'Which folders import which.' },
  { id: 'deployment', name: 'Deployment', about: 'What runs where, read from the config files in the project.' },
] as const;

export const QUESTIONS = [
  {
    id: 'impact',
    height: 1062,
    ask: 'What could break if I change this?',
    answer:
      'Change impact starts at the files in your Git diff and follows their dependencies outward. Each effect shows the path that leads to it and a confidence that drops with every step. It is a prediction to check, not proof.',
    alt: 'Change impact screen: a change to orderService.js traced through controllers and routes to the pages that use it',
  },
  {
    id: 'drift',
    height: 772,
    ask: 'Does the code still match what we agreed on?',
    answer:
      'Approve an architecture as the baseline. Drift lists what has changed since, and finds documentation that points at files or endpoints that no longer exist.',
    alt: 'Drift screen listing an endpoint missing from the baseline and a README line that mentions a deleted file',
  },
  {
    id: 'review',
    height: 968,
    ask: 'Which parts break our rules?',
    answer:
      'Review runs eight built-in rules, plus any you add in .unfoldstack/rules.json. Every finding points at the lines that caused it.',
    alt: 'Architecture review screen with four findings, the first being an endpoint with no authentication middleware',
  },
  {
    id: 'tour',
    height: 858,
    ask: 'I just joined. Where do I start reading?',
    answer: 'The project tour walks through what the project is, where it starts and how its main workflows run, with links to the files at each stop.',
    alt: 'Project tour screen with twelve stops, open on the first: What this project is',
  },
] as const;

/** Scene starts in public/video/unfoldstack-launch-preview.mp4, in seconds. */
export const CHAPTERS = [
  { at: 0, name: 'Tangled code' },
  { at: 15, name: 'Meet UnfoldStack' },
  { at: 20, name: 'Analyze a project' },
  { at: 30, name: 'Follow a request' },
  { at: 35, name: 'Switch diagrams' },
  { at: 40, name: 'Check a change' },
];
export const DEMO_LENGTH = 63.1;
