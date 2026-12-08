import assert from 'node:assert/strict';

/** The Develop page's starting point, read from rendered markup: whether
 * "Improve an existing model" and "Build a new foundation" are chosen, in that order. */
export function startingPointStates(html: string): ('true' | 'false')[] {
  const group = html.match(/<fieldset class="develop-start"[^>]*>([\s\S]*?)<\/fieldset>/)?.[1];
  assert.ok(group, 'The Develop page shows its starting-point picker.');
  assert.match(group, /Improve an existing model/); assert.match(group, /Build a new foundation/);
  return [...group.matchAll(/<input\b[^>]*type="radio"[^>]*>/g)].map(match => /\schecked=""/.test(match[0]) ? 'true' : 'false');
}

/** Which rows fill the five sections: a custom design, or a standard recipe. */
export function developRoute(html: string): 'custom' | 'recipe' | null {
  return (html.match(/data-develop-route="(custom|recipe)"/)?.[1] as 'custom' | 'recipe' | undefined) ?? null;
}

/** The forecast beside the form. */
export function developSummary(html: string): string {
  const start = html.indexOf('<aside class="develop-summary"');
  assert.ok(start >= 0, 'The Develop page shows its forecast.');
  return html.slice(start);
}
