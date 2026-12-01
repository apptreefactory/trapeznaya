(() => {
  const results = [];
  const el = selector => document.querySelector(selector);
  const seenKey = 'trapeznaya:seen';
  const expectedLabel = 'Версия 7 от 01.12.2026';
  const expectedUrl = 'https://apptreefactory.github.io/trapeznaya/versions/';
  const expectedChanges = [
    'Шаги — в панели слева, на телефоне — в меню',
    'Новый проект начинается с расспроса',
    'Кнопка «Готовность» показывает, чего не хватает для задания',
    'Правки подбора собраны в одном месте',
    'Имеющееся оборудование добавляется из каталога, видно, что под замену',
    '«Инженерия» показывает каждому специалисту своё'
  ];

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  function test(id, name, check) {
    try {
      results.push({id, name, passed:true, note:check()});
    } catch (error) {
      results.push({id, name, passed:false, note:error.message});
    }
  }

  function checkLink(link, label) {
    assert(link?.textContent === label && link.href === expectedUrl &&
      link.target === '_blank' && link.rel === 'noopener', 'Неверная ссылка ' + label);
  }

  function checkChanges(block) {
    assert(JSON.stringify([...block.querySelectorAll('li')].map(item => item.textContent)) ===
      JSON.stringify(expectedChanges), 'Неверный список изменений');
    checkLink(block.querySelector('a'), 'Все версии');
  }

  test(1, 'Версия в подвале, меню и файле', () => {
    assert(el('footer.foot #app-version').textContent === expectedLabel, 'Неверная версия в подвале');
    el('#proj-menu-btn').click();
    checkLink(el('#proj-menu a[role="menuitem"]'), expectedLabel);
    closeProjMenu();
    assert(JSON.parse(projectFile(exampleData())).appVersion === 7, 'Неверная версия в файле');
    go(8);
    const help = el('#main .stack > section:last-child');
    assert(help?.querySelector('h3').textContent === 'Что нового', 'Нет последнего блока в справке');
    checkChanges(help);
    go(0);
  });

  test(2, 'Показ и закрытие окна «Что нового»', () => {
    const current = String(APP_VERSION.n);
    const overlay = () => el('#whats-new-ov');
    const closeButton = () => el('#whats-new-close');
    assert(!overlay() && localStorage.getItem(seenKey) === current, 'Ошибка первого запуска без проектов');
    const returnTarget = el('#pj-screen [data-pa="new"]');
    returnTarget.focus();

    localStorage.setItem(seenKey, String(APP_VERSION.n - 1));
    showWhatsNewOnStartup();
    assert(overlay() && localStorage.getItem(seenKey) === current, 'Нет окна после обновления');
    assert(el('#whats-new-h').textContent === 'Что нового', 'Неверный заголовок');
    checkChanges(overlay());
    assert(document.activeElement === closeButton(), 'Фокус не перешёл в окно');
    closeButton().dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}));
    assert(!overlay() && document.activeElement === returnTarget, 'Escape не закрыл окно или не вернул фокус');

    const data = exampleData();
    data.pid = 'version-test';
    localStorage.setItem(STORE.PK + data.pid, JSON.stringify(data));
    localStorage.setItem(STORE.IX, JSON.stringify([{id:data.pid, name:data.name}]));
    localStorage.removeItem(seenKey);
    showWhatsNewOnStartup();
    assert(overlay() && localStorage.getItem(seenKey) === current, 'Нет окна с проектом без отметки');
    overlay().click();
    assert(!overlay() && document.activeElement === returnTarget, 'Подложка не закрыла окно или не вернула фокус');
    showWhatsNewOnStartup();
    assert(!overlay(), 'Окно повторилось для текущей версии');

    localStorage.setItem(seenKey, String(APP_VERSION.n - 1));
    showWhatsNewOnStartup();
    closeButton().click();
    assert(!overlay() && document.activeElement === returnTarget, 'Кнопка не закрыла окно или не вернула фокус');
    localStorage.removeItem(STORE.PK + data.pid);
    localStorage.removeItem(STORE.IX);
  });

  test(3, 'Открытие файлов разных версий', () => {
    const file = JSON.parse(projectFile(exampleData()));
    const parse = () => parseProjectText(JSON.stringify(file));
    const open = () => importProjectText(JSON.stringify(file), 'Проект.json');
    const current = parse();
    assert(current.data && !current.newer, current.error || 'Неверная пометка текущей версии');
    delete file.appVersion;
    const old = parse();
    assert(old.data && !old.newer, old.error || 'Файл без версии не открылся');
    file.appVersion = APP_VERSION.n + 1;
    open();
    assert(el('#pj-open') && el('#pj-ov .warn')?.textContent ===
      'Файл создан в более новой версии приложения, часть данных может не показаться',
      'Нет предупреждения и кнопки открытия');
    closePjDialog();
    file.format = PJ_FORMAT + 1;
    open();
    assert(!el('#pj-open') && el('#pj-ov .bad')?.textContent ===
      'Файл создан в более новой версии. Обновите приложение.', 'Новый формат не отвергнут');
    closePjDialog();
  });

  test(4, '50 шагов отмены и повтора', () => {
    closeProjects();
    S = exampleState();
    go(0);
    undoStack = [];
    redoStack = [];
    lastSnap = snap();
    for (let i = 1; i <= 51; i++) {
      S.name = 'Шаг ' + i;
      lastPush = 0;
      commit();
    }
    const undo = el('#undo'), redo = el('#redo');
    for (let i = 50; i >= 1; i--) {
      assert(!undo.disabled, 'Недоступна отмена до шага ' + i);
      undo.click();
      assert(S.name === 'Шаг ' + i, 'Не восстановлен шаг ' + i);
    }
    assert(undo.disabled, 'Доступно больше 50 отмен');
    for (let i = 2; i <= 51; i++) {
      assert(!redo.disabled, 'Недоступен повтор до шага ' + i);
      redo.click();
      assert(S.name === 'Шаг ' + i, 'Не повторён шаг ' + i);
    }
    assert(redo.disabled, 'Доступно больше 50 повторов');

    S = JSON.parse(document.getElementById('version-large-fixture').textContent).project;
    const snapshot = snap();
    const utf8Bytes = 50 * new TextEncoder().encode(snapshot).byteLength;
    const utf16Bytes = 50 * snapshot.length * 2;
    return '50 снимков large.json — ' + utf8Bytes + ' байт в UTF-8, ' +
      utf16Bytes + ' байт в UTF-16 без накладных расходов';
  });

  const output = document.createElement('pre');
  output.id = 'test-results';
  output.hidden = true;
  output.textContent = JSON.stringify({results});
  document.body.appendChild(output);
})();
