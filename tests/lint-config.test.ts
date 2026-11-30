import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint();

async function lint(code: string) {
  const [result] = await eslint.lintText(code, { filePath: 'src/x.tsx' });
  return result?.messages ?? [];
}

describe('lint configuration', () => {
  it('reports accessibility problems from the strict jsx-a11y rule set', async () => {
    const ids = (await lint('export const X = () => <div onClick={() => {}} />;\n')).map(
      (message) => message.ruleId,
    );
    expect(ids).toContain('jsx-a11y/click-events-have-key-events');
    expect(ids).toContain('jsx-a11y/no-static-element-interactions');
  });

  it('accepts a clean component', async () => {
    expect(await lint('export const X = () => <button type="button">Go</button>;\n')).toEqual([]);
  });
}, 30_000);
