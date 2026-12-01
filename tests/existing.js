(() => {
  const results = [];
  const el = selector => document.querySelector(selector);
  const pause = () => new Promise(resolve => setTimeout(resolve, 50));
  const item = CATI.kettle60;

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  function click(selector) {
    const button = el(selector);
    assert(button?.getClientRects().length && !button.disabled, 'Недоступна кнопка ' + selector);
    button.click();
  }

  function change(selector, value, type = 'change') {
    const input = el(selector);
    assert(input, 'Не найдено поле ' + selector);
    input.value = value;
    input.dispatchEvent(new Event(type, {bubbles:true}));
  }

  async function test(name, check) {
    const id = results.length + 1;
    try {
      await check();
      results.push({id, name, passed:true});
    } catch (error) {
      results.push({id, name, passed:false, note:error.message});
    }
  }

  async function start(name) {
    await createProject(blankProject(name, 60));
    assert(S.name === name && S.pid, 'Проект не открылся');
    go(3);
  }

  async function quickAdd(id = item.id, qty = 1) {
    if (!el('#ex-quick-find')) click('#ex-quick-open');
    const count = S.existing.length;
    change('#ex-quick-qty', String(qty));
    click('[data-ex-cat="' + id + '"]');
    assert(S.existing.length === count + 1, 'Запись не добавилась');
    await pause();
    return S.existing.at(-1);
  }

  function state(uid, value) {
    const selector = '[data-ex-state="' + uid + '"] [data-v="' + value + '"]';
    click(selector);
    assert(el(selector).getAttribute('aria-pressed') === 'true', 'Переключатель не обновился');
    assert(S.existing.find(e => e.uid === uid).state === value, 'Состояние не записалось');
  }

  async function run() {
    localStorage.clear();
    // В одной вкладке очередь заменяет ожидание Web Locks под виртуальными часами Edge.
    let queue = Promise.resolve();
    STORE.locked = callback => {
      const next = queue.then(callback);
      queue = next.catch(() => {});
      return next;
    };

    await test('Поиск, быстрое добавление и полная форма при 375 px', async () => {
      await start('Добавление оборудования');
      assert(innerWidth === 375, 'Ширина окна ' + innerWidth + ' px');
      click('#ex-quick-open');
      const find = el('#ex-quick-find'), list = el('#ex-quick-list');
      assert(document.activeElement === find, 'Поиск не получил фокус');
      assert(list.clientHeight <= 320 && list.scrollHeight > list.clientHeight, 'Нет внутренней прокрутки списка');
      assert([...list.querySelectorAll('h4')].map(h => h.textContent).join('|') ===
        ZORDER.filter(z => CAT.some(c => c.z === z)).map(z => ZONES[z]).join('|'), 'Неверные группы каталога');
      change('#ex-quick-find', '  КОТЕЛ ПИЩЕВАРОЧНЫЙ 60  ', 'input');
      const buttons = [...list.querySelectorAll('button')];
      assert(buttons.length === 1 && buttons[0].dataset.exCat === item.id, 'Поиск по части названия с е не сработал');
      assert(buttons[0].tabIndex === 0 && buttons[0].textContent.includes('9 кВт') &&
        buttons[0].textContent.includes('800×750×950 мм'), 'Строка недоступна с клавиатуры или без параметров');
      const options = [...el('#ex-quick-qty').options].map(o => +o.value);
      assert(options.join(',') === Array.from({length:20}, (_, i) => i + 1).join(','), 'Неверные варианты количества');
      const entry = await quickAdd(item.id, 3);
      assert(entry.cat === item.id && entry.n === item.n && entry.qty === 3 && entry.state === 'ok', 'Неверная запись');
      assert(entry.w === item.w * 1000 && entry.d === item.d * 1000 && entry.h === item.h * 1000 &&
        entry.kw === item.kw, 'Размеры или мощность отличаются от каталога');
      assert(el('#ex-quick-find').value === find.value && el('#ex-quick-qty').value === '3' &&
        el('#ex-quick-status').textContent === 'Добавлено: ' + item.n + ', 3 шт', 'Блок закрылся или нет сообщения');
      assert(document.activeElement.dataset.exCat === item.id, 'После добавления потерялся фокус');
      assert(document.documentElement.scrollWidth <= innerWidth && main.scrollWidth <= main.clientWidth,
        'Шаг прокручивается вбок');
      change('#ex-quick-find', 'нет такого аппарата', 'input');
      assert(!el('[data-ex-cat]') && el('#ex-quick-list').textContent.includes('Ничего не нашлось'), 'Нет сообщения о пустом поиске');
      click('#ex-new');
      change('#it-cat', 'fr300');
      await pause();
      change('#it-n', 'Мой холодильник', 'input');
      click('#it-save');
      assert(S.existing.length === 2 && S.existing[1].cat === 'fr300' && S.existing[1].n === 'Мой холодильник' &&
        S.existing[1].state === 'ok', 'Полная форма не сохранила запись');
    });

    await test('Состояние сохраняется, отменяется и переносится в файле', async () => {
      await start('Сохранение состояния');
      const {uid} = await quickAdd();
      state(uid, 'repair');
      click('#undo');
      assert(S.existing[0]?.state === 'ok', 'Отмена не вернула рабочее состояние');
      click('#redo');
      assert(S.existing[0]?.state === 'repair', 'Повтор не вернул состояние ремонта');
      click('[data-edit="' + uid + '"]');
      click('#it-save');
      assert(S.existing[0]?.state === 'repair', 'Полная форма потеряла состояние');
      state(uid, 'replace');
      await saveQueue;
      assert(JSON.parse(STORE.raw(S.pid)).existing[0].state === 'replace', 'Состояние не сохранилось в браузере');
      let text;
      const download = downloadProjectInBrowser;
      downloadProjectInBrowser = value => { text = value; };
      try { await downloadProject(); } finally { downloadProjectInBrowser = download; }
      assert(JSON.parse(text).project.existing[0].state === 'replace', 'Состояние потерялось при выгрузке');
      const prior = S.pid;
      importProjectFile(new File([text], 'оборудование.json', {type:'application/json'}));
      for (let i = 0; i < 100 && !el('#pj-copyopen'); i++) await pause();
      click('#pj-copyopen');
      for (let i = 0; i < 100 && S.pid === prior; i++) await pause();
      assert(S.pid !== prior && S.existing[0]?.state === 'replace', 'Состояние потерялось при загрузке');
      const raw = JSON.parse(text).project;
      delete raw.existing[0].state;
      assert(migrate(raw).existing[0].state === 'ok', 'Нет значения по умолчанию для старой записи');
      raw.existing[0].state = 'unknown';
      assert(migrate(raw).existing[0].state === 'ok', 'Не исправлено неизвестное состояние');
    });

    await test('Состояние видно в смете и спецификации PDF', async () => {
      await start('Состояние в документах');
      const entries = [await quickAdd('fr300'), await quickAdd('fz300'), await quickAdd('fr700')];
      state(entries[1].uid, 'repair');
      state(entries[2].uid, 'replace');
      go(7);
      const labels = ['', ' · требует ремонта', ' · под замену'];
      const spec = REPORT.get('spec').build(reportCtx({})).find(block => block.t === 'table');
      const printed = document.createElement('template');
      printed.innerHTML = blockHtml(spec);
      entries.forEach((entry, i) => {
        const row = [...main.querySelectorAll('tr')].find(tr =>
          tr.cells[0]?.textContent === entry.n && tr.querySelector('.tag.have'));
        assert(row?.querySelector('.tag.have').parentElement.textContent === 'имеется · 0 ₽' + labels[i],
          'Неверное состояние в смете для ' + entry.n);
        const pdfRow = [...printed.content.querySelectorAll('tbody tr')].find(tr =>
          tr.cells[1]?.textContent.startsWith(entry.n) && tr.cells[6]?.textContent.startsWith('имеется'));
        assert(pdfRow?.cells[6].textContent === 'имеется' + labels[i], 'Неверное состояние в PDF для ' + entry.n);
      });
    });

    await test('Подбор одинаков при всех трёх состояниях', async () => {
      await start('Подбор оборудования');
      const selection = () => JSON.stringify(computeProject(S).items);
      const before = selection();
      const entry = await quickAdd('fr700');
      const working = selection();
      assert(working !== before && P.items.some(it => it.src === 'have' && it.uid === entry.uid),
        'Запись не учтена в подборе');
      for (const value of ['repair', 'replace', 'ok']) {
        state(entry.uid, value);
        assert(selection() === working, 'Состояние изменило подбор');
      }
    });
    return {results};
  }

  run().then(output => parent.postMessage(output, '*'), error => {
    parent.postMessage({fatal:error.message}, '*');
  });
})();
