(() => {
  const results = [];
  const el = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const options = () => all('#add-cat [data-add-cat]');
  const errors = [];
  window.addEventListener('error', event => errors.push(event.message));

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  function click(selector) {
    const button = el(selector);
    assert(button && !button.disabled, 'Недоступна кнопка ' + selector);
    button.click();
  }

  function reset() {
    closeProjects();
    S = exampleState();
    S.feats.meat = true;
    S.unitEdits = {'b:tRaw:0': {w: 1150, note: 'Проверить стол'}};
    S.edits.qtyMigration = 'reviewed-v1';
    addQuery = '';
    go(4);
    undoStack = [];
    redoStack = [];
    lastPush = 0;
    lastSnap = snap();
    updUndo();
  }

  async function test(id, name, check) {
    errors.length = 0;
    try {
      reset();
      await check();
      if (errors.length) throw new Error(errors.shift());
      results.push({id, name, passed: true});
    } catch (error) {
      results.push({id, name, passed: false, note: [error.message || String(error), ...errors].join(' | ')});
    }
  }

  function changeQuantity(id, delta) {
    click('[data-q="' + id + '"][data-d="' + delta + '"]');
  }

  async function chooseHeater() {
    const field = el('[data-var="heater"]');
    assert(field?.value === 'wh80', 'В расчёте нет водонагревателя 80 л');
    field.value = 'wh150';
    field.dispatchEvent(new Event('change', {bubbles: true}));
    await new Promise(resolve => setTimeout(resolve, 0));
  }

  async function makeEdits() {
    changeQuantity('tRaw', 1);
    changeQuantity('grind', -1);
    await chooseHeater();
    click('[data-skip="e1"]');
  }

  function search(text) {
    const field = el('#add-q');
    field.focus();
    field.value = text;
    field.dispatchEvent(new Event('input', {bubbles: true}));
    assert(document.activeElement === field, 'После ввода пропал фокус поиска');
  }

  function key(key) {
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}));
  }

  async function run() {
    await test(1, 'Список четырёх видов правок', async () => {
      assert(!el('.select-edits'), 'Блок виден без правок подбора');
      const base = P.base.get('tRaw').qty;
      await makeEdits();
      const rows = all('.edit-list li');
      assert(el('#select-edits-title')?.textContent === 'Ваши правки: 4' && rows.length === 4, 'Ожидались четыре правки, получено ' + rows.length + '. ' + JSON.stringify(S.edits));
      assert(rows[0].textContent.includes(CATI.tRaw.n + ': расчёт ' + base + ', у вас ' + (base + 1)), 'Нет количества до и после правки');
      assert(rows[1].textContent.includes('Мясорубка: убрана, расчёт 1'), 'Нет сведений об убранной позиции');
      assert(rows[2].textContent.includes('вместо «' + CATI.wh80.n + '» выбрано «' + CATI.wh150.n + '»'), 'Нет обеих моделей');
      assert(rows[3].textContent.includes(S.existing[0].n) && rows[3].textContent.includes('не учитывается'), 'Нет исключённого оборудования');
      assert(rows.every(row => row.querySelector('button').textContent === 'Вернуть расчёт'), 'У правки нет кнопки возврата');
      assert(document.documentElement.scrollWidth <= 375, 'Со списком правок шаг прокручивается вбок');
    });

    await test(2, 'Возврат одной и всех правок и отмена', async () => {
      await makeEdits();
      changeQuantity('wh150', 1);
      assert(undoStack.length === 5, 'Быстрые действия объединились в истории');
      click('[data-edit-revert="delta"][data-edit-id="wh150"]');
      assert(!S.edits.delta.wh150 && S.edits.pref.heater === 'wh150' && userEdits().length === 4, 'Возврат количества затронул модель');
      click('#undo');
      assert(S.edits.delta.wh150?.d === 1 && userEdits().length === 5, 'Одна отмена не восстановила правку количества');

      const before = JSON.stringify(S.edits), unitEdits = JSON.stringify(S.unitEdits), history = undoStack.length;
      click('#edits-reset');
      assert(el('.edits-bar').textContent.includes('Вернуть расчёт во всех 5 позициях?'), 'Нет подтверждения с числом правок');
      click('#edits-reset-no');
      assert(JSON.stringify(S.edits) === before && undoStack.length === history, 'Отмена подтверждения изменила проект или историю');
      click('#edits-reset');
      click('#edits-reset-yes');
      assert(!el('.select-edits') && userEdits().length === 0, 'Не все правки сняты');
      assert(S.edits.qtySemantics === 'total-v1' && S.edits.qtyMigration === 'reviewed-v1', 'Изменились отметки семантики количества');
      assert(JSON.stringify(S.unitEdits) === unitEdits && undoStack.length === history + 1, 'Возврат всего затронул правки аппарата или создал лишний шаг');
      click('#undo');
      assert(JSON.stringify(S.edits) === before && undoStack.length === history, 'Одна отмена не восстановила весь список');
    });

    await test(3, 'Устаревшая правка и обе кнопки', () => {
      changeQuantity('tRaw', 1);
      const original = P.base.get('srvT').qty;
      changeQuantity('srvT', 1);
      S.people = 85;
      render();
      lastSnap = snap();
      const current = P.base.get('srvT').qty;
      assert(current !== original, 'Исходные данные теста не изменили расчёт');
      const button = '[data-stale-keep="srvT"]';
      const accept = '[data-edit-revert="delta"][data-edit-id="srvT"]';
      const first = el('.edit-list li');
      assert(first?.querySelector(button)?.textContent === 'Оставить мою', 'Устаревшая правка не первая или нет кнопки «Оставить мою»');
      assert(first.querySelector(accept)?.textContent === 'Принять расчёт', 'Нет кнопки «Принять расчёт»');
      assert(first.textContent.includes('прежний расчёт ' + original + ', сейчас ' + current), 'Не показаны обе базы расчёта');
      const qty = () => P.items.find(it => it.src === 'buy' && it.c.id === 'srvT')?.qty;
      const before = qty();
      click(button);
      assert(!P.stale.length && S.edits.delta.srvT.baseAt === current && qty() === before, 'Сохранение правки изменило количество или оставило предупреждение');
      click('#undo');
      assert(el(button) && qty() === before, 'Отмена не восстановила устаревшую правку');
      click(accept);
      assert(!P.stale.length && !S.edits.delta.srvT && qty() === current && S.edits.delta.tRaw, 'Принятие расчёта затронуло другую правку или не вернуло расчёт');
      click('#undo');
      assert(el(button) && qty() === before, 'Принятие расчёта не отменилось одним шагом');
    });

    await test(4, 'Метка и прежнее расчётное количество', async () => {
      const table = P.base.get('tRaw').qty, heater = P.base.get('wh80').qty;
      changeQuantity('tRaw', 1);
      await chooseHeater();
      for (const [id, previous] of [['tRaw', table], ['wh150', heater]]) {
        const row = el('[data-q="' + id + '"]').closest('.irow');
        const tags = [...row.querySelectorAll('.tag')].map(tag => tag.textContent);
        assert(tags.includes('изменено вами') && tags.includes('расчёт: ' + previous + ' шт'),
          'Нет метки или прежнего расчёта для ' + CATI[id].n);
      }
      assert(!el('[data-q="grind"]').closest('.irow').textContent.includes('изменено вами'), 'У расчётной позиции появилась метка');
    });

    await test(5, 'Поиск, клавиатура и ширина 375 px', () => {
      const picker = el('#add-cat');
      assert(innerWidth === 375 && document.documentElement.scrollWidth <= 375, 'Шаг прокручивается вбок или ширина окна неверна');
      assert(picker.clientHeight <= 320 && picker.scrollHeight > picker.clientHeight, 'Список не прокручивается внутри ограничения по высоте');
      assert(all('#add-cat .zone-h').map(h => h.textContent).join('|') === ZORDER.map(z => ZONES[z]).join('|'), 'Каталог не сгруппирован по зонам');
      search('ОТЕЛ');
      const kettles = options();
      assert(kettles.length > 1 && kettles.every(b => /кот[её]л/i.test(b.textContent)), 'Поиск по части слова с е вместо ё не сработал');
      key('ArrowDown');
      assert(document.activeElement === kettles[0] && kettles[0].tabIndex === 0, 'Первая кнопка недоступна с клавиатуры');
      key('ArrowDown');
      assert(document.activeElement === kettles[1], 'Стрелка вниз не переместила фокус');
      key('ArrowUp');
      assert(document.activeElement === kettles[0], 'Стрелка вверх не переместила фокус');
      key('ArrowUp');
      assert(document.activeElement === el('#add-q'), 'Стрелка вверх не вернула фокус в поиск');
      search('несуществующая позиция');
      assert(!options().length && picker.textContent.includes('Ничего не нашлось'), 'Нет сообщения о пустом результате');
      search('1000×500');
      assert(options().length && !options()[0].textContent.includes('кВт'), 'Выведена мощность позиции без питания');
      search('мармит');
      assert(options().length === 1 && options()[0].textContent.includes('1500×700×870 мм · 3 кВт'), 'В строке нет габаритов или мощности');
      key('Enter');
      assert(S.edits.delta.marm?.d === 1 && document.activeElement === el('#add-q'), 'Enter не добавил позицию или не вернул фокус');
      assert(document.documentElement.scrollWidth <= 375, 'С правкой шаг прокручивается вбок');
      click('#undo');
      assert(!S.edits.delta.marm, 'Добавление не отменилось одним шагом');
    });

    parent.postMessage({results}, '*');
  }

  run();
})();
