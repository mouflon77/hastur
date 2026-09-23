import fs from 'node:fs'

const sql = fs.readFileSync('scripts/apply-all-migrations.sql', 'utf8')
const expression = `(() => {
  const sql = ${JSON.stringify(sql)};
  const editors = window.monaco?.editor?.getEditors?.() || [];
  if (editors.length) {
    editors[0].setValue(sql);
    return { ok: true, via: 'monaco', len: sql.length };
  }
  const ta = document.querySelector('textarea');
  if (ta) {
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      'value',
    )?.set;
    setter?.call(ta, sql);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    return { ok: true, via: 'textarea', len: sql.length };
  }
  return { ok: false, reason: 'no editor', hasMonaco: !!window.monaco };
})()`

fs.writeFileSync(
  'scripts/cdp-set-sql.json',
  JSON.stringify({ expression, returnByValue: true }),
)
console.log('payload bytes', Buffer.byteLength(expression))
