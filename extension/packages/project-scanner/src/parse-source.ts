import ts from 'typescript';
import { redactSecrets, type EntityField } from '@unfoldstack/shared';
import { emptyFacts, type EntityFact, type FileFacts, type FunctionFact } from './facts';

const HTTP = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all']);
const ROUTER_FACTORY = /^(?:express|fastify|Fastify|Router|express\.Router|new (?:Hono|Router|Koa|Elysia))$/;
const ROUTER_NAME = /^(?:app|router|server|fastify)$|[rR]outer$|[rR]outes$/;
const CLIENT_NAME = /^(?:axios|api|http|client|request|ky|got|\$http)$|(?:Api|API|Client|Http)$/;
const MODULE_FN = '<module>';

/** Dotted name of an expression, or '' when it is not a plain reference. */
function dotted(e: ts.Expression): string {
  if (ts.isIdentifier(e)) return e.text;
  if (e.kind === ts.SyntaxKind.ThisKeyword) return 'this';
  if (ts.isPropertyAccessExpression(e)) {
    const left = dotted(e.expression);
    return left && `${left}.${e.name.text}`;
  }
  if (ts.isNonNullExpression(e) || ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) return dotted(e.expression);
  if (ts.isNewExpression(e)) return dotted(e.expression) && `new ${dotted(e.expression)}`;
  return '';
}

const isFn = (n: ts.Node | undefined): n is ts.FunctionExpression | ts.ArrowFunction =>
  !!n && (ts.isFunctionExpression(n) || ts.isArrowFunction(n));

/** Text of a string or template; placeholders become `:param`, a leading one (a base URL) is dropped. */
function literal(e: ts.Expression | undefined): string | undefined {
  if (!e) return undefined;
  if (ts.isStringLiteralLike(e)) return e.text;
  if (ts.isTemplateExpression(e)) {
    let out = e.head.text;
    e.templateSpans.forEach((s, i) => {
      out += (i === 0 && !e.head.text ? '' : ':param') + s.literal.text;
    });
    return out;
  }
  return undefined;
}

const prop = (o: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined => {
  for (const p of o.properties)
    if (ts.isPropertyAssignment(p) && p.name.getText().replace(/['"]/g, '') === name) return p.initializer;
  return undefined;
};
const requireSpec = (e: ts.Expression | undefined): string | undefined =>
  e && ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === 'require'
    ? literal(e.arguments[0])
    : undefined;

function typeName(e: ts.Expression): string {
  const d = dotted(e);
  if (d) return d.split('.').pop()!;
  if (ts.isCallExpression(e)) return typeName(e.expression);
  if (ts.isArrayLiteralExpression(e)) return 'Array';
  return 'Mixed';
}

/** Mongoose schema definitions and Sequelize `define` attributes. */
function objectFields(o: ts.ObjectLiteralExpression, sequelize: boolean): EntityField[] {
  const out: EntityField[] = [];
  const truthy = (e?: ts.Expression) => !!e && (e.kind === ts.SyntaxKind.TrueKeyword || ts.isArrayLiteralExpression(e));
  for (const p of o.properties) {
    if (!ts.isPropertyAssignment(p)) continue;
    let value: ts.Expression = p.initializer;
    let array = false;
    if (ts.isArrayLiteralExpression(value)) {
      array = true;
      if (!value.elements[0]) {
        out.push({ name: p.name.getText(), type: 'Array', required: false, unique: false });
        continue;
      }
      value = value.elements[0];
    }
    const f: EntityField = {
      name: p.name.getText().replace(/['"]/g, ''),
      type: 'Object',
      required: false,
      unique: false,
    };
    if (ts.isObjectLiteralExpression(value)) {
      let t = prop(value, 'type');
      if (t && ts.isArrayLiteralExpression(t) && t.elements[0]) {
        array = true;
        t = t.elements[0];
      }
      if (t) f.type = ts.isObjectLiteralExpression(t) ? 'Object' : typeName(t);
      else if (!sequelize) {
        // Embedded document: list its fields under a dotted name so nested references survive.
        out.push({ ...f, type: array ? 'Object[]' : 'Object' });
        out.push(...objectFields(value, true).map((n) => ({ ...n, name: `${f.name}.${n.name}` })));
        continue;
      }
      const allowNull = prop(value, 'allowNull');
      f.required = truthy(prop(value, 'required')) || allowNull?.kind === ts.SyntaxKind.FalseKeyword;
      f.unique = truthy(prop(value, 'unique'));
      if (truthy(prop(value, 'primaryKey'))) f.key = 'PK';
      const ref = prop(value, 'ref');
      const refs = prop(value, 'references');
      const target =
        (ref && (literal(ref) ?? dotted(ref))) ||
        (refs && ts.isObjectLiteralExpression(refs) && prop(refs, 'model')
          ? (literal(prop(refs, 'model')) ?? dotted(prop(refs, 'model')!))
          : '');
      if (target) {
        f.references = target;
        f.key = 'FK';
      }
    } else f.type = typeName(value);
    if (array) f.type += '[]';
    out.push(f);
  }
  if (!sequelize) out.unshift({ name: '_id', type: 'ObjectId', required: true, unique: true, key: 'PK' });
  return out;
}

function drizzleFields(o: ts.ObjectLiteralExpression): EntityField[] {
  const out: EntityField[] = [];
  for (const p of o.properties) {
    if (!ts.isPropertyAssignment(p)) continue;
    const f: EntityField = { name: p.name.getText(), type: 'unknown', required: false, unique: false };
    let e: ts.Expression = p.initializer;
    while (ts.isCallExpression(e)) {
      if (ts.isPropertyAccessExpression(e.expression)) {
        const m = e.expression.name.text;
        if (m === 'notNull') f.required = true;
        if (m === 'unique') f.unique = true;
        if (m === 'primaryKey') f.key = 'PK';
        const arg = e.arguments[0];
        if (m === 'references' && isFn(arg) && !ts.isBlock(arg.body)) {
          f.key = 'FK';
          f.references = dotted(arg.body).split('.')[0];
        }
        e = e.expression.expression;
      } else {
        f.type = dotted(e.expression);
        break;
      }
    }
    out.push(f);
  }
  return out;
}

export function parseSource(path: string, text: string): FileFacts {
  const facts = emptyFacts(path);
  const kind = /x$/.test(path) ? ts.ScriptKind.TSX : /\.[cm]?js$/.test(path) ? ts.ScriptKind.JSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
  const sourceLines = text.split(/\r?\n/);
  facts.lines = sourceLines.length;
  const lineOf = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const mark = (n: ts.Node) => {
    const line = lineOf(n);
    facts.snippets[line] ??= redactSecrets((sourceLines[line - 1] ?? '').trim()).text.slice(0, 200);
    return line;
  };

  const routers = new Set<string>();
  const clients = new Map<string, string>();
  const schemas = new Map<string, EntityField[]>();
  const stack: FunctionFact[] = [{ name: MODULE_FN, line: 1, endLine: facts.lines, calls: [] }];
  facts.functions.push(stack[0]!);
  const current = () => stack[stack.length - 1]!;
  const exported = new Set<string>();

  const within = (name: string, node: ts.Node, visitBody: () => void) => {
    const fn: FunctionFact = {
      name,
      line: mark(node),
      endLine: sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1,
      calls: [],
    };
    facts.functions.push(fn);
    stack.push(fn);
    visitBody();
    stack.pop();
  };
  const isExported = (n: ts.Node) =>
    ts.canHaveModifiers(n) && !!ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  const decorators = (n: ts.Node) =>
    (ts.canHaveDecorators(n) ? (ts.getDecorators(n) ?? []) : []).flatMap((d) => {
      const e = d.expression;
      return ts.isCallExpression(e)
        ? [{ name: dotted(e.expression), args: [...e.arguments], node: d }]
        : [{ name: dotted(e), args: [] as ts.Expression[], node: d }];
    });
  /** The function inside `asyncHandler(async (req, res) => {})`-style wrappers. */
  const unwrapFn = (e: ts.Expression | undefined): ts.FunctionExpression | ts.ArrowFunction | undefined => {
    if (isFn(e)) return e;
    if (e && ts.isCallExpression(e) && e.arguments.length <= 2) {
      const callee = dotted(e.expression);
      if (/^(?:use(?:Effect|State|Memo)|describe|it|test)$/.test(callee)) return undefined;
      return e.arguments.find(isFn);
    }
    return undefined;
  };

  /** Turns a route argument into a reference the graph builder can resolve. */
  const handlerRef = (e: ts.Expression): string[] => {
    if (ts.isArrayLiteralExpression(e)) return e.elements.flatMap(handlerRef);
    const spec = requireSpec(e);
    if (spec) return [`require:${spec}`];
    const fn = unwrapFn(e);
    if (fn) return [`inline@${lineOf(fn)}`];
    if (ts.isCallExpression(e)) {
      const d = dotted(e.expression);
      // wrap(controller.method) refers to the controller; requireRole('admin') refers to the middleware
      const inner = e.arguments.length === 1 ? dotted(e.arguments[0]!) : '';
      if (d.endsWith('.bind')) return [d.slice(0, -5)];
      return inner && /async|wrap|catch|handle/i.test(d) ? [inner] : d ? [d] : [];
    }
    const d = dotted(e);
    return d ? [d] : [];
  };

  const addEntity = (e: EntityFact) => {
    if (!facts.entities.some((x) => x.name === e.name)) facts.entities.push(e);
  };

  const visitCall = (node: ts.CallExpression) => {
    const callee = dotted(node.expression);
    const args = node.arguments;
    const first = args[0];
    const parts = callee.split('.');
    const verb = parts[parts.length - 1]!;
    const receiver = parts.slice(0, -1).join('.');
    if (callee && callee !== 'require') current().calls.push({ callee, line: mark(node) });

    // router.route('/x').get(handler).post(handler)
    if (!callee && ts.isPropertyAccessExpression(node.expression) && HTTP.has(node.expression.name.text)) {
      let inner: ts.Expression = node.expression.expression;
      while (ts.isCallExpression(inner) && ts.isPropertyAccessExpression(inner.expression)) {
        const m = inner.expression.name.text;
        if (m === 'route') {
          const p = literal(inner.arguments[0]);
          const r = dotted(inner.expression.expression);
          if (p !== undefined && r)
            facts.routes.push({
              method: node.expression.name.text.toUpperCase(),
              path: p,
              line: mark(node.expression.name),
              receiver: r,
              handlers: args.flatMap(handlerRef),
            });
          break;
        }
        if (!HTTP.has(m)) break;
        inner = inner.expression.expression;
      }
    }
    const p = literal(first);
    const isRouter = routers.has(receiver) || (!clients.has(receiver) && ROUTER_NAME.test(receiver));
    if (receiver && isRouter && HTTP.has(verb) && p !== undefined && args.length >= 2 && /^[/*]|^$/.test(p)) {
      facts.routes.push({
        method: verb === 'all' ? 'ANY' : verb.toUpperCase(),
        path: p,
        line: mark(node),
        receiver,
        handlers: args.slice(1).flatMap(handlerRef),
      });
    } else if (receiver && isRouter && (verb === 'use' || verb === 'register' || verb === 'route')) {
      const rest = p === undefined ? [...args] : args.slice(1);
      const refs = rest.flatMap(handlerRef);
      if (refs.length) facts.mounts.push({ receiver, path: p ?? '', line: mark(node), args: refs });
    }

    // HTTP clients
    if (callee === 'fetch' || callee === 'window.fetch' || callee === 'axios') {
      let url = p;
      let method = 'GET';
      const opts = callee === 'axios' && first && ts.isObjectLiteralExpression(first) ? first : args[1];
      if (opts && ts.isObjectLiteralExpression(opts)) {
        method = literal(prop(opts, 'method'))?.toUpperCase() ?? 'GET';
        url ??= literal(prop(opts, 'url'));
      }
      if (url) facts.clientCalls.push({ method, path: url, line: mark(node), fn: current().name });
    } else if (receiver && HTTP.has(verb) && p !== undefined && !isRouter) {
      if ((clients.has(receiver) || CLIENT_NAME.test(receiver)) && /\//.test(p))
        facts.clientCalls.push({
          method: verb.toUpperCase(),
          path: (clients.get(receiver) ?? '') + p,
          line: mark(node),
          fn: current().name,
        });
    }

    // Data models
    if (/(?:^|\.)model$/.test(callee) && p && args[1]) {
      const a = args[1];
      const inlineSchema =
        ts.isNewExpression(a) && a.arguments?.[0] && ts.isObjectLiteralExpression(a.arguments[0])
          ? objectFields(a.arguments[0], false)
          : undefined;
      const fields = inlineSchema ?? schemas.get(dotted(a));
      if (fields) addEntity({ name: p, variable: p, line: mark(node), fields, technology: 'Mongoose' });
    }
    if (verb === 'define' && receiver && p && args[1] && ts.isObjectLiteralExpression(args[1]))
      addEntity({
        name: p,
        variable: p,
        line: mark(node),
        fields: objectFields(args[1], true),
        technology: 'Sequelize',
      });
    if (/^(?:pg|mysql|sqlite)Table$/.test(callee) && p && args[1] && ts.isObjectLiteralExpression(args[1]))
      addEntity({ name: p, variable: p, line: mark(node), fields: drizzleFields(args[1]), technology: 'Drizzle' });

    // Raw SQL passed to a query function
    if (/^(?:query|execute|raw|all|run|prepare|\$queryRaw|\$executeRaw)$/.test(verb) && p) recordSql(p, node);
  };

  const recordSql = (sql: string, node: ts.Node) => {
    const m = /\b(?:(insert\s+into|update|delete\s+from)|from|join)\s+["`]?([a-z_][\w.]*)/i.exec(sql);
    if (m && /^\s*(?:select|insert|update|delete|with)\b/i.test(sql))
      facts.sql.push({ table: m[2]!.split('.').pop()!, write: !!m[1], line: mark(node), fn: current().name });
  };

  const visitVariable = (d: ts.VariableDeclaration, isExport: boolean) => {
    const init = d.initializer;
    const names: string[] = [];
    if (ts.isIdentifier(d.name)) names.push(d.name.text);
    else if (ts.isObjectBindingPattern(d.name))
      for (const e of d.name.elements) if (ts.isIdentifier(e.name)) names.push(e.name.text);
    if (isExport) names.forEach((n) => exported.add(n));
    const name = ts.isIdentifier(d.name) ? d.name.text : '';

    // const x = require('y') / const { a, b: c } = require('y') / const x = await import('y')
    let spec = requireSpec(init);
    let member = '';
    if (!spec && init && ts.isPropertyAccessExpression(init)) {
      spec = requireSpec(init.expression);
      member = init.name.text;
    }
    if (spec) {
      const map: Record<string, string> = {};
      if (name) map[name] = member || 'default';
      else if (ts.isObjectBindingPattern(d.name))
        for (const e of d.name.elements)
          if (ts.isIdentifier(e.name)) map[e.name.text] = e.propertyName ? e.propertyName.getText() : e.name.text;
      facts.imports.push({ spec, line: mark(d), names: map, reexport: false, typeOnly: false });
      return;
    }
    if (init && name) {
      const callee = ts.isCallExpression(init) ? dotted(init.expression) : ts.isNewExpression(init) ? dotted(init) : '';
      if (ROUTER_FACTORY.test(callee)) routers.add(name);
      if (/^(?:axios|ky|got)\.(?:create|extend)$/.test(callee) && ts.isCallExpression(init)) {
        const o = init.arguments[0];
        const base = o && ts.isObjectLiteralExpression(o) ? (literal(prop(o, 'baseURL')) ?? '') : '';
        clients.set(name, base.replace(/\/$/, ''));
      }
      if (ts.isNewExpression(init)) {
        const cls = dotted(init.expression);
        if (/(?:^|\.)Schema$/.test(cls)) {
          const o = init.arguments?.[0];
          if (o && ts.isObjectLiteralExpression(o)) schemas.set(name, objectFields(o, false));
        } else if (cls) facts.instances[name] = cls;
      }
      const fn = unwrapFn(init);
      if (fn) {
        within(name, d, () => ts.forEachChild(init, visit));
        return;
      }
      if (ts.isObjectLiteralExpression(init)) {
        visitObject(name, init);
        return;
      }
      const before = facts.entities.length;
      visit(init);
      // const User = mongoose.model('User', schema): data access goes through the variable
      for (const e of facts.entities.slice(before)) e.variable = name;
      return;
    }
    if (init) visit(init);
  };

  const visitObject = (owner: string, o: ts.ObjectLiteralExpression) => {
    for (const p of o.properties) {
      const key = p.name?.getText().replace(/['"]/g, '') ?? '';
      if (ts.isMethodDeclaration(p)) within(`${owner}.${key}`, p, () => p.body && ts.forEachChild(p.body, visit));
      else if (ts.isPropertyAssignment(p) && unwrapFn(p.initializer))
        within(`${owner}.${key}`, p, () => ts.forEachChild(p.initializer, visit));
      else visit(p);
    }
  };

  const visitClass = (c: ts.ClassLikeDeclaration) => {
    const cls = c.name?.text ?? 'default';
    if (isExported(c)) exported.add(cls);
    const decos = decorators(c);
    const controller = decos.find((d) => d.name === 'Controller');
    const classGuards = decos.filter((d) => d.name === 'UseGuards').flatMap((d) => d.args.flatMap(handlerRef));
    const entity = decos.find((d) => d.name === 'Entity');
    const fields: EntityField[] = [];
    for (const m of c.members) {
      const mname = m.name?.getText() ?? '';
      if (ts.isConstructorDeclaration(m)) {
        for (const p of m.parameters)
          if (ts.getModifiers(p)?.length && p.type && ts.isTypeReferenceNode(p.type))
            facts.props[`${cls}.${p.name.getText()}`] = p.type.typeName.getText();
        if (m.body) within(`${cls}.constructor`, m, () => ts.forEachChild(m.body!, visit));
      } else if (ts.isMethodDeclaration(m)) {
        for (const d of decorators(m)) {
          const v = d.name.toLowerCase();
          if (controller && HTTP.has(v)) {
            const guards = decorators(m)
              .filter((x) => x.name === 'UseGuards')
              .flatMap((x) => x.args.flatMap(handlerRef));
            const seg = [literal(controller.args[0]), literal(d.args[0])].filter(Boolean).join('/');
            facts.routes.push({
              method: v === 'all' ? 'ANY' : v.toUpperCase(),
              path: '/' + seg.replace(/^\/+/, ''),
              line: mark(d.node),
              receiver: `class:${cls}`,
              handlers: [...classGuards, ...guards, `${cls}.${mname}`],
            });
          }
        }
        if (m.body) within(`${cls}.${mname}`, m, () => ts.forEachChild(m.body!, visit));
      } else if (ts.isPropertyDeclaration(m)) {
        if (entity)
          for (const d of decorators(m)) {
            const rel = /^(?:ManyToOne|OneToOne)$/.test(d.name);
            if (!rel && !/Column$/.test(d.name)) continue;
            const f: EntityField = {
              name: mname,
              type: m.type?.getText() ?? 'unknown',
              required: !m.questionToken,
              unique: false,
            };
            if (/^Primary/.test(d.name)) f.key = 'PK';
            const target = d.args[0];
            if (rel && isFn(target) && !ts.isBlock(target.body)) {
              f.key = 'FK';
              f.references = dotted(target.body);
            }
            fields.push(f);
          }
        if (m.initializer && ts.isNewExpression(m.initializer))
          facts.props[`${cls}.${mname}`] = dotted(m.initializer.expression);
        else if (m.type && ts.isTypeReferenceNode(m.type)) facts.props[`${cls}.${mname}`] = m.type.typeName.getText();
        const fn = unwrapFn(m.initializer);
        if (fn) within(`${cls}.${mname}`, m, () => ts.forEachChild(m.initializer!, visit));
        else if (m.initializer) visit(m.initializer);
      }
    }
    if (entity) addEntity({ name: cls, variable: cls, line: mark(c), fields, technology: 'TypeORM' });
  };

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const names: Record<string, string> = {};
      const c = node.importClause;
      if (c?.name) names[c.name.text] = 'default';
      if (c?.namedBindings) {
        if (ts.isNamespaceImport(c.namedBindings)) names[c.namedBindings.name.text] = '*';
        else for (const e of c.namedBindings.elements) names[e.name.text] = (e.propertyName ?? e.name).text;
      }
      const typeOnly = /^import\s+type\b/.test(node.getText(sf));
      facts.imports.push({ spec: node.moduleSpecifier.text, line: mark(node), names, reexport: false, typeOnly });
      return;
    }
    if (ts.isExportDeclaration(node)) {
      const names: Record<string, string> = {};
      if (node.exportClause && ts.isNamedExports(node.exportClause))
        for (const e of node.exportClause.elements) {
          names[e.name.text] = (e.propertyName ?? e.name).text;
          exported.add(e.name.text);
        }
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier))
        facts.imports.push({
          spec: node.moduleSpecifier.text,
          line: mark(node),
          names: node.exportClause ? names : { '*': '*' },
          reexport: true,
          typeOnly: node.isTypeOnly,
        });
      return;
    }
    if (ts.isExportAssignment(node)) {
      exported.add('default');
      const fn = unwrapFn(node.expression);
      if (fn) within('default', node, () => ts.forEachChild(node.expression, visit));
      else if (ts.isObjectLiteralExpression(node.expression)) visitObject('default', node.expression);
      else visit(node.expression);
      return;
    }
    if (ts.isVariableStatement(node)) {
      const ex = isExported(node);
      node.declarationList.declarations.forEach((d) => visitVariable(d, ex));
      return;
    }
    if (ts.isVariableDeclaration(node)) return visitVariable(node, false);
    if (ts.isFunctionDeclaration(node)) {
      const name = node.name?.text ?? 'default';
      if (isExported(node)) {
        exported.add(name);
        if (node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) exported.add('default');
      }
      within(name, node, () => node.body && ts.forEachChild(node.body, visit));
      return;
    }
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) return visitClass(node);
    if (isFn(node)) {
      // Inline handlers become addressable; other callbacks belong to the enclosing function.
      const isRouteArg =
        ts.isCallExpression(node.parent) && facts.routes.some((r) => r.handlers.includes(`inline@${lineOf(node)}`));
      if (isRouteArg) within(`inline@${lineOf(node)}`, node, () => ts.forEachChild(node, visit));
      else ts.forEachChild(node, visit);
      return;
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const left = dotted(node.left);
      const cjs = /^(?:module\.)?exports(?:\.(\w+))?$/.exec(left);
      if (cjs) {
        const name = cjs[1] ?? 'default';
        exported.add(name);
        const r = node.right;
        if (unwrapFn(r)) {
          within(name, node, () => ts.forEachChild(r, visit));
          return;
        }
        if (name === 'default' && ts.isObjectLiteralExpression(r)) {
          for (const p of r.properties) if (p.name) exported.add(p.name.getText());
          visitObject('default', r);
          return;
        }
        const before = facts.entities.length;
        visit(r);
        for (const e of facts.entities.slice(before)) e.variable = 'default';
        return;
      }
      if (left.startsWith('this.') && ts.isNewExpression(node.right)) {
        const cls = [...stack]
          .reverse()
          .find((f) => f.name.includes('.'))
          ?.name.split('.')[0];
        if (cls) facts.props[`${cls}.${left.slice(5)}`] = dotted(node.right.expression);
      }
    }
    if (ts.isCallExpression(node)) {
      visitCall(node);
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const spec = literal(node.arguments[0]);
        if (spec) facts.imports.push({ spec, line: mark(node), names: {}, reexport: false, typeOnly: false });
      }
      const spec = requireSpec(node);
      if (spec) facts.imports.push({ spec, line: mark(node), names: {}, reexport: false, typeOnly: false });
    } else if (ts.isNewExpression(node)) {
      const d = dotted(node);
      if (d) current().calls.push({ callee: d, line: mark(node) });
    } else if (ts.isTaggedTemplateExpression(node)) {
      const tpl = node.template;
      const text = ts.isNoSubstitutionTemplateLiteral(tpl) ? tpl.text : tpl.head.text;
      if (/(?:sql|queryRaw|executeRaw)$/i.test(dotted(node.tag))) recordSql(text, node);
    } else if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      facts.hasJsx = true;
      const tag = node.tagName.getText();
      if (/^[A-Z]/.test(tag)) current().calls.push({ callee: `<${tag}>`, line: mark(node) });
      if (tag === 'Route') {
        let at = '';
        let component = '';
        for (const a of node.attributes.properties) {
          if (!ts.isJsxAttribute(a)) continue;
          const n = a.name.getText();
          if (n === 'path' && a.initializer && ts.isStringLiteral(a.initializer)) at = a.initializer.text;
          if (/^(?:element|component)$/i.test(n))
            component = /<?\s*([A-Z]\w*)\s*(?:\/>|>|\}|$)/.exec(a.initializer?.getText() ?? '')?.[1] ?? '';
        }
        if (at && component) facts.uiRoutes.push({ path: at, component, line: mark(node) });
      }
    } else if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const owner = node.expression.getText(sf);
      if (owner === 'process.env' || owner === 'import.meta.env') {
        const name = ts.isPropertyAccessExpression(node) ? node.name.text : literal(node.argumentExpression);
        if (name) facts.env.push({ name, line: mark(node) });
      }
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sf, visit);
  facts.exports = [...exported];
  return facts;
}
