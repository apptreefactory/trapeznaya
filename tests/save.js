(() => {
  const results = [];
  const select = selector => document.querySelector(selector);

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  function click(selector) {
    const button = select(selector);
    assert(button && !button.disabled, 'Недоступна кнопка ' + selector);
    button.click();
  }

  async function waitFor(condition, message) {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (condition()) return;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw new Error(message);
  }

  function waitForSave() {
    return waitFor(() => savePending === 0, 'Очередь сохранения не опустела');
  }

  async function openExample() {
    const previous = S.pid;
    openProjects();
    click('[data-pa="example"]');
    await waitFor(() => S.pid && S.pid !== previous && !select('#pj-screen'), 'Пример не открылся');
    await waitForSave();
  }

  function assertSaved() {
    assert(saveInfo.ok === true, 'Сохранение не подтверждено: ' + saveInfo.err);
    assert(!select('#save-state').textContent.includes('Не сохранено'), 'В строке состояния показано «Не сохранено»');
    assert(!select('#store-bar').textContent.includes('Не удалось сохранить'), 'В плашке показана ошибка сохранения');
    const raw = localStorage.getItem(STORE.PK + S.pid);
    const snapshot = project => JSON.stringify(project, (key, value) =>
      key === 'cur' || key === 'updatedAt' ? undefined : value);
    assert(raw && snapshot(JSON.parse(raw)) === snapshot(S), 'Записанный проект отличается от текущего');
  }

  function assertSaveError(kind, message) {
    assert(!saveInfo.ok && saveInfo.err === kind, 'Неверное состояние сохранения: ' + saveInfo.err);
    assert(select('#save-state').textContent === 'Не сохранено', 'В строке состояния нет ошибки записи');
    assert(select('#store-bar [role="alert"]')?.textContent.includes(message), 'Нет сообщения: ' + message);
  }

  async function interceptProjectWrites(intercept, check) {
    const prototype = Object.getPrototypeOf(localStorage);
    const setItem = prototype.setItem;
    const key = STORE.PK + S.pid;
    prototype.setItem = function (name, value) {
      if (name === key) intercept();
      return setItem.call(this, name, value);
    };
    try {
      await check();
    } finally {
      prototype.setItem = setItem;
    }
  }

  async function test(name, check) {
    const id = results.length + 1;
    try {
      await check();
      results.push({id, name, passed: true});
    } catch (error) {
      results.push({id, name, passed: false, note: error.message});
    }
  }

  async function run() {
    // В одной вкладке обычная очередь заменяет Web Locks под виртуальными часами Edge.
    let queue = Promise.resolve();
    STORE.locked = callback => {
      const next = queue.then(callback);
      queue = next.catch(() => {});
      return next;
    };

    await test('Сохранение после изменения количества на шаге «Подбор»', async () => {
      await openExample();
      click('#steps [data-step="4"]');
      assert(step === 4, 'Не открыт шаг «Подбор»');
      await waitForSave();
      const before = S.layoutSig;
      click('[data-q][data-d="1"]');
      assert(S.layoutSig !== before, 'План не пересчитался после изменения количества');
      await waitForSave();
      assertSaved();
    });

    await test('Сохранение плана после изменения числа людей, отмены и повтора', async () => {
      await openExample();
      click('#steps [data-step="5"]');
      await waitForSave();
      const previousPeople = S.people;
      const previousLayout = S.layoutSig;

      click('#steps [data-step="0"]');
      const field = select('#people');
      assert(step === 0 && field, 'Не открыты исходные данные');
      field.value = '240';
      field.dispatchEvent(new Event('change', {bubbles: true}));
      assert(S.people === 240, 'Число людей не изменилось');

      click('#steps [data-step="5"]');
      assert(step === 5, 'Не открыт шаг «План»');
      await waitFor(() => S.layoutSig !== previousLayout, 'План не пересчитался после изменения числа людей');
      const changedLayout = S.layoutSig;
      await waitForSave();
      assertSaved();
      assert(undoStack.length === 1, 'В истории должно быть одно действие');

      click('#undo');
      await waitForSave();
      assert(step === 5 && S.people === previousPeople && S.layoutSig === previousLayout,
        'Одно нажатие «Отменить» не вернуло исходный план');
      assertSaved();
      assert(undoStack.length === 0 && redoStack.length === 1, 'Неверная история после отмены');

      click('#redo');
      await waitForSave();
      assert(step === 5 && S.people === 240 && S.layoutSig === changedLayout, 'Одно нажатие «Повторить» не вернуло новый план');
      assertSaved();
      assert(undoStack.length === 1 && redoStack.length === 0, 'Неверная история после повтора');
    });

    await test('Сообщения об ошибках записи и конфликте', async () => {
      await openExample();
      const key = STORE.PK + S.pid;
      const raw = localStorage.getItem(key);
      const errors = [
        ['QuotaExceededError', 'quota', 'в браузере закончилось место'],
        ['Error', 'other', 'Не удалось сохранить проект']
      ];
      for (const [name, kind, message] of errors) {
        let writes = 0;
        await interceptProjectWrites(() => {
          writes++;
          throw new DOMException('Проверка отказа записи', name);
        }, async () => {
          assert(!(await save()), 'Ошибка записи принята за успех');
          assertSaveError(kind, message);
          assert(writes === 1 && localStorage.getItem(key) === raw, 'После отказа запись повторилась или изменилась');
        });
      }

      const foreign = JSON.stringify({...JSON.parse(raw), name: 'Изменено в другой вкладке'});
      localStorage.setItem(key, foreign);
      try {
        assert(!(await save()), 'Конфликт принят за успех');
        assertSaveError('conflict', 'Проект изменён в другой вкладке');
        assert(localStorage.getItem(key) === foreign, 'Чужая запись перезаписана');
      } finally {
        localStorage.setItem(key, raw);
      }
      assert(await save(), 'Сохранение не восстановилось после снятия ошибок');
      assertSaved();
    });

    await test('Не больше трёх повторов при изменении проекта на каждой записи', async () => {
      await openExample();
      const id = S.pid;
      const statuses = [];
      await interceptProjectWrites(() => {
        statuses.push(select('#save-state').textContent);
        S.name += '!';
      }, async () => {
        openProjects();
        click('[data-pa="example"]');
        await waitForSave();
        assert(statuses.length === 4, 'Число попыток записи: ' + statuses.length);
        assert(statuses.every(status => status === 'Сохранение…'), 'Во время повтора не показано «Сохранение…»');
        assertSaveError('dirty', 'Не удалось сохранить проект');
        assert(S.pid === id && select('#pj-ov h3')?.textContent === 'Проект не сохранён',
          'После предела повторов не показано сообщение при смене проекта');
        click('#pj-leave-cancel');
      });
    });
  }

  function report(fatal) {
    const output = document.createElement('pre');
    output.id = 'test-results';
    output.textContent = JSON.stringify({results, fatal});
    document.body.appendChild(output);
  }

  run().then(() => report(), error => report(error.message));
})();
