(() => {
  const results = [];
  const select = selector => document.querySelector(selector);
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const buy = (project, role) => computeProject(project).items.filter(row => row.src === 'buy' && row.c.role === role);
  async function test(name, check) {
    try { await check(); results.push({name, passed: true}); }
    catch (error) { results.push({name, passed: false, note: error.message}); }
  }
  function useProject(data, step) {
    S = prepare(data);
    go(step);
    undoStack = [];
    redoStack = [];
    lastSnap = snap();
    lastPush = 0;
    updUndo();
  }
  function input(field, value) {
    field.value = value;
    field.dispatchEvent(new Event('input', {bubbles: true}));
  }
  function hoodPlan(layout, points = []) {
    return {layout, points, room: {w: 6, d: 4}, openings: [], norms: {hoodOver: 0, hoodV: 0.3}};
  }

  async function run() {
    await test('1. Миграция v1 использует данные файла и пустого помещения', () => {
      const data = {v: 1, existing: [{uid: 'e1', qty: 1, cat: 'wh80'}]};
      const empty = migrate(data), room = blankProject().rooms[0];
      const withDoor = migrate({...data, room: {w: 8, d: 5, doorX: 1, doorW: 1}});
      const expected = prepare({room: {w: 8, d: 5}, openings: withDoor.openings, points: []});
      assert(JSON.stringify(empty.res) === JSON.stringify(normRes(undefined)) &&
        JSON.stringify(empty.room) === JSON.stringify(room) && empty.existing[0].wat === true &&
        JSON.stringify(withDoor.links) === JSON.stringify(expected.links),
      'При миграции подставлены данные примера или пропущена вода');
    });

    await test('2. Зонты перпендикулярных стен считаются отдельно', () => {
      const units = [
        {key: 'a', c: {w: 3, d: 0.7, hot: 1}},
        {key: 'b', c: {w: 0.7, d: 2.5, hot: 1}}
      ];
      const plan = hoodPlan({a: {x: 0, y: 0, rot: 0}, b: {x: 0, y: 0.7, rot: 0}});
      const h = hoods(plan, units);
      assert(h.list.length === 2 && h.area < 3 * 3.2 && h.len > 3, 'Угловые зонты объединены в один габарит');
    });

    await test('3. Учитывается площадь только занятого существующего зонта', () => {
      const plan = hoodPlan({a: {x: 0.25, y: 0.25, rot: 0}}, [
        {type: 'hood', side: 'floor', x: 0, y: 0, w: 1.5, d: 1},
        {type: 'hood', side: 'floor', x: 3, y: 0, w: 2.5, d: 1}
      ]);
      const h = hoods(plan, [{key: 'a', c: {w: 0.5, d: 0.5, hot: 1}}]);
      assert(h.exArea === 1.5 && h.coveredN === 1, 'В площадь включили пустой зонт');
    });

    await test('4. Ручное добавление холодильника сохраняет автоподбор и зачёт в литрах', () => {
      const rows = () => P.items.filter(row => row.src === 'buy' && row.c.role === 'fridge').map(row => [row.c.id, row.qty]);
      const expect = (expected, message) => assert(JSON.stringify(rows().sort()) === JSON.stringify(expected.sort()), message);
      useProject(exampleData(), 4);
      expect([], 'Холода в примере уже хватает');
      select('[data-add-cat="fr500"]').click();
      expect([['fr500', 1]], 'Добавление 500 л изменило зачёт шкафа 700 л');
      assert(P.items.some(row => row.src === 'have' && row.c.role === 'fridge' && row.c.cap === 700), 'Пропал имеющийся шкаф 700 л');
      useProject(blankProject('Аудит', 200), 4);
      expect([['fr1400', 1]], 'Автоподбор не выбрал 1400 л');
      select('[data-add-cat="fr300"]').click();
      expect([['fr1400', 1], ['fr300', 1]], 'Ручная позиция вытеснила подобранный шкаф 1400 л');
      const project = exampleData();
      project.existing[0].cap = 1100;
      project.edits.delta.fr500 = {d: 1, baseAt: 1};
      assert(!buy(prepare(project), 'fridge').length, 'Холодильники разной ёмкости не зачтены по литрам');
    });

    await test('6. Мощность учитывается при отсутствующей или нулевой фазе', () => {
      for (const ph of [undefined, 0]) {
        const c = itemOf({uid: 'a', kw: 2, ph});
        const power = powerCalc([{c, qty: 1}], exampleState());
        assert(c.ph === 1 && power.inst === 2, 'Мощность однофазного аппарата пропала');
      }
    });

    await test('7. Подключения имеющегося берутся из каталога', () => {
      const entry = {uid: 'a', cat: 'wh80', wat: true};
      const water = e => { const c = itemOf(e); return [c.cw, c.hw, c.dr]; };
      assert(water(entry).join() === '1,0,0' && water({...entry, cat: null}).join() === '1,1,1',
        'Подключения каталожной записи подменены флагом воды');
    });

    await test('9. Ток на фазу рассчитан по самой большой нагрузке', () => {
      const project = exampleState();
      const power = powerCalc([{c: {kw: 6, ph: 3}, qty: 1}, {c: {kw: 5, ph: 1}, qty: 1}], project);
      const expected = Math.max(...power.ph) * power.k * 1000 / (380 / Math.sqrt(3) * project.norms.cos);
      assert(Math.abs(power.amps - expected) < 1e-9, 'Показан ток при равномерной нагрузке');
    });

    await test('10. Экономия от газа учитывает коэффициент спроса', () => {
      const project = exampleState();
      project.nets.gas = 'have';
      project.res.kw = 1;
      project.heat.plate = {on: true, v: '4', q: 1, fuel: 'el'};
      const p = computeProject(project).power;
      const el = catalogItem(heatId('plate', '4', 'el')), gas = catalogItem(heatId('plate', '4', 'gas'));
      const expected = fmt1((el.kw - gas.kw) * p.k);
      assert(p.k < 1 && p.verdict.m.includes(GAS_NAME.plate + ' — на ' + expected + ' кВт'),
        'В подсказке указана экономия по установленной мощности');
    });

    await test('11. Исключение овощерезки переживает временное исчезновение', () => {
      useProject(blankProject('Аудит', 50), 4);
      select('[data-q="veg"][data-d="-1"]').click();
      S.people = 40;
      recompute();
      S.people = 50;
      assert(!buy(S, 'veg').length && S.edits.off.veg, 'Овощерезка вернулась в закупку');
    });

    await test('12. Кнопка другой строки сохраняет введённое название', () => {
      useProject(exampleData(), 3);
      select('[data-edit="e1"]').click();
      input(select('#it-n'), 'Новая подпись');
      select('[data-ex="e2"][data-d="1"]').click();
      assert(select('#it-n').value === 'Новая подпись', 'Название сброшено при перерисовке');
    });

    await test('13. Открытые окна блокируют Ctrl+Z и Ctrl+Y', () => {
      closeProjects();
      useProject(exampleData(), 0);
      const before = snap();
      const key = value => document.body.dispatchEvent(new KeyboardEvent('keydown', {key: value, ctrlKey: true, bubbles: true, cancelable: true}));
      const failures = [];
      for (const className of ['rep-ov', 'pj-ov', 'pj-screen', 'nr-ov', 'rep-prev']) {
        const overlay = document.createElement('div');
        overlay.className = className;
        document.body.appendChild(overlay);
        try {
          undoStack = [JSON.stringify({...JSON.parse(before), name: 'Отмена'})];
          redoStack = [JSON.stringify({...JSON.parse(before), name: 'Повтор'})];
          key('z');
          if (undoStack.length !== 1 || snap() !== before) failures.push(className + ' Ctrl+Z');
          redoStack = [JSON.stringify({...JSON.parse(before), name: 'Повтор'})];
          key('y');
          if (redoStack.length !== 1 || snap() !== before) failures.push(className + ' Ctrl+Y');
        } finally { overlay.remove(); }
      }
      assert(!failures.length, 'История изменилась при открытом окне ' + failures.join(', '));
    });

    await test('14. Быстрые нажатия кнопки отменяются по одному', () => {
      useProject(exampleData(), 0);
      const qty = S.heat.plate.q ?? 1;
      const plus = '[data-hq="plate"][data-d="1"]';
      const now = Date.now;
      Date.now = () => 10000;
      try {
        select(plus).click();
        select(plus).click();
        doUndo();
        assert(S.heat.plate.q === qty + 1, 'Одной отменой сняты оба нажатия');
        doUndo();
        assert((S.heat.plate.q ?? 1) === qty, 'Второе нажатие нельзя отменить отдельно');
      } finally { Date.now = now; }
    });

    await test('15. Быстрый ввод названий сохраняется при выходе из полей', async () => {
      STORE.locked = callback => Promise.resolve().then(callback);
      await createProject(blankProject('Аудит', 40));
      await saveQueue;
      const key = STORE.PK + S.pid, proto = Object.getPrototypeOf(localStorage), setItem = proto.setItem;
      let writes = 0;
      proto.setItem = function (name, value) {
        if (name === key) writes++;
        return setItem.call(this, name, value);
      };
      const failures = [];
      async function typeName(field, readModel, readStored) {
        writes = 0;
        const name = '0123456789';
        field.focus();
        for (let i = 1; i <= name.length; i++) {
          input(field, name.slice(0, i));
          await saveQueue;
        }
        if (readModel() !== name) failures.push(field.id + ': модель не обновилась при вводе');
        field.blur();
        await saveQueue;
        if (writes > 2) failures.push(field.id + ': записей в хранилище ' + writes);
        if (readStored(JSON.parse(STORE.raw(S.pid))) !== name) failures.push(field.id + ': название не сохранено после blur');
      }
      try {
        await typeName(select('#proj-name'), () => S.name, data => data.name);
        go(1);
        openRoomPanel(S.cur);
        await typeName(select('#rname'), () => S.room.name, data => data.rooms[0].name);
      } finally { proto.setItem = setItem; }
      assert(!failures.length, failures.join('. '));
    });
    await test('15. При pagehide введённое название сразу сохраняется', async () => {
      const name = 'Название перед закрытием';
      input(select('#rname'), name);
      window.dispatchEvent(new Event('pagehide'));
      await saveQueue;
      assert(JSON.parse(STORE.raw(S.pid)).rooms[0].name === name, 'Название не сохранено при pagehide');
    });

    await test('16. Зонты и предупреждение учитывают стену, у которой стоит аппарат', () => {
      const line = [{key: 'a', c: {w: 0.85, d: 0.8, hot: 1}}, {key: 'b', c: {w: 0.4, d: 0.7, hot: 1}}];
      const linePlan = hoodPlan({a: {x: 1, y: 0, rot: 0}, b: {x: 1.88, y: 0.1, rot: 0}});
      const corner = [{key: 'a', c: {w: 3, d: 0.7, hot: 1}}, {key: 'b', c: {w: 0.7, d: 2.5, hot: 1}}];
      const cornerPlan = hoodPlan({a: {x: 0, y: 0, rot: 0}, b: {x: 0, y: 0.7, rot: 0}});
      assert(hoods(linePlan, line).list.length === 1 && hotGroups(linePlan, line, linePlan.layout) === 1,
        'Аппараты разной глубины у одной стены не под общим зонтом');
      assert(hotGroups(cornerPlan, corner, cornerPlan.layout) === 2, 'В предупреждении не разделены угловые зонты');
    });

    await test('17. После загрузки вида выбрано второе помещение', () => {
      const data = blankProject('Аудит', 40);
      data.pid = 'audit-room-view';
      const second = {...blankRoom(), id: 'r-audit-second', name: 'Второе помещение', x: data.rooms[0].w + 1};
      data.rooms.push(second);
      useProject(data, 1);
      const first = S.cur, previous = localStorage.getItem(VIEW_KEY), rooms = VIEW.rooms;
      try {
        openRoomPanel(second.id);
        const script = [...document.scripts].find(script => script.textContent.includes('const VIEW=(()=>'));
        const source = script.textContent;
        const start = source.indexOf('const VIEW=(()=>');
        const end = source.indexOf('restoreRoomView(S);', start) + 'restoreRoomView(S);'.length;
        const load = document.createElement('script');
        const reopened = {pid: S.pid, cur: first, rooms: S.rooms.map(({id}) => ({id}))};
        load.textContent = '(() => { const S = ' + JSON.stringify(reopened) + ';' +
          source.slice(start, end) + 'document.currentScript.dataset.room = S.cur; })();';
        document.body.appendChild(load);
        const selected = load.dataset.room;
        load.remove();
        assert(selected === second.id, 'После загрузки вида выбрано первое помещение');
      } finally {
        if (rooms === undefined) delete VIEW.rooms; else VIEW.rooms = rooms;
        if (previous === null) localStorage.removeItem(VIEW_KEY); else localStorage.setItem(VIEW_KEY, previous);
        S.pid = '';
      }
    });

    await test('18. Снятая овощерезка добавляется через поиск с первого нажатия', () => {
      useProject(blankProject('Аудит', 50), 4);
      select('[data-q="veg"][data-d="-1"]').click();
      S.people = 40;
      render();
      const message = select('.edit-list').textContent;
      input(select('#add-q'), 'овощерезка');
      select('[data-add-cat="veg"]').click();
      const rows = buy(S, 'veg');
      assert(!S.edits.off.veg && rows.length === 1 && rows[0].qty === 1, 'С первого нажатия овощерезка не попала в закупку');
      assert(message.includes('сейчас по расчёту не нужна'), 'В списке правок показан прежний расчёт');
    });

    await test('19. При pagehide название пишется без выполнения блокировки', async () => {
      await createProject(blankProject('Аудит', 40));
      await saveQueue;
      const locked = STORE.locked, id = S.pid;
      STORE.locked = async () => ({ok: false, error: 'locks'});
      try {
        const name = 'Сохранено перед закрытием';
        input(select('#proj-name'), name);
        window.dispatchEvent(new Event('pagehide'));
        assert(JSON.parse(localStorage.getItem(STORE.PK + id)).name === name, 'Название не записано сразу при pagehide');
        assert(STORE.meta(id).name === name, 'Название не записано в индекс при pagehide');
        const external = JSON.stringify({...JSON.parse(STORE.raw(id)), name: 'Правка из другой вкладки'});
        localStorage.setItem(STORE.PK + id, external);
        const index = localStorage.getItem(STORE.IX);
        input(select('#proj-name'), 'Следующее название');
        window.dispatchEvent(new Event('pagehide'));
        assert(STORE.raw(id) === external && localStorage.getItem(STORE.IX) === index,
          'При конфликте перезаписан проект или индекс');
      } finally {
        await saveQueue;
        STORE.locked = locked;
        S.pid = '';
      }
    });

    await test('20. Размеры помещения проверяются только при фиксации', async () => {
      useProject(blankProject('Аудит', 40), 1);
      openRoomPanel(S.cur);
      for (const id of ['rw', 'rd']) {
        const field = select('#' + id);
        for (const value of ['4', '45', '450', '4500']) {
          input(field, value);
          assert(field.getAttribute('aria-invalid') !== 'true', 'Ошибка при вводе ' + value + ' в поле ' + id);
        }
        field.value = '450';
        field.dispatchEvent(new Event('change', {bubbles: true}));
        assert(field.getAttribute('aria-invalid') === 'true' &&
          document.getElementById(field.getAttribute('aria-describedby'))?.textContent === 'Слишком маленькое помещение: от 1 000 мм',
          'При фиксации 450 мм нет ошибки о минимальном размере');
        field.value = '4500';
        field.dispatchEvent(new Event('change', {bubbles: true}));
        assert(field.getAttribute('aria-invalid') !== 'true', 'Ошибка осталась после фиксации допустимого размера');
        await new Promise(resolve => setTimeout(resolve, 0));
      }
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
