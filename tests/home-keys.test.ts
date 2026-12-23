import test from 'node:test';
import assert from 'node:assert/strict';
import { getNextRouteIndex, shouldIgnoreHeroArrowKey } from '../src/lib/homeKeys.ts';

function fakeTarget(overrides: Partial<{
  tagName: string;
  isContentEditable: boolean;
  contentEditableAttr: string | null;
  closestMatch: string | null;
}>): EventTarget {
  return {
    tagName: overrides.tagName ?? 'DIV',
    isContentEditable: overrides.isContentEditable ?? false,
    getAttribute: (name: string) =>
      name === 'contenteditable' ? (overrides.contentEditableAttr ?? null) : null,
    closest: (selector: string) =>
      overrides.closestMatch && selector.includes(overrides.closestMatch)
        ? ({} as Element)
        : null,
  } as unknown as EventTarget;
}

test('shouldIgnoreHeroArrowKey allows bare ArrowLeft/ArrowRight on non-editable targets', () => {
  assert.equal(shouldIgnoreHeroArrowKey({ key: 'ArrowRight', target: fakeTarget({}) }, { dialogOpen: false }), false);
  assert.equal(shouldIgnoreHeroArrowKey({ key: 'ArrowLeft', target: fakeTarget({ tagName: 'BUTTON' }) }, { dialogOpen: false }), false);
  assert.equal(shouldIgnoreHeroArrowKey({ key: 'ArrowDown', target: fakeTarget({}) }, { dialogOpen: false }), true);
  assert.equal(shouldIgnoreHeroArrowKey({ key: 'ArrowRight', defaultPrevented: true, target: fakeTarget({}) }, { dialogOpen: false }), true);
});

test('shouldIgnoreHeroArrowKey ignores modifiers, inputs, editable, and dialogs', () => {
  assert.equal(shouldIgnoreHeroArrowKey({ key: 'ArrowRight', altKey: true }, { dialogOpen: false }), true);
  assert.equal(shouldIgnoreHeroArrowKey({ key: 'ArrowRight', ctrlKey: true }, { dialogOpen: false }), true);
  assert.equal(shouldIgnoreHeroArrowKey({ key: 'ArrowRight', metaKey: true }, { dialogOpen: false }), true);
  assert.equal(shouldIgnoreHeroArrowKey({ key: 'ArrowRight', shiftKey: true }, { dialogOpen: false }), true);

  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT', 'OPTION']) {
    assert.equal(
      shouldIgnoreHeroArrowKey({ key: 'ArrowLeft', target: fakeTarget({ tagName }) }, { dialogOpen: false }),
      true,
      `should ignore ${tagName}`,
    );
  }

  assert.equal(
    shouldIgnoreHeroArrowKey({ key: 'ArrowRight', target: fakeTarget({ isContentEditable: true }) }, { dialogOpen: false }),
    true,
  );
  assert.equal(
    shouldIgnoreHeroArrowKey({ key: 'ArrowRight', target: fakeTarget({ closestMatch: 'contenteditable' }) }, { dialogOpen: false }),
    true,
  );
  assert.equal(
    shouldIgnoreHeroArrowKey({ key: 'ArrowRight', target: fakeTarget({ closestMatch: 'dialog' }) }, { dialogOpen: false }),
    true,
  );
  assert.equal(
    shouldIgnoreHeroArrowKey({ key: 'ArrowRight', target: fakeTarget({}) }, { dialogOpen: true }),
    true,
  );
});

test('getNextRouteIndex wraps cleanly and handles empty/single lists', () => {
  assert.equal(getNextRouteIndex(0, 0, 'ArrowRight'), -1);
  assert.equal(getNextRouteIndex(0, 1, 'ArrowRight'), 0);
  assert.equal(getNextRouteIndex(0, 1, 'ArrowLeft'), 0);
  assert.equal(getNextRouteIndex(0, 5, 'ArrowRight'), 1);
  assert.equal(getNextRouteIndex(4, 5, 'ArrowRight'), 0);
  assert.equal(getNextRouteIndex(0, 5, 'ArrowLeft'), 4);
  assert.equal(getNextRouteIndex(2, 5, 'ArrowLeft'), 1);
});
