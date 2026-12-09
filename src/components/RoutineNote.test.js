import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { RoutineNote } from './RoutineNote.ts';

test('routine notes render HTML-looking content as plain text', () => {
  const markup = renderToStaticMarkup(RoutineNote({ note: '<img src=x onerror=alert(1)>\nSecond line' }));

  assert.match(markup, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(markup, /<img/);
  assert.match(markup, /Second line/);
});
