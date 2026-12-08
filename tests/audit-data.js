(() => {
  const results = [];
  const select = selector => document.querySelector(selector);
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  async function test(name, check) {
    try { await check(); results.push({name, passed: true}); }
    catch (error) { results.push({name, passed: false, note: error.message}); }
  }
  function rejects(data, field) {
    try { validateProjectImport(data); }
    catch (error) { return error.message.includes(field); }
    return false;
  }

  async function run() {
    let queue = Promise.resolve();
    STORE.locked = callback => {
      const next = queue.then(callback);
      queue = next.catch(() => {});
      return next;
    };

    await test('Значения справочников проверяются при импорте', () => {
      const data = exampleData();
      data.existing[0].z = 'x"><img src=x onerror=window.__pwned=1>';
      assert(rejects(data, 'existing.z'), 'Проверка пропустила недопустимую зону');
      try {
        importProjectText(projectFile(data));
        assert(select('#pj-ov .bad')?.textContent.includes('existing.z'), 'Недопустимая зона принята');
        assert(!Object.hasOwn(window, '__pwned'), 'Появилась посторонняя переменная');
      } finally {
        closePjDialog();
      }
      for (const field of ['z', 'zOverride', 'mount', 'role', 'state']) {
        for (const value of ['constructor', 123]) {
          const project = exampleData();
          project.existing[0][field] = value;
          assert(rejects(project, 'existing.' + field), 'Принято недопустимое поле ' + field);
        }
      }
      const badCat = exampleData();
      badCat.existing[0].cat = 123;
      assert(rejects(badCat, 'existing.cat'), 'Принят каталог неверного типа');
      assert(rejects({...exampleData(), inserts: [{z: 'toString'}]}, 'inserts.z'), 'Принята недопустимая зона вставки');
      const project = exampleData();
      project.rooms[0].points[0].type = 'constructor';
      assert(rejects(project, 'points.type'), 'Принят недопустимый тип подключения');
      for (const data of [exampleData(), blankProject('Новый проект', 40), ...auditDataFixtures]) validateProjectImport(data);
      const other = exampleData();
      Object.assign(other.existing[0], {role: '', zOverride: null, cat: null, state: null});
      validateProjectImport(other);
    });

    await test('Повреждённый проект не открывается и остаётся в списке', async () => {
      const id = 'audit-damaged', data = {...exampleData(), pid: id, people: 'много'};
      const raw = JSON.stringify(data);
      localStorage.setItem(STORE.PK + id, raw);
      localStorage.setItem(STORE.IX, JSON.stringify([{id, name: data.name}]));
      const current = S;
      try {
        openProjects();
        await openProjectId(id);
        assert(S === current, 'Повреждённый проект открыт');
        assert(select('#pj-ov h3')?.textContent === DAMAGED_PROJECT || select('#toast').textContent === DAMAGED_PROJECT, 'Нет сообщения о повреждении');
        assert(select('[data-card="' + id + '"]') && STORE.raw(id) === raw, 'Проект пропал из списка или хранилища');
      } finally {
        closePjDialog();
        localStorage.removeItem(STORE.PK + id);
        localStorage.removeItem(STORE.IX);
        if (S !== current) {
          S = current;
          savedRaw = null;
          render();
        }
      }
    });

    await test('Проект сверх пределов импорта открывается из хранилища', async () => {
      const id = 'audit-over-limits', name = 'А'.repeat(201);
      const data = {...exampleData(), pid: id, name, people: 601, hoodPrice: 1000000001};
      data.existing[0].qty = 101;
      data.prices.test = 1000000001;
      data.rooms[0].name = name;
      data.extras = [{id: 'x', name: 'Строка', qty: 10001, price: 1000000001}];
      const raw = JSON.stringify(data), original = S, originalStep = step, last = STORE.last();
      localStorage.setItem(STORE.PK + id, raw);
      try {
        await openProjectId(id);
        assert(S.pid === id && S.name === name && S.people === 601, 'Проект сверх пределов не открылся');
        assert(S.existing[0].qty === 101 && S.rooms[0].name === name && S.hoodPrice === data.hoodPrice &&
          S.prices.test === data.prices.test && S.extras[0].qty === 10001 && S.extras[0].price === data.extras[0].price,
          'Значения сохранённого проекта изменились');
        assert(STORE.raw(id) === raw && rejects(data, 'name / people'), 'Изменилось хранилище или ослабла проверка импорта');
      } finally {
        closePjDialog();
        localStorage.removeItem(STORE.PK + id);
        STORE.setLast(last);
        S = original; step = originalStep; savedRaw = null; savedProjectSnap = null; lastSnap = snap(); render();
      }
    });

    await test('Неизвестный каталог сбрасывается при импорте и открытии', () => {
      const data = exampleData();
      const entry = data.existing[0];
      Object.assign(entry, {cat: 'constructor', w: 765, d: 654, h: 876, kw: 2.5});
      const parsed = parseProjectText(projectFile(data));
      assert(parsed.data, parsed.error || 'Проект с неизвестным каталогом не импортируется');
      const stored = migrate(parseStoredProject(JSON.stringify(data)));
      for (const record of [parsed.data.existing[0], stored.existing[0]]) {
        assert(record.cat === null, 'Неизвестный каталог не сброшен');
        assert(record.n === entry.n && record.w === 765 && record.d === 654 && record.h === 876 && record.kw === 2.5,
          'Изменились данные записи');
      }
    });

    await test('Повреждённый проект скачивается как есть', async () => {
      const id = 'audit-recovery', raw = ' { повреждённый JSON\n';
      const download = downloadProjectInBrowser, original = S;
      let saved;
      downloadProjectInBrowser = (text, name) => { saved = {text, name}; };
      localStorage.setItem(STORE.PK + id, raw);
      const index = JSON.stringify([{id, name: 'Трапезная'}]);
      localStorage.setItem(STORE.IX, index);
      try {
        openProjects();
        select('[data-card="' + id + '"] [data-pa="open"]').click();
        const button = select('#pj-ov #pj-damaged-download');
        assert(button?.textContent === 'Скачать как есть', 'Нет кнопки скачивания');
        button.click();
        assert(saved?.text === raw && saved.name === 'Трапезная-повреждён.json', 'Содержимое или имя файла изменилось');
        assert(S === original && STORE.raw(id) === raw && localStorage.getItem(STORE.IX) === index, 'Проект открылся или изменился');
      } finally {
        downloadProjectInBrowser = download;
        closePjDialog();
        localStorage.removeItem(STORE.PK + id);
        localStorage.removeItem(STORE.IX);
      }
    });

    await test('Унаследованные ключи не выбирают роли, каталог или зоны', () => {
      const entry = {...exampleData().existing[0], role: 'constructor', z: 'constructor', zOverride: 'toString'};
      assert(normExisting(entry).role === null && itemOf(entry).role === '', 'Выбрана унаследованная роль');
      assert(zoneOfRec(entry) === 'store', 'Неизвестная зона не заменилась обычной');
      const data = {...exampleData(), v: 1, existing: [{uid: 'e1', qty: 1, cat: 'constructor', custom: {n: 'Рабочий стол'}}]};
      assert(migrate(data).existing[0].n === 'Рабочий стол', 'Унаследованный ключ заменил строку каталога');
    });

    await test('Пределы чисел и названий соблюдаются', async () => {
      const cases = [
        ['people', p => { p.people = 601; }],
        ['existing.qty', p => { p.existing[0].qty = 101; }],
        ['rooms.w', p => { p.rooms[0].w = 101; }],
        ['rooms.d', p => { p.rooms[0].d = 101; }],
        ['prices', p => { p.prices.test = 1000000001; }],
        ['hoodPrice', p => { p.hoodPrice = 1000000001; }],
        ['extras.price', p => { p.extras = [{id: 'x', name: 'Строка', qty: 1, price: 1000000001}]; }],
        ['extras.qty', p => { p.extras = [{id: 'x', name: 'Строка', qty: 10001, price: 1}]; }],
        ['name', p => { p.name = 'А'.repeat(201); }],
        ['rooms.name', p => { p.rooms[0].name = 'А'.repeat(201); }]
      ];
      for (const [field, edit] of cases) {
        const data = exampleData(); edit(data);
        assert(rejects(data, field), 'Превышен предел поля ' + field);
      }
      closeProjects();
      go(0);
      const input = select('#people'), before = S.people;
      input.value = '601';
      input.dispatchEvent(new Event('change', {bubbles: true}));
      assert(S.people === before && input.getAttribute('aria-invalid') === 'true', 'Поле «Человек» приняло 601');
      assert(select('#proj-name').maxLength === 200, 'У названия проекта нет предела');
      await new Promise(resolve => setTimeout(resolve, 0));
      go(1);
      openRoomPanel(S.cur);
      assert(select('#rname').maxLength === 200, 'У названия помещения нет предела');
    });

    await test('Поля сметы и кнопка количества соблюдают пределы', async () => {
      closeProjects();
      const original = S, originalStep = step;
      S = migrate(exampleData());
      S.extras = [{id: 'x', name: 'Строка', qty: 1, price: 0}];
      try {
        go(7);
        const price = select('[data-price]');
        const cases = [
          [price, '1000000001', () => S.prices[price.dataset.price]],
          [select('#hood-price'), '1000000001', () => S.hoodPrice],
          [select('[data-extra-price]'), '1000000001', () => S.extras[0].price],
          [select('[data-extra-qty]'), '10001', () => S.extras[0].qty],
          [select('[data-extra-qty]'), '10000.0000000005', () => S.extras[0].qty]
        ];
        for (const [input, value, model] of cases) {
          const before = model();
          input.value = value;
          input.dispatchEvent(new Event('change', {bubbles: true}));
          assert(input.getAttribute('aria-invalid') === 'true' && model() === before, 'Принято значение сверх предела: ' + input.outerHTML);
        }
        await new Promise(resolve => setTimeout(resolve, 0));
        const entry = S.existing[0], plus = '[data-ex="' + entry.uid + '"][data-d="1"]';
        entry.qty = 99;
        go(3);
        select(plus).click();
        assert(entry.qty === 100 && select(plus).disabled, 'Кнопка «+» не отключилась при 100');
        select(plus).click();
        assert(entry.qty === 100, 'Количество выросло выше 100');
      } finally {
        S = original; step = originalStep; lastSnap = snap(); render();
      }
    });

    await test('Форма нового проекта проверяет число людей при отправке', () => {
      const create = createProject, created = [];
      createProject = data => { created.push(data); };
      try {
        openProjects();
        select('[data-pa="new"]').click();
        select('[data-interview="manual"]').click();
        select('#pj-new-name').value = 'Проверка пределов';
        const input = select('#pj-new-people'), submit = select('#pj-new-form [type="submit"]');
        for (const value of ['0', '0.9999999999', '600.0000000001', '601']) {
          input.value = value;
          submit.click();
          assert(input.getAttribute('aria-invalid') === 'true' && created.length === 0, 'Проект создан с числом людей вне пределов');
        }
        input.value = '600';
        submit.click();
        assert(created.length === 1 && created[0].people === 600, 'Проект с допустимым числом людей не создан');
      } finally {
        createProject = create;
        closeProjects();
      }
    });

    await test('Помещение без названия получает имя и попадает в PDF', async () => {
      const data = exampleData();
      data.rooms.push({id: 'r2', x: 8, y: 0, w: 4, d: 4, openings: [], points: [], roles: ['store']});
      const parsed = parseProjectText(projectFile(data));
      assert(parsed.data?.rooms[1].name === 'Помещение 2', parsed.error || 'Имя помещения не подставлено');
      const original = S, originalStep = step;
      try {
        S = migrate(parsed.data);
        const pdf = await buildReportPdf();
        assert(pdf.size > 0 && pdf.type === 'application/pdf', 'PDF не создан');
      } finally {
        S = original; step = originalStep; render();
      }
    });

    await test('Обрезка PDF сохраняет текст и использует двоичный поиск', () => {
      const value = 'Строка '.repeat(28), width = 36;
      for (const suffix of ['', ' · М 1:50']) {
        let previous = value;
        while (previous && (previous + '…' + suffix).length > width) previous = previous.slice(0, -1);
        let measured = 0;
        const doc = {getTextWidth(text) { measured++; return text.length; }};
        assert(fitPdfLabel(doc, value, width, suffix) === previous + '…', 'Длина обрезанной подписи изменилась');
        assert(measured <= 10, 'Слишком много измерений длины подписи');
        assert(fitPdfLabel(doc, 'Короткая', width, suffix) === 'Короткая', 'Короткая подпись обрезана');
      }
    });

    await test('Ошибка записи индекса не оставляет новые проекты без карточки', async () => {
      const id = 'audit-quota', project = blankProject('Проверка переполнения', 40);
      const proto = Object.getPrototypeOf(localStorage), setItem = proto.setItem;
      proto.setItem = function (key, value) {
        if (key === STORE.IX) throw new DOMException('Проверка переполнения', 'QuotaExceededError');
        return setItem.call(this, key, value);
      };
      try {
        const result = await STORE.save(id, project, {name: project.name}, null);
        assert(!result.ok && result.error === 'quota', 'Нет ошибки переполнения');
        assert(STORE.raw(id) === null, 'Тело проекта осталось без карточки');
      } finally {
        proto.setItem = setItem;
        localStorage.removeItem(STORE.PK + id);
      }
      const orphan = 'audit-orphan', known = 'audit-known';
      localStorage.setItem(STORE.PK + orphan, '{}');
      localStorage.setItem(STORE.PK + known, '{}');
      try {
        localStorage.setItem(STORE.IX, '[]');
        await STORE.cleanOrphans();
        assert(STORE.raw(orphan) !== null, 'Пустой индекс привёл к удалению');
        localStorage.setItem(STORE.IX, JSON.stringify([{id: known}]));
        await STORE.cleanOrphans();
        assert(STORE.raw(orphan) === null && STORE.raw(known) === '{}', 'Удалён неверный ключ');
      } finally {
        localStorage.removeItem(STORE.PK + orphan);
        localStorage.removeItem(STORE.PK + known);
        localStorage.removeItem(STORE.IX);
      }
    });

    await test('Ошибка записи повреждённого индекса сохраняет тело существующего проекта', async () => {
      const id = 'audit-corrupt-index', data = blankProject('Проверка индекса', 40);
      const raw = JSON.stringify(data), proto = Object.getPrototypeOf(localStorage), setItem = proto.setItem;
      localStorage.setItem(STORE.PK + id, raw);
      localStorage.setItem(STORE.IX, '{');
      proto.setItem = function (key, value) {
        if (key === STORE.IX) throw new DOMException('Проверка переполнения', 'QuotaExceededError');
        return setItem.call(this, key, value);
      };
      try {
        data.people = 41;
        const result = await STORE.save(id, data, {name: data.name}, raw);
        assert(!result.ok && result.error === 'quota', 'Нет ошибки записи индекса');
        assert(STORE.raw(id) === JSON.stringify(data), 'Тело существующего проекта удалено');
      } finally {
        proto.setItem = setItem;
        localStorage.removeItem(STORE.PK + id);
        localStorage.removeItem(STORE.IX);
      }
    });

    await test('Сохранение без правок не записывает проект', async () => {
      await createProject(blankProject('Проверка снимка', 40));
      await save();
      const key = STORE.PK + S.pid, raw = STORE.raw(S.pid), updatedAt = S.updatedAt;
      const proto = Object.getPrototypeOf(localStorage), setItem = proto.setItem;
      let writes = 0;
      proto.setItem = function (name, value) {
        if (name === key) writes++;
        return setItem.call(this, name, value);
      };
      try {
        assert(await save(), 'Неизменённый проект отмечен несохранённым');
        assert(writes === 0 && STORE.raw(S.pid) === raw && S.updatedAt === updatedAt, 'Снимок или дата переписаны без правок');
        S.name += ' с правкой';
        assert(await save() && writes === 1, 'Изменённый снимок не записан');
      } finally { proto.setItem = setItem; }
    });
  }

  function publish(error) {
    const pre = document.createElement('pre');
    pre.id = 'test-results';
    pre.hidden = true;
    pre.textContent = JSON.stringify({results, fatal: error?.message});
    document.body.appendChild(pre);
  }
  run().then(() => publish(), publish);
})();
