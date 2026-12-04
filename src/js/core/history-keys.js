// history-keys.js - which undo/redo shortcut (if any) a keydown is.
//
// The preview is not an editor, so it has no history of its own; its edits
// (inline block edits, checkbox toggles, table operations) all land in the
// pane's source editor. These keys, pressed with the preview focused, are
// forwarded there.

/**
 * @param {{key: string, ctrlKey?: boolean, metaKey?: boolean,
 *   shiftKey?: boolean, altKey?: boolean}} e
 * @returns {'undo'|'redo'|null}
 *   Ctrl/Cmd+Z → undo; Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y → redo. Alt must be up
 *   (Ctrl+Alt is AltGr on some layouts, i.e. typing a character).
 */
export function historyKeyAction(e) {
  if (!e || !(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const key = String(e.key || '').toLowerCase();
  if (key === 'z') return e.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && !e.shiftKey) return 'redo';
  return null;
}
