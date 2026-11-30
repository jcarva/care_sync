import path from 'node:path';

const MESSAGE =
  'The domain module is pure: it may import only files inside src/domain, plus the packages listed for test code. Move this dependency out of the domain.';

/** True when a relative specifier resolves to a path inside the allowed root. */
function isInsideRoot(specifier, filename, rootAbs) {
  const isRelative =
    specifier === '.' ||
    specifier === '..' ||
    specifier.startsWith('./') ||
    specifier.startsWith('../');
  if (!isRelative) return false;
  const resolved = path.resolve(path.dirname(filename), specifier);
  const rel = path.relative(rootAbs, resolved);
  return !(rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel));
}

const rule = {
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: {
          root: { type: 'string' },
          packages: { type: 'array', items: { type: 'string' } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = context.options[0] ?? {};
    const rootAbs = path.resolve(context.cwd, options.root ?? 'src/domain');
    const packages = options.packages ?? [];
    const filename = context.filename;

    function check(node, specifier) {
      const allowed =
        typeof specifier === 'string' &&
        (packages.includes(specifier) || isInsideRoot(specifier, filename, rootAbs));
      if (!allowed) context.report({ node, message: MESSAGE });
    }

    const checkSource = (node) => {
      if (node.source) check(node.source, node.source.value);
    };

    return {
      ImportDeclaration: checkSource,
      ExportNamedDeclaration: checkSource,
      ExportAllDeclaration: checkSource,
      ImportExpression(node) {
        const source = node.source;
        check(source, source.type === 'Literal' ? source.value : undefined);
      },
      TSImportEqualsDeclaration(node) {
        const ref = node.moduleReference;
        if (ref.type === 'TSExternalModuleReference') {
          const expr = ref.expression;
          check(expr, expr.type === 'Literal' ? expr.value : undefined);
        }
      },
      TSImportType(node) {
        const arg = node.argument?.literal ?? node.argument;
        check(node, arg?.type === 'Literal' ? arg.value : undefined);
      },
      CallExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'require') {
          const arg = node.arguments[0];
          check(node, arg?.type === 'Literal' ? arg.value : undefined);
        }
      },
    };
  },
};

const plugin = { rules: { 'allowed-imports': rule } };

export default plugin;
