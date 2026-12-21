// Use DSH's measured chat column (sidebars already removed). Its registered
// resolved width drives messages, composer, progress cards and dock clearances.
// The native handle preference stays untouched and continues to be the base.
// MarkdownText renders a scroll wrapper followed by a semantic table with a
// thead. Retain DSH's fill/wide sizing, focus, scroll controls and alignment.
const replyArea = '[data-conversation-content][data-conversation-region="chat"]:not([data-wd-planet-pane]) [data-chat-node-key]';
const replyTable = replyArea + " div > table:has(> thead)";
export const conversationStyles = `
[data-conversation-content][data-conversation-region="chat"]:not([data-conversation-variant="embedded"]):not([data-wd-planet-pane]) {
  --wd-chat-room: var(--dsh-conversation-column-width, 0px);
  --wd-wide-gain: clamp(0px, calc((var(--wd-chat-room) - 980px) * .96), 520px);
  --wd-chat-base: var(--dsh-chat-user-width, 744px);
  --dsh-chat-content-width-resolved: min(
    max(680px, calc(var(--wd-chat-room) - 176px)),
    max(var(--wd-chat-base), min(1248px, calc(var(--wd-chat-base) + var(--wd-wide-gain))))
  );
}
[data-conversation-content][data-conversation-region="chat"]:not([data-conversation-variant="embedded"]):not([data-wd-planet-pane]) [data-composer-dock] [data-composer-card] {
  --wd-input-paper: var(--wd-palette-page, var(--dsw-alias-bg-base, Canvas));
  --wd-input-tint: var(--dsw-specific-input-major, transparent);
  background-color: Canvas;
  background-image: linear-gradient(var(--wd-input-tint),var(--wd-input-tint)), linear-gradient(var(--wd-input-paper),var(--wd-input-paper));
}
${replyTable} {
  --wd-table-ink: var(--wd-palette-text, var(--dsw-alias-label-primary, currentColor));
  --wd-table-hairline: color-mix(in srgb, var(--wd-table-ink) 12%, transparent);
  --wd-table-pad: clamp(10px, 1.9%, 16px);
  border: 1px solid var(--wd-table-hairline);
  border-spacing: 0;
  border-collapse: separate;
  border-radius: 11px;
  background: transparent;
  color: var(--wd-table-ink);
}
${replyTable} > :is(thead,tbody) > tr > :is(th,td) {
  box-sizing: border-box;
  padding: 10px var(--wd-table-pad);
  border: none;
  background: transparent;
  color: inherit;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
/* Three 100px cells plus the outline overrun a narrow split pane. Keep the
   native minimum on scrollable comparison tables and relax it on fill rows. */
${replyArea} div:not(.md-table-wide) > table:has(> thead) > :is(thead,tbody) > tr > :is(th,td) {
  min-width: min(100px, 28%);
}
${replyTable} > thead > tr > th {
  padding-block: 9px;
  font-weight: 600;
  background-color: color-mix(in srgb, var(--wd-table-ink) 5%, transparent);
}
${replyTable} > thead > tr:first-child > th:first-child { border-start-start-radius: 10px; }
${replyTable} > thead > tr:first-child > th:last-child { border-start-end-radius: 10px; }
${replyTable} > tbody > tr > td { border-top: 1px solid var(--wd-table-hairline); }
${replyTable} > tbody > tr:last-child > td:first-child { border-end-start-radius: 10px; }
${replyTable} > tbody > tr:last-child > td:last-child { border-end-end-radius: 10px; }
${replyTable} > tbody > tr:is(:hover,:focus-within) > td {
  background-color: color-mix(in srgb, var(--wd-palette-accent, var(--wd-table-ink)) 5%, transparent);
}
${replyTable} :is(td,th) code {
  background-color: color-mix(in srgb, var(--wd-table-ink) 6%, transparent);
  color: inherit;
  border-color: transparent;
  overflow-wrap: anywhere;
}
@media (forced-colors: active) {
  ${replyTable} { --wd-table-hairline: CanvasText; }
}
`;
