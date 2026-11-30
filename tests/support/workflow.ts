/** Returns the lines of one job block of a workflow, or `[]` when the job is missing. */
export function jobLines(text: string, name: string): string[] {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line === `  ${name}:`);
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {2}\S/.test(line));
  return end === -1 ? rest : rest.slice(0, end);
}

/** A pin is `owner/repo[/path]@<40-hex SHA>` plus a `# vX.Y.Z` comment, not a placeholder. */
export function isValidPin(line: string): boolean {
  const match =
    /^(?:- )?uses: [\w.-]+\/[\w.-]+(?:\/[\w.-]+)*@([0-9a-f]{40}) # v(\d+)\.\d+\.\d+$/.exec(
      line.trim(),
    );
  if (!match) return false;
  const [, sha = '', major = '0'] = match;
  return new Set(sha).size > 1 && Number(major) > 0;
}

/** Returns the dedented body of the first `run: |` block in a step. */
export function runScript(step: string): string {
  const lines = step.split('\n');
  const at = lines.findIndex((line) => /^ +run: \|$/.test(line));
  if (at === -1) throw new Error('run block not found');
  const rest = lines.slice(at + 1);
  const first = rest.find((line) => line.trim() !== '') ?? '';
  const indent = /^ */.exec(first)?.[0].length ?? 0;
  const end = rest.findIndex((line) => line.trim() !== '' && !line.startsWith(' '.repeat(indent)));
  const body = end === -1 ? rest : rest.slice(0, end);
  return body.map((line) => line.slice(indent)).join('\n');
}
