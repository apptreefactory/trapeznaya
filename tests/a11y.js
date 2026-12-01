(() => {
  const results = [];
  function test(name, check) {
    try { check(); results.push({name, passed: true}); }
    catch (error) { results.push({name, passed: false, note: error.message}); }
  }
  function assert(value, message) { if (!value) throw new Error(message); }
  function luminance(value) {
    assert(/^#[0-9a-f]{6}$/i.test(value), 'Неизвестный цвет: ' + value);
    const channels = [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16) / 255)
      .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  }
  test('Язык документа', () => assert(document.documentElement.getAttribute('lang') === 'ru', 'Ожидался lang="ru"'));
  test('Контраст обеих тем', () => {
    const root = document.documentElement;
    const original = root.getAttribute('data-theme');
    const pairs = ['ink', 'ink-2', 'accent', 'bad', 'warn', 'steel'].flatMap(color =>
      ['paper', 'sheet'].map(background => [color, background]));
    pairs.push(...['bad', 'warn', 'steel'].map(color => [color, color + '-soft']));
    pairs.push(...['bad', 'warn', 'steel', 'accent'].map(color => ['sheet', color]), ['paper', 'ink']);
    const failures = [];
    try {
      for (const theme of ['light', 'dark']) {
        root.setAttribute('data-theme', theme);
        const style = getComputedStyle(root);
        for (const [foreground, background] of pairs) {
          const a = luminance(style.getPropertyValue('--' + foreground).trim());
          const b = luminance(style.getPropertyValue('--' + background).trim());
          const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          if (contrast < 4.5) failures.push(`${theme}: ${foreground}/${background} = ${contrast.toFixed(3)}`);
        }
      }
    } finally {
      if (original === null) root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', original);
    }
    assert(!failures.length, failures.join('; '));
  });
  const pre = document.createElement('pre');
  pre.id = 'test-results';
  pre.hidden = true;
  pre.textContent = JSON.stringify({results});
  document.body.appendChild(pre);
})();
