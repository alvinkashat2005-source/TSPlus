/*
 * Fixes TSS's wording. Shows "Enroll" wording in place of SAP's "Book" wording
 * ("Book Courses" -> "Enroll in Courses", "Booked" -> "Enrolled").
 * SAP's "CRH" is shown as units, its year 9999 as "no end date".
 * The word "book" on its own changes only where it means enrolling: a course
 * called "The Book of Nature" and a list of books stay as they are.
 */
TSSPlus.register({
  name: 'terms',
  RULES: [
    [/\bBook (Courses?|Modules?|Classes|Class|Sections?|Event Packages?)\b/g, 'Enroll in $1'],
    [/\bUnbook(ed|ing)?\b/gi, (m, s) => matchCase(m, s === 'ed' ? 'dropped' : s === 'ing' ? 'dropping' : 'drop')],
    [/\bRebook(ed|ing)?\b/gi, (m, s) => matchCase(m, 're-enroll' + (s === 'ed' ? 'ed' : s === 'ing' ? 'ing' : ''))],
    [/\bBooking(s)?\b/gi, (m, s) => matchCase(m, 'enrollment' + (s || ''))],
    [/\bBooked\b/gi, (m) => matchCase(m, 'enrolled')],
    [/^(\s*)View All Courses \(Click here\)(\s*)$/i, '$1Enrolled Courses$2'], // the home card, until TSS names it so itself
    [/^(\s*)Modules(\s*\(\d+\))?(\s*)$/, '$1Courses$2$3'], // the title of My Courses
    [/^(\s*)CNV - (?=(Letter Grade|Pass\/No Pass)\b)/, '$1'], // "converted" from the old system: nothing to act on
    [/^(\s*)(\d+(?:\.\d+)?)(\s+)CRH(\s*)$/, (m, a, n, b, c) => `${a}${n}${b}unit${Number(n) === 1 ? '' : 's'}${c}`],
    [/^(\s*)CRH(\s*)$/, '$1units$2'], // SAP's "credit hours", under the number
    [/ - 12\/31\/9999\b/, ' - no end date'], // SAP's way of saying "no end"
    [/^(\s*)12\/31\/9999(\s*)$/, '$1No end date$2'],
    [/<\/?(?:strong|b|em|i|u|p|br|span)\s*\/?>/gi, ''], // tags TSS shows as text ("<strong>If you have ...</strong>")
    [/^(\s*)Book(?=\s*(\/|$)| (Now|Selected)\b)/, '$1Enroll'], // a button: "Book", "Book / Save"
    [/\b(cannot|can not|can't|could not|couldn't|can|may|must|unable to|able to|want to|try to) book\b/g, '$1 enroll']
  ],
  start(ctx) {
    this.originals = new Map();
    this.run = () => this.replaceIn(document.body);
    ctx.onReady(this.run);
    this.unsub = ctx.onMutations(this.run);
  },
  replaceIn(root) {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => {
        if (!/book|CRH|CNV - |12\/31\/9999|^\s*No items available\.\s*$|View All Courses|^\s*Modules\b|^\s*Standard\s*$|<\/?(?:strong|b|em|i|u|p|br|span)\s*\/?>/i.test(n.data)) return NodeFilter.FILTER_REJECT;
        const p = n.parentElement;
        if (!p || p.closest('script, style, textarea, input, pre, code, [contenteditable=true], #tssplus-root')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const n of nodes) {
      let text = n.data;
      for (const [re, rep] of this.RULES) text = text.replace(re, rep);
      // My Holds has the name of a saved view ("Standard") where its title should be.
      if (/^\s*Standard\s*$/.test(text) && n.parentElement.closest('[id*="MYHOLDSList"].sapMVarMngmtTitle, [id*="MYHOLDSList"] .sapMVarMngmtTitle')) text = 'My Holds';
      if (/^\s*No items available\.\s*$/.test(text) && n.parentElement.closest('[id*="MYHOLDSList"]')) text = 'You have no holds.';
      if (text !== n.data) {
        if (!this.originals.has(n)) this.originals.set(n, n.data);
        n.data = text;
      }
    }
    for (const n of this.originals.keys()) if (!n.isConnected) this.originals.delete(n); // or every page left behind stays in memory
  },
  stop() {
    this.unsub && this.unsub();
    for (const [node, text] of this.originals) if (node.isConnected) node.data = text;
    this.originals.clear();
  }
});

function matchCase(source, word) {
  if (source === source.toUpperCase()) return word.toUpperCase();
  if (source[0] === source[0].toUpperCase()) return word[0].toUpperCase() + word.slice(1);
  return word;
}
