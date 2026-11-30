import path from 'node:path';

const MESSAGES = {
  outside:
    'The domain module is pure: it may import only files inside src/domain, plus the packages listed for test code. Move this dependency out of the domain.',
  unchecked:
    'The domain module is pure, and this module path cannot be checked: use a fixed string path inside src/domain (no variables, expressions or glob tricks).',
  testOnly:
    'Test code stays out of production code: src/domain/testing and *.test.* files may be imported only by test files and by src/domain/testing itself.',
};

const VI_PATH_CALLS = new Set([
  'importActual',
  'importMock',
  'mock',
  'doMock',
  'unmock',
  'doUnmock',
]);

const TEST_FILE = /\.test(\.|$)/;
const GLOB_CHARS = /[*?[\]{}()+@!]/;
const REFERENCE_TAG = /^\/\s*<reference\s/i;
const REFERENCE_ATTRIBUTE = /\s(types|path)\s*=\s*(?:'([^']*)'|"([^"]*)")/gi;

/** True when an absolute path is the root or lies inside it. */
function isUnderRoot(resolved, rootAbs) {
  const rel = path.relative(rootAbs, resolved);
  return !(rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel));
}

function isRelativeSpecifier(specifier) {
  return (
    specifier === '.' ||
    specifier === '..' ||
    specifier.startsWith('./') ||
    specifier.startsWith('../')
  );
}

/** True when a relative specifier resolves to a path inside the allowed root. */
function isInsideRoot(specifier, filename, rootAbs) {
  if (!isRelativeSpecifier(specifier)) return false;
  return isUnderRoot(path.resolve(path.dirname(filename), specifier), rootAbs);
}

/** The value of a plain string or an expression-free template literal, else undefined. */
function staticString(node) {
  if (!node) return undefined;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0].value.cooked ?? undefined;
  }
  return undefined;
}

/** The name of a member property written as `.name` or as a fixed string key. */
function memberName(callee) {
  if (!callee.computed)
    return callee.property.type === 'Identifier' ? callee.property.name : undefined;
  return staticString(callee.property);
}

const rule = {
  meta: {
    type: 'problem',
    messages: MESSAGES,
    schema: {
      type: 'array',
      minItems: 1,
      maxItems: 1,
      items: [
        {
          type: 'object',
          properties: {
            root: { type: 'string', minLength: 1 },
            packages: { type: 'array', items: { type: 'string' } },
            testOnly: { type: 'array', items: { type: 'string', minLength: 1 } },
          },
          required: ['root'],
          additionalProperties: false,
        },
      ],
    },
  },
  create(context) {
    const options = context.options[0];
    const rootAbs = options.root;
    if (!path.isAbsolute(rootAbs)) {
      throw new TypeError('domain/allowed-imports: the root option must be an absolute path');
    }
    const testOnly = options.testOnly ?? [];
    if (!testOnly.every((entry) => path.isAbsolute(entry))) {
      throw new TypeError('domain/allowed-imports: every testOnly path must be absolute');
    }
    const packages = options.packages ?? [];
    const filename = context.filename;

    function isAllowed(specifier) {
      return packages.includes(specifier) || isInsideRoot(specifier, filename, rootAbs);
    }

    /** True when an absolute path is inside a test-only folder or is a test file (only where testOnly is set). */
    function inTestOnly(absPath) {
      if (testOnly.length === 0) return false;
      return (
        TEST_FILE.test(path.basename(absPath)) ||
        testOnly.some((folder) => isUnderRoot(absPath, folder))
      );
    }

    /** True when a relative specifier resolves to test-only code; a query or hash is ignored. */
    function isTestOnly(specifier) {
      if (!isRelativeSpecifier(specifier)) return false;
      const clean = specifier.replace(/[?#].*$/s, '');
      return inTestOnly(path.resolve(path.dirname(filename), clean));
    }

    function report(node, messageId) {
      context.report({ node, messageId });
    }

    /** Checks one module specifier node: unchecked when not a fixed string, outside when not allowed. */
    function check(node, value) {
      if (value === undefined) return report(node, 'unchecked');
      if (!isAllowed(value)) report(node, 'outside');
      else if (isTestOnly(value)) report(node, 'testOnly');
    }

    const checkSource = (node) => {
      if (node.source) check(node.source, staticString(node.source));
    };

    function checkGlobPattern(node, pattern) {
      if (pattern.includes('\\') || pattern.includes('{')) return report(node, 'unchecked');
      const body = pattern.startsWith('!') ? pattern.slice(1) : pattern;
      const segments = body.split('/');
      const firstMagic = segments.findIndex((segment) => GLOB_CHARS.test(segment));
      const prefixSegments = firstMagic === -1 ? segments : segments.slice(0, firstMagic);
      const rest = firstMagic === -1 ? [] : segments.slice(firstMagic);
      const prefix = prefixSegments.join('/');
      if (prefix === '' || !isInsideRoot(prefix, filename, rootAbs)) return report(node, 'outside');
      if (rest.some((segment) => segment.includes('..'))) return report(node, 'unchecked');
      // A wildcard in the last segment could match any file name, test files included.
      const last = segments[segments.length - 1];
      if (testOnly.length > 0 && (GLOB_CHARS.test(last) || TEST_FILE.test(last))) {
        return report(node, 'testOnly');
      }
      if (body !== pattern) return;
      const resolved = path.resolve(path.dirname(filename), prefix);
      const mayDescend = rest.length > 1 || rest.includes('**');
      const hitsTestOnly = testOnly.some(
        (folder) =>
          isUnderRoot(resolved, folder) ||
          (mayDescend && resolved !== folder && isUnderRoot(folder, resolved)),
      );
      if (hitsTestOnly) report(node, 'testOnly');
    }

    function checkGlob(node) {
      const [patterns, opts] = node.arguments;
      if (!patterns) return report(node, 'unchecked');
      const elements = patterns.type === 'ArrayExpression' ? patterns.elements : [patterns];
      const values = elements.map((element) => staticString(element ?? undefined));
      if (values.some((value) => value === undefined)) return report(node, 'unchecked');
      if (opts) {
        const hasBase =
          opts.type !== 'ObjectExpression' ||
          opts.properties.some(
            (prop) =>
              prop.type !== 'Property' ||
              prop.computed ||
              (prop.key.name ?? prop.key.value) === 'base',
          );
        if (hasBase) return report(node, 'unchecked');
      }
      for (const value of values) checkGlobPattern(node, value);
    }

    return {
      ImportDeclaration: checkSource,
      ExportNamedDeclaration: checkSource,
      ExportAllDeclaration: checkSource,
      ImportExpression(node) {
        check(node.source, staticString(node.source));
      },
      TSImportEqualsDeclaration(node) {
        const ref = node.moduleReference;
        if (ref.type === 'TSExternalModuleReference') {
          check(ref.expression, staticString(ref.expression));
        }
      },
      TSImportType(node) {
        const arg = node.source ?? node.argument?.literal ?? node.argument;
        check(node, staticString(arg));
      },
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type === 'Identifier' && callee.name === 'require') {
          check(node, staticString(node.arguments[0]));
          return;
        }
        if (callee.type !== 'MemberExpression') return;
        const name = memberName(callee);
        if (
          !callee.computed &&
          callee.object.type === 'MetaProperty' &&
          callee.object.meta.name === 'import' &&
          callee.object.property.name === 'meta' &&
          (name === 'glob' || name === 'globEager')
        ) {
          checkGlob(node);
        } else if (
          callee.object.type === 'Identifier' &&
          callee.object.name === 'vi' &&
          VI_PATH_CALLS.has(name)
        ) {
          // vi.mock(import('./x')) is checked by the ImportExpression handler.
          if (node.arguments[0]?.type === 'ImportExpression') return;
          check(node, staticString(node.arguments[0]));
        }
      },
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (comment.type !== 'Line') continue;
          if (!REFERENCE_TAG.test(comment.value)) continue;
          for (const match of comment.value.matchAll(REFERENCE_ATTRIBUTE)) {
            const kind = match[1].toLowerCase();
            const target = match[2] ?? match[3];
            const ok =
              kind === 'types'
                ? isAllowed(target)
                : isUnderRoot(path.resolve(path.dirname(filename), target), rootAbs);
            if (!ok) context.report({ loc: comment.loc, messageId: 'outside' });
            else if (
              (kind === 'path' || isRelativeSpecifier(target)) &&
              inTestOnly(path.resolve(path.dirname(filename), target.replace(/[?#].*$/s, '')))
            ) {
              context.report({ loc: comment.loc, messageId: 'testOnly' });
            }
          }
        }
      },
    };
  },
};

const plugin = { rules: { 'allowed-imports': rule } };

export default plugin;
