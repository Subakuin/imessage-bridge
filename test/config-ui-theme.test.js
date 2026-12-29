const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ui = path.join(__dirname, '../config-ui');
const css = fs.readFileSync(path.join(ui, 'styles.css'), 'utf8');

function palette(selector) {
  const start = css.indexOf(`${selector} {`);
  assert.ok(start >= 0, `missing ${selector}`);
  return Object.fromEntries([...css.slice(start, css.indexOf('\n}', start)).matchAll(/^\s+(--[\w-]+):\s*([^;]+);/gm)].map(match => [match[1], match[2]]));
}
const themes = { light: palette(':root'), dark: palette(':root[data-theme="dark"]') };

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return .2126 * r + .7152 * g + .0722 * b;
}
function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + .05) / (low + .05);
}

test('light and dark define the same colors, and no color is used without being defined', () => {
  assert.deepEqual(Object.keys(themes.dark).sort(), Object.keys(themes.light).sort());
  const defined = new Set([...css.matchAll(/^\s+(--[\w-]+):/gm)].map(match => match[1]));
  for (const [, name] of css.matchAll(/var\((--[\w-]+)/g)) assert.ok(defined.has(name), `${name} is not defined`);
});

test('text reaches 4.5:1 and control outlines reach 3:1 in both themes', () => {
  const text = [
    ...['--text', '--text-2', '--muted'].flatMap(color => ['--bg', '--surface', '--surface-2', '--inset', '--hover'].map(on => [color, on])),
    ...['--text', '--text-2', '--muted', '--accent-text'].map(color => [color, '--accent-soft']),
    ['--accent-text', '--surface'], ['--accent-text', '--bg'], ['--accent-hover', '--surface'],
    ['--accent-ink', '--accent'], ['--accent-ink', '--accent-hover'],
    ['--warning', '--warning-soft'], ['--warning', '--surface'], ['--text', '--warning-soft'], ['--muted', '--warning-soft'],
    ['--danger', '--danger-soft'], ['--danger', '--surface'], ['--danger', '--surface-2'], ['--code-text', '--code-bg']
  ];
  const outline = [['--control-line', '--surface'], ['--control-line', '--inset'], ['--accent', '--surface'], ['--accent', '--bg'], ['--switch-on', '--surface'], ['--switch-off', '--surface']];
  for (const [name, colors] of Object.entries(themes)) {
    for (const [pairs, minimum] of [[text, 4.5], [outline, 3]]) for (const [front, back] of pairs) {
      const ratio = contrast(colors[front], colors[back]);
      assert.ok(ratio >= minimum, `${name}: ${front} on ${back} is ${ratio.toFixed(2)}:1, needs ${minimum}:1`);
    }
  }
});

function runTheme({ saved = null, systemDark = false, blocked = false } = {}) {
  const store = new Map(saved === null ? [] : [['bridge.theme', saved]]);
  const listeners = {}, root = { dataset: {} }, layouts = [];
  const buttons = ['system', 'light', 'dark'].map(choice => ({ dataset: { themeChoice: choice }, attributes: {}, setAttribute(name, value) { this.attributes[name] = value; }, closest() { return this; } }));
  const media = { matches: systemDark, addEventListener: (type, listener) => { listeners.system = listener; } };
  const localStorage = {
    getItem: key => { if (blocked) throw new Error('blocked'); return store.get(key) ?? null; },
    setItem: (key, value) => { if (blocked) throw new Error('blocked'); store.set(key, value); }
  };
  vm.runInNewContext(fs.readFileSync(path.join(ui, 'theme.js'), 'utf8'), {
    localStorage,
    window: { matchMedia: () => media, addEventListener: (type, listener) => { listeners[type] = listener; } },
    document: { documentElement: root, body: { get offsetHeight() { layouts.push({ ...root.dataset }); return 0; } }, querySelectorAll: () => buttons, addEventListener: (type, listener) => { listeners[type] = listener; } }
  });
  return {
    root, store, layouts,
    pressed: () => buttons.filter(button => button.attributes['aria-pressed'] === 'true').map(button => button.dataset.themeChoice),
    choose: choice => listeners.click({ target: buttons.find(button => button.dataset.themeChoice === choice) }),
    setSystem: dark => { media.matches = dark; listeners.system(); },
    otherTab: value => { store.set('bridge.theme', value); listeners.storage({ key: 'bridge.theme' }); }
  };
}

test('the theme follows the system by default and an explicit choice wins', () => {
  const page = runTheme({ systemDark: true });
  assert.equal(page.root.dataset.theme, 'dark');
  assert.deepEqual(page.pressed(), ['system']);
  page.setSystem(false);
  assert.equal(page.root.dataset.theme, 'light');
  page.choose('dark');
  assert.equal(page.root.dataset.theme, 'dark');
  assert.equal(page.store.get('bridge.theme'), 'dark');
  page.setSystem(false);
  assert.equal(page.root.dataset.theme, 'dark');
  page.choose('system');
  assert.equal(page.root.dataset.theme, 'light');
  page.otherTab('dark');
  assert.equal(page.root.dataset.theme, 'dark');
  assert.deepEqual(page.pressed(), ['dark']);
});

test('new colors are applied while transitions are off, and transitions come back right away', () => {
  const page = runTheme();
  page.choose('dark');
  assert.deepEqual(page.layouts.at(-1), { theme: 'dark', themeSwitching: '' });
  assert.deepEqual(page.root.dataset, { theme: 'dark' });
});

test('a saved choice applies at once; unknown values and blocked storage fall back to the system', () => {
  assert.equal(runTheme({ saved: 'light', systemDark: true }).root.dataset.theme, 'light');
  assert.equal(runTheme({ saved: 'sepia', systemDark: true }).root.dataset.theme, 'dark');
  const blocked = runTheme({ blocked: true });
  assert.equal(blocked.root.dataset.theme, 'light');
  blocked.choose('dark');
  assert.equal(blocked.root.dataset.theme, 'dark');
});

test('the page loads the theme before its styles so the first paint has the right colors', () => {
  const html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8');
  const script = html.indexOf('<script src="/theme.js"></script>');
  assert.ok(script > 0 && script < html.indexOf('href="/styles.css"') && script < html.indexOf('</head>'));
  for (const [, id] of html.matchAll(/<use href="#([\w-]+)"/g)) assert.ok(html.includes(`<symbol id="${id}"`), `missing icon ${id}`);
});
