// Joining the PDF text layer's runs of text into a quote.

/**
 * Whether the text run `next` starts a new line after `previous`: a `<br>`
 * (or other element boundary, such as a page) between them, or its box
 * sitting lower or higher than the last one by over half a line.
 */
export function startsNewLine(last: DOMRect | undefined, first: DOMRect | undefined, previous: Node | null, next: Node): boolean {
  if (previous) {
    const prevEl = previous.parentElement;
    const nextEl = next.parentElement;
    if (prevEl && nextEl && prevEl.closest(".lumod-text-layer") !== nextEl.closest(".lumod-text-layer")) return true;
    for (let el = prevEl?.nextSibling ?? null; el && el !== nextEl; el = el.nextSibling) {
      if (el.nodeName === "BR") return true;
    }
  }
  if (!last || !first) return false;
  const height = Math.max(1, Math.min(last.height, first.height));
  return Math.abs((first.top + first.bottom) / 2 - (last.top + last.bottom) / 2) > height / 2;
}
