const DIRECTIVES = [/^\s*eslint-(disable|enable)(-next-line|-line)?(\s|$)/, /^\s*@ts-expect-error(\s|:|$)/];
const EXACT = { Line: [/^\/ <reference [^>]*\/>$/], Block: [/^\* @galleryOnly $/] };

const isDirective = ({ type, value }) => type === 'Shebang' || [...DIRECTIVES, ...EXACT[type]].some((pattern) => pattern.test(value));

const noComments = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      comment:
        'Code carries no comments. Say it with names, types or a test, and record a known problem in docs/known-issues.md. Only tool directives stay.',
    },
  },
  create: (context) => ({
    Program() {
      for (const comment of context.sourceCode.getAllComments()) {
        if (!isDirective(comment)) context.report({ loc: comment.loc, messageId: 'comment' });
      }
    },
  }),
};

export default { rules: { 'no-comments': noComments } };
