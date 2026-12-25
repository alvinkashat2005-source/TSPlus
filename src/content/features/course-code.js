/*
 * TSS search only finds courses typed as "CSE-012". This rewrites what people
 * naturally type ("cse 12", "math20c") into that format when they search.
 */
TSSPlus.register({
  name: 'course-code',
  start(ctx) {
    const looksLikeSearch = (input) => {
      if (!(input instanceof HTMLInputElement)) return false;
      if (input.type === 'password' || input.getRootNode().host?.id.startsWith('tss')) return false; // TS+'s own boxes, in their shadow roots
      if (input.type === 'search' || input.closest('.sapMSF, .sapMSearchField, [role=search]')) return true;
      // The end of the id only: every filter in Schedule of Classes has "MODULE" at the start of its own (Building: "CENTR 115").
      const hint = [input.placeholder, input.getAttribute('aria-label'), input.title, input.id.split(/--|::/).pop(), input.name].join(' ');
      return /search|course|class|subject|module|catalog|find/i.test(hint);
    };

    const rewrite = (input) => {
      if (!looksLikeSearch(input)) return false;
      const next = ctx.parse.normalizeCourseCode(input.value);
      if (!next || next === input.value) return false;
      // Use the native setter and an input event so UI5's own model sees the change.
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, next);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      ctx.toast(`Searching for ${next}`, { timeout: 1600, id: 'code-fix' });
      return true;
    };

    this.onKey = (e) => {
      if (e.key === 'Enter' && !e.isComposing) rewrite(e.composedPath()[0]);
    };
    // Clicking the magnifier icon of a UI5 SearchField.
    this.onPointer = (e) => {
      const icon = e.target.closest && e.target.closest('.sapMSFS, .sapMSFB, [id$="-search"]');
      if (!icon) return;
      const input = icon.closest('.sapMSF, .sapMSearchField')?.querySelector('input');
      if (input) rewrite(input);
    };
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('pointerdown', this.onPointer, true);
  },
  stop() {
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('pointerdown', this.onPointer, true);
  }
});
