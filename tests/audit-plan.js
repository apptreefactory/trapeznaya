(() => {
  const results = [];
  function test(name, check) {
    try { check(); results.push({name, passed: true}); }
    catch (error) { results.push({name, passed: false, note: error.message}); }
  }
  function assert(value, message) { if (!value) throw new Error(message); }
  const unit = {key: 'audit-unit', c: {w: 0.5, d: 0.5, mount: 'floor'}};
  const column = {kind: 'column', shape: 'rect', x: 2, y: 0, w: 0.4, d: 0.4};
  const rect = {w: 5, d: 5};
  const skew = {...rect, poly: [{x: 1, y: 0}, {x: 5, y: 0}, {x: 5, y: 5}, {x: 0, y: 5}]};
  function withUnit(room, makePos, check) {
    const original = {rooms: S.rooms, layout: S.layout, layoutRoom: S.layoutRoom, layoutManual: S.layoutManual};
    const previous = {P, sel, selSet, render, touch};
    S.rooms = [{...room, id: S.cur, openings: [], points: []}];
    const pos = makePos(S.room);
    S.layout = {[unit.key]: pos};
    S.layoutRoom = {};
    P = {...P, units: [unit], roomOf: {[unit.key]: S.cur}};
    selOne(unit.key);
    render = touch = () => {};
    try { check(S.room, pos); }
    finally {
      Object.assign(S, original);
      ({P, sel, selSet, render, touch} = previous);
    }
  }
  function skewPos(room) {
    const wall = roomWalls(room).find(w => w.axis === null);
    return skewWallPos(room, wall, 1, unit.c, 0);
  }
  test('Esc отменяет перенос стены, закрывает панель и затем полный экран', () => {
    go(1);
    openRoomPanel(S.cur);
    const opener = document.querySelector('[data-fs-open]');
    opener.click();
    try {
      const handle = document.querySelector('.plan-fs .shp-handle');
      const bounds = handle.getBoundingClientRect();
      const pointer = {pointerId: 7, clientX: bounds.x + bounds.width / 2, clientY: bounds.y + bounds.height / 2};
      wallDragStart(new PointerEvent('pointerdown', pointer), S.room, handle.dataset.wallHandle, handle);
      assert(wallDrag, 'Перенос стены не начался');
      const {w, d} = S.room;
      const {a: scale} = document.getElementById('plan').getScreenCTM();
      const wall = wallDrag.wall;
      wallDragPreview(wallDrag, new PointerEvent('pointermove', {...pointer,
        clientX: pointer.clientX + wall.nx * 20 * scale, clientY: pointer.clientY + wall.ny * 20 * scale}));
      assert(wallDrag.moved && !wallDrag.error, 'Не удалось показать сдвиг стены');
      const escape = target => target.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}));
      escape(document.querySelector('[data-fs-close]'));
      assert(!wallDrag && fsField === 'plan', 'Первый Esc закрыл план или не отменил перенос');
      assert(S.room.w === w && S.room.d === d, 'Первый Esc применил сдвиг стены');
      const overlay = document.querySelector('.plan-fs');
      const input = document.createElement('input');
      overlay.appendChild(input);
      input.focus();
      escape(input);
      assert(!rpOpen && !document.getElementById('rmp-side') && fsField === 'plan',
        'Второй Esc не закрыл панель или закрыл план');
      escape(document.querySelector('[data-fs-close]'));
      assert(!fsField, 'Третий Esc не закрыл план');
    } finally {
      if (wallDrag) wallDragFinish(true);
      if (fsField) fsClose();
      if (!rpOpen) openRoomPanel(S.cur);
    }
  });
  test('Промежуток сдвигает аппарат по косой стене и до границы колонны', () => {
    const start = p => unitWallSpan(S.room, p.sw, unit.c, p)[0];
    const failures = [];
    withUnit(skew, skewPos, (room, pos) => {
      const before = start(pos);
      applyGap(pos.sw, 0, 1.5);
      if (Math.abs(start(pos) - before - 0.5) >= 0.002 || !unitInRoom(room, unit.c, pos)) failures.push('Сдвиг вдоль косой стены неверен');
    });
    withUnit({...rect, obstacles: [column]}, () => ({x: 1, y: 0, rot: 0}), (room, pos) => {
      applyGap('t', 0, 3);
      if (pos.x !== 1.5) failures.push('Аппарат не остановился у колонны');
      openGapEditor('t:0');
      try {
        applyGap('t', 999, 1);
        if (document.getElementById('gap-ed') || pos.x !== 1.5) failures.push('Редактор устаревшего промежутка не закрылся без изменений');
      } catch { failures.push('Устаревший номер промежутка вызвал ошибку'); }
      finally { document.getElementById('gap-ed')?.remove(); }
    });
    assert(!failures.length, failures.join('. '));
  });
  test('Стрелка сохраняет привязку аппарата к косой стене', () => {
    withUnit(skew, skewPos, (room, pos) => {
      const expected = {...pos, x: r3(pos.x + 0.1)};
      skewPlace(room, unit, expected, expected.sw);
      const requestFrame = window.requestAnimationFrame;
      let frame;
      window.requestAnimationFrame = callback => { frame = callback; return 1; };
      try {
        assert(nudgeSel(0.1, 0), 'Сдвиг не выполнен');
        if (frame) frame();
        assert(pos.x === expected.x && pos.y === expected.y && pos.sw === expected.sw, 'Аппарат сошёл с косой стены');
      } finally { window.requestAnimationFrame = requestFrame; }
    });
  });
  test('Размеры в метрах проверяются по пределам в миллиметрах', () => {
    const field = document.getElementById('rw');
    const width = S.room.w;
    const failures = [];
    for (const value of ['0,5', '31']) {
      field.value = value;
      field.dispatchEvent(new Event('change', {bubbles: true}));
      if (field.getAttribute('aria-invalid') !== 'true' || S.room.w !== width) failures.push('Ширина ' + value + ' м не отклонена');
    }
    openNewRoom();
    try {
      const count = S.rooms.length;
      const input = document.getElementById('nr-d');
      input.value = '0,5';
      document.getElementById('nr-ok').click();
      if (S.rooms.length !== count || input.getAttribute('aria-invalid') !== 'true') failures.push('Создано помещение глубиной 500 мм или нет ошибки поля');
    } finally { closeNewRoom(); }
    assert(!failures.length, failures.join('. '));
  });
  test('Числовое положение отклоняется для препятствий и за контуром', () => {
    const failures = [];
    const check = (room, initial, move, message) => {
      withUnit(room, () => ({...initial, rot: 0}), (_, pos) => {
        const field = document.createElement('input');
        document.body.appendChild(field);
        try {
          move(field);
          if (pos.x !== initial.x || pos.y !== initial.y || field.getAttribute('aria-invalid') !== 'true' ||
              !document.getElementById(field.getAttribute('aria-describedby'))?.textContent) failures.push(message);
        } finally { clearFieldError(field); field.remove(); }
      });
    };
    check({...rect, obstacles: [{...column, y: 1}]}, {x: 1, y: 1},
      field => setIsland(unit, 'x', 2, field), 'Остров пересёк колонну или нет ошибки поля');
    check({...rect, obstacles: [{...column, x: 1, y: 1}]}, {x: 1, y: 0},
      field => setOffset(unit, 't', 1, field), 'Отступ пересёк колонну или нет ошибки поля');
    check(skew, {x: 2, y: 1},
      field => setIsland(unit, 'x', 0.1, field), 'Остров вышел за контур или нет ошибки поля');
    assert(!failures.length, failures.join('. '));
  });
  const pre = document.createElement('pre');
  pre.id = 'test-results';
  pre.hidden = true;
  pre.textContent = JSON.stringify({results});
  document.body.appendChild(pre);
})();
