import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

/**
 * Runs axe with its default rule set (WCAG 2.0, 2.1 and 2.2 A and AA, plus best practices) and
 * throws a readable list when any rule is violated. No rule is disabled.
 */
export async function expectNoAxeViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  if (violations.length === 0) return;
  const lines = violations.map((violation) => {
    const targets = violation.nodes.map((node) => node.target.join(' ')).join(', ');
    return `- ${violation.id} (${violation.impact ?? 'n/a'}): ${violation.help}\n    ${targets}`;
  });
  throw new Error(`${violations.length} accessibility violation(s):\n${lines.join('\n')}`);
}
