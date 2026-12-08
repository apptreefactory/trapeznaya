(() => {
  const names = ['small', 'large', 'rooms', 'gas', 'brief', 'v1', 'edge'];
  const el = selector => document.querySelector(selector);
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const copy = data => JSON.parse(JSON.stringify(data));

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  function click(selector) {
    const button = el(selector);
    assert(button && !button.disabled, 'Недоступна кнопка ' + selector);
    button.click();
  }

  async function waitForProject(check) {
    for (let i = 0; !check() && i < 100; i++) await pause(50);
    assert(check(), 'Проект не открылся');
  }

  function canonical(data, ignored = []) {
    return JSON.stringify(data, (key, value) => {
      if (ignored.includes(key)) return undefined;
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
      return Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]]));
    });
  }

  function parsedProject(text) {
    const parsed = parseProjectText(text);
    assert(parsed.data && !parsed.error, parsed.error || 'Проект не разобран');
    return parsed.data;
  }

  async function downloadText() {
    let text;
    const download = downloadProjectInBrowser;
    downloadProjectInBrowser = value => { text = value; };
    try {
      await downloadProject();
      assert(text, 'Приложение не выгрузило проект');
      return text;
    } finally {
      downloadProjectInBrowser = download;
    }
  }

  function metrics() {
    const cost = costCalc();
    return {demand: P.power.demand, positions: cost.rows.length, total: cost.total, vat: cost.vat};
  }

  function installStorageQueue() {
    // В одной вкладке очередь заменяет ожидание Web Locks под виртуальными часами Edge.
    let queue = Promise.resolve();
    STORE.locked = callback => {
      const next = queue.then(callback);
      queue = next.catch(() => {});
      return next;
    };
  }

  async function openFixture(files, name) {
    await openProjectData(parsedProject(files[name]));
    assert(S.name === JSON.parse(files[name]).project.name && S.pid, 'Проект не открылся');
  }

  async function run() {
    localStorage.clear();
    installStorageQueue();

    const files = JSON.parse(new TextDecoder().decode(
      Uint8Array.from(atob(window.__REGRESS_DATA), c => c.charCodeAt(0))));
    const results = [];

    async function test(name, check) {
      const errors = [];
      const known = [];
      const runCase = async (label, action) => {
        try {
          await action();
        } catch (error) {
          errors.push(label + ': ' + (error.message || String(error)));
        }
      };
      await runCase(name, () => check(runCase, known));
      results.push({id: results.length + 1, name, passed: !errors.length, note: errors.join(' | '), known});
    }

    await test('Загрузка эталонов', async runCase => {
      for (const name of names) await runCase(name, () => {
        const raw = JSON.parse(files[name]).project;
        validateProjectImport(raw);
        const migrated = migrate(copy(raw));
        const parsed = parsedProject(files[name]);
        for (const data of [migrated, parsed]) {
          assert(data?.v === 2, 'Проект не перенесён в версию 2');
          assert(data.name === raw.name, 'Изменилось имя');
          assert(data.people === raw.people, 'Изменилось число людей');
          assert(data.rooms.length === (raw.rooms?.length ?? Number(!!raw.room)), 'Изменилось число помещений');
        }
      });
    });

    await test('Повторная загрузка', async runCase => {
      const ignored = ['pid', 'createdAt', 'updatedAt'];
      for (const name of names) await runCase(name, async () => {
        await openFixture(files, name);
        const original = canonical(S, ignored);
        const active = S;
        const text = await downloadText();
        importProjectText(text, name + '.json');
        click('#pj-replace');
        await waitForProject(() => S !== active && S.pid === active.pid);
        assert(canonical(S, ignored) === original, 'Данные проекта изменились после выгрузки и загрузки');
      });
    });

    await test('Расчёт эталонов', async runCase => {
      const expected = JSON.parse(files.expected);
      for (const name of names) await runCase(name, async () => {
        await openFixture(files, name);
        go(7);
        for (const [key, actual] of Object.entries(metrics())) {
          const target = expected[name]?.[key];
          assert(Number.isFinite(actual) && Number.isFinite(target) && Math.abs(actual - target) <= 0.01,
            key + ': ожидалось ' + target + ', получено ' + actual);
        }
      });
    });

    await test('Порченые файлы', async runCase => {
      await openFixture(files, 'small');
      const raw = JSON.parse(files.small).project;
      const bad = [
        ['не JSON', '{', /не файл проекта/],
        ['чужой JSON', '{"name":"Чужой файл"}', /не файл проекта/],
        ['v:99', projectFile({...raw, v: 99}), /повреждён.*\bv\b/],
        ['отрицательное число', projectFile({...raw, people: -1}), /повреждён.*people/],
        ['строка вместо числа', projectFile({...raw, people: '20'}), /повреждён.*people/],
        ['ключ __proto__', projectFile({...raw, ['__proto__']: {}}), /повреждён.*__proto__/]
      ];
      for (const [name, text, reason] of bad) await runCase(name, () => {
        const state = S;
        const before = canonical(S);
        importProjectText(text, name + '.json');
        try {
          assert(el('#pj-ov h3')?.textContent === 'Не получилось открыть', 'Файл не отвергнут');
          assert(reason.test(el('#pj-ov .bad')?.textContent), 'Нет сообщения о причине отказа');
          assert(S === state && canonical(S) === before, 'Открытый проект изменился');
        } finally {
          closePjDialog();
        }
      });
    });

    await test('Хранилище', async () => {
      await createProject(blankProject('Проверка хранилища', 25));
      const id = S.pid;
      assert(id && await save(), 'Запись проекта не удалась');
      assert(canonical(STORE.load(id)) === canonical(S), 'Прочитанные данные отличаются от сохранённых');
      assert(STORE.list().some(row => row.id === id && row.name === S.name && row.people === S.people),
        'В списке нет сохранённого проекта');
      assert(STORE.last() === id, 'Не запомнен последний проект');
      const before = STORE.raw(id);
      const proto = Object.getPrototypeOf(localStorage);
      const setItem = proto.setItem;
      let attempted = false;
      proto.setItem = () => {
        attempted = true;
        throw new DOMException('Проверка отказа записи', 'QuotaExceededError');
      };
      try {
        const name = 'Несохранённое имя';
        const input = el('#proj-name');
        input.value = name;
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new Event('change', {bubbles: true}));
        const edited = canonical(S);
        await saveQueue;
        assert(attempted && el('#save-state').textContent === 'Не сохранено', 'Ошибка записи не показана');
        assert(edited === canonical(S) && S.name === name && input.value === name &&
          input.getClientRects().length && main.textContent.trim(), 'Данные на экране потеряны');
        assert(STORE.raw(id) === before, 'Запись изменилась при отказе хранилища');
      } finally {
        proto.setItem = setItem;
      }
      assert(await save(), 'Запись после снятия ошибки не удалась');
      assert((await STORE.remove(id, STORE.raw(id))).ok, 'Удаление не удалось');
      assert(STORE.load(id) === null && !STORE.list().some(row => row.id === id) && STORE.last() === null,
        'После удаления остались данные, строка списка или последний проект');
      // Отсоединяем удалённый проект, чтобы следующий переход не пытался его сохранить.
      await openProjectData(parsedProject(files.small), {leaveChecked: true});
    });

    await test('Отмена и повтор', async () => {
      await openFixture(files, 'small');
      const snapshot = () => canonical(S, ['updatedAt']);
      const states = [snapshot()];
      for (let i = 1; i <= 5; i++) {
        if (i > 1) await pause(750);
        const input = el('#proj-name');
        input.value = 'Правка ' + i;
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new Event('change', {bubbles: true}));
        assert(S.name === input.value, 'Правка не применена');
        states.push(snapshot());
      }
      for (let i = 4; i >= 0; i--) {
        click('#undo');
        assert(snapshot() === states[i], 'Отмена не вернула состояние № ' + i);
      }
      for (let i = 1; i <= 5; i++) {
        click('#redo');
        assert(snapshot() === states[i], 'Повтор не вернул состояние № ' + i);
      }
      await saveQueue;
    });

    await test('Сквозной проход', async runCase => {
      for (const name of ['small', 'rooms', 'gas']) await runCase(name, async () => {
        const errors = [];
        const previous = window.onerror;
        window.onerror = message => { errors.push(String(message)); };
        const onRejection = event => errors.push(String(event.reason));
        window.addEventListener('unhandledrejection', onRejection);
        try {
          await openFixture(files, name);
          assert(STEP_NAMES.length === 9, 'Ожидалось 9 шагов');
          for (let i = 0; i < 9; i++) {
            click('#steps [data-step="' + i + '"]');
            await pause(50);
            assert(step === i && main.querySelector('h2')?.textContent.trim() && main.textContent.trim(),
              'Нет содержимого шага «' + STEP_NAMES[i] + '»');
            assert(!errors.length, STEP_NAMES[i] + ': ' + errors.join(' | '));
          }
          const id = S.pid;
          const before = canonical(S, ['updatedAt']);
          assert(await save(), 'Проект не сохранён после прохода');
          // В приложении переход через список проектов закрывает прежний проект.
          const other = JSON.parse(files.large).project.pid;
          openProjects();
          click('#pj-screen [data-pa="open"][data-id="' + other + '"]');
          await waitForProject(() => S.pid === other);
          openProjects();
          click('#pj-screen [data-pa="open"][data-id="' + id + '"]');
          await waitForProject(() => S.pid === id);
          assert(canonical(S, ['updatedAt']) === before, 'Данные изменились после повторного открытия');
          await pause(50);
          assert(!errors.length, errors.join(' | '));
        } finally {
          window.onerror = previous;
          window.removeEventListener('unhandledrejection', onRejection);
        }
      });
    });

    await test('Разделы задания', async (runCase, known) => {
      assert(REPORT.sections.length > 0, 'Нет зарегистрированных разделов');
      for (const name of names) {
        await runCase(name, async () => {
          await openFixture(files, name);
          const ctx = reportCtx({mono: false});
          for (const section of REPORT.sections) {
            for (const room of section.perRoom ? S.rooms : [null]) {
              const label = [name, section.id, room?.id].filter(Boolean).join('/');
              await runCase(label, () => {
                let blocks;
                try {
                  blocks = section.build({...ctx, room});
                } catch (error) {
                  if (label !== 'edge/room-need/r1' ||
                      error.message !== 'На плане недостаточно места для читаемых выносок. Уменьшите количество объектов на одном плане.') throw error;
                  known.push('edge, «Требуемые подключения»: для помещения 1 × 1 м не хватает места для выносок');
                  return;
                }
                assert(Array.isArray(blocks), 'Раздел не вернул список блоков');
                const html = blocks.filter(Boolean).map(blockHtml).join('');
                const invalid = html.match(/\bundefined\b|\bNaN\b|\[object Object\]/);
                assert(!invalid, 'В разделе найден текст «' + invalid?.[0] + '»');
              });
            }
          }
        });
      }
    });

    return {results};
  }

  function finish(output) {
    const result = document.createElement('pre');
    result.id = 'test-results';
    result.textContent = JSON.stringify(output);
    document.body.append(result);
  }

  run().then(finish, error => finish({fatal: error.stack || String(error)}));
})();
