// Undo / redo of edits made in the preview.
//
// Regression: finishing an inline edit (or toggling a checkbox, or a table
// op) leaves focus on the preview container, which is not an editor, so
// Ctrl+Z went nowhere. And Tab to the next table cell opens a fresh inline
// editor with an empty history, so Ctrl+Z there could not undo the previous
// cell either.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { historyKeyAction } from '../core/history-keys.js';
import { initPreview, renderMarkdown } from '../core/preview.js';
import { startInlineEdit, cancelInlineEdit, isInlineEditing } from '../core/preview-edit.js';
import { createInlineEditor } from '../core/editor.js';

describe('historyKeyAction', () => {
  it.each([
    [{ key: 'z', ctrlKey: true }, 'undo'],
    [{ key: 'z', metaKey: true }, 'undo'],
    [{ key: 'Z', ctrlKey: true, shiftKey: true }, 'redo'],
    [{ key: 'z', metaKey: true, shiftKey: true }, 'redo'],
    [{ key: 'y', ctrlKey: true }, 'redo'],
    [{ key: 'Y', ctrlKey: true }, 'redo'],
  ])('%o → %s', (e, want) => {
    expect(historyKeyAction(e)).toBe(want);
  });

  it.each([
    [{ key: 'z' }],
    [{ key: 'z', shiftKey: true }],
    [{ key: 'z', ctrlKey: true, altKey: true }],
    [{ key: 'y', ctrlKey: true, shiftKey: true }],
    [{ key: 'x', ctrlKey: true }],
    [{ key: 'Control', ctrlKey: true }],
    [{ ctrlKey: true }],
  ])('%o → null', (e) => {
    expect(historyKeyAction(e)).toBeNull();
  });

  it('handles null', () => {
    expect(historyKeyAction(null)).toBeNull();
  });
});

describe('preview container forwards undo / redo', () => {
  let container;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    cancelInlineEdit();
    container.remove();
  });

  function press(target, init) {
    const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(ev);
    return ev;
  }

  it('Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z call onHistory with the container', () => {
    const onHistory = vi.fn();
    initPreview(container, { onHistory });
    renderMarkdown('para\n', '', container);

    const e1 = press(container, { key: 'z', ctrlKey: true });
    const e2 = press(container.querySelector('p'), { key: 'y', ctrlKey: true });
    press(container, { key: 'Z', ctrlKey: true, shiftKey: true });

    expect(onHistory.mock.calls).toEqual([
      ['undo', container],
      ['redo', container],
      ['redo', container],
    ]);
    expect(e1.defaultPrevented).toBe(true);
    expect(e2.defaultPrevented).toBe(true);
  });

  it('ignores other keys', () => {
    const onHistory = vi.fn();
    initPreview(container, { onHistory });
    const ev = press(container, { key: 'z' });
    press(container, { key: 'c', ctrlKey: true });
    expect(onHistory).not.toHaveBeenCalled();
    expect(ev.defaultPrevented).toBe(false);
  });

  it('leaves keys in an open inline editor to that editor', () => {
    const onHistory = vi.fn();
    initPreview(container, { onHistory });
    renderMarkdown('para\n', '', container);
    let view;
    startInlineEdit({
      container,
      blockEl: container.querySelector('p'),
      text: 'para',
      mountEditor: (host, text, handlers, cursor) => {
        view = createInlineEditor(host, text, handlers, cursor);
        return view;
      },
      onCommit: () => {},
    });
    press(view.contentDOM, { key: 'z', ctrlKey: true });
    expect(onHistory).not.toHaveBeenCalled();
  });

  it('works without onHistory', () => {
    initPreview(container, {});
    const ev = press(container, { key: 'z', ctrlKey: true });
    expect(ev.defaultPrevented).toBe(false);
  });
});

describe('Ctrl+Z in an inline editor with nothing to undo', () => {
  let parent;

  beforeEach(() => {
    parent = document.createElement('div');
    document.body.appendChild(parent);
  });

  afterEach(() => {
    cancelInlineEdit();
    parent.remove();
  });

  function press(view, init) {
    const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    view.contentDOM.dispatchEvent(ev);
    return ev;
  }

  it('asks the caller to undo what came before', () => {
    const undoPast = vi.fn();
    const view = createInlineEditor(parent, 'abc', { commit: () => {}, undoPast }, 3);
    const ev = press(view, { key: 'z', ctrlKey: true });
    expect(undoPast).toHaveBeenCalledTimes(1);
    expect(ev.defaultPrevented).toBe(true);
    view.destroy();
  });

  it('undoes its own typing first, and only then reaches past it', () => {
    const undoPast = vi.fn();
    const view = createInlineEditor(parent, 'abc', { commit: () => {}, undoPast }, 3);
    view.dispatch({ changes: { from: 3, insert: 'd' }, userEvent: 'input.type' });
    press(view, { key: 'z', ctrlKey: true });
    expect(view.state.doc.toString()).toBe('abc');
    expect(undoPast).not.toHaveBeenCalled();
    press(view, { key: 'z', ctrlKey: true });
    expect(undoPast).toHaveBeenCalledTimes(1);
    view.destroy();
  });

  it('without undoPast, Ctrl+Z stays a plain (no-op) undo', () => {
    const view = createInlineEditor(parent, 'abc', { commit: () => {} }, 3);
    press(view, { key: 'z', ctrlKey: true });
    expect(view.state.doc.toString()).toBe('abc');
    view.destroy();
  });

  it('startInlineEdit closes the edit unchanged, then calls onUndoPast', () => {
    const container = document.createElement('div');
    container.tabIndex = 0;
    container.innerHTML = '<p data-source-line="1">body</p>';
    parent.appendChild(container);
    const order = [];
    let view;
    startInlineEdit({
      container,
      blockEl: container.querySelector('p'),
      text: 'body',
      mountEditor: (host, text, handlers, cursor) => {
        view = createInlineEditor(host, text, handlers, cursor);
        return view;
      },
      onCommit: (edited) => order.push(['commit', edited]),
      onUndoPast: () => order.push(['undoPast', isInlineEditing()]),
    });
    press(view, { key: 'z', ctrlKey: true });
    expect(order).toEqual([
      ['commit', 'body'],
      ['undoPast', false],
    ]);
    expect(container.querySelector('p')).not.toBeNull();
    expect(document.activeElement).toBe(container);
  });
});
