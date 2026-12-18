/*
 * Optional: show "Enroll" wording in place of SAP's "Book" wording
 * ("Book Courses" -> "Enroll in Courses", "Booked" -> "Enrolled").
 * Original text is remembered so turning this off restores it.
 */
TSSPlus.register({
  name: 'terms',
  setting: 'enrollTerms',
  RULES: [
    [/\bBook Courses\b/g, 'Enroll in Courses'],
    [/\bBook Course\b/g, 'Enroll in Course'],
    [/\bUnbook(ed|ing)?\b/gi, (m, s) => matchCase(m, s === 'ed' ? 'dropped' : s === 'ing' ? 'dropping' : 'drop')],
    [/\bRebook(ed|ing)?\b/gi, (m, s) => matchCase(m, 're-enroll' + (s === 'ed' ? 'ed' : s === 'ing' ? 'ing' : ''))],
    [/\bBooking(s)?\b/gi, (m, s) => matchCase(m, 'enrollment' + (s || ''))],
    [/\bBooked\b/gi, (m) => matchCase(m, 'enrolled')],
    [/\bBook(s)?\b/gi, (m, s) => matchCase(m, 'enroll' + (s || ''))]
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
        if (!/book/i.test(n.data)) return NodeFilter.FILTER_REJECT;
        const p = n.parentElement;
        if (!p || p.closest('script, style, textarea, input, [contenteditable=true], #tssplus-root')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const n of nodes) {
      let text = n.data;
      for (const [re, rep] of this.RULES) text = text.replace(re, rep);
      if (text !== n.data) {
        if (!this.originals.has(n)) this.originals.set(n, n.data);
        n.data = text;
      }
    }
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
