(() => {
  const results = [];
  const el = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const door = 'Помещение «Кухня»: нет двери';
  const power = 'Мощность не указана: её можно узнать из договора электроснабжения';
  const networks = ['Вода', 'Канализация', 'Вентиляция', 'Электрика', 'Газ']
    .map(name => name + ': неизвестно, есть ли подключение');

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  function fixture(change = () => {}) {
    S = exampleState();
    S.res.kw = 999;
    S.nets = Object.fromEntries(NET_KEYS.map(key => [key, 'none']));
    change(S);
    issCache = {key:null, val:null};
    go(0);
  }

  function click(selector) {
    const button = el(selector);
    assert(button?.getClientRects().length, 'Не видна кнопка ' + selector);
    button.click();
  }

  function openFromNav(selector) {
    if (!navWide.matches && !navSteps.classList.contains('open')) click('#nav-open');
    el(selector).focus();
    click(selector);
  }

  function row(message) {
    return all('#ready-ov [data-ready-index]').find(button => button.lastElementChild.textContent === message);
  }

  function test(id, name, check) {
    try {
      check();
      results.push({id, name, passed:true});
    } catch (error) {
      results.push({id, name, passed:false, note:error.message});
    } finally {
      el('#ready-close')?.click();
      closeReport();
    }
  }

  test(1, 'Минимум для задания', () => {
    const cases = [
      [s => { s.people = 0; }, 'bad', 0, /^Не указано число людей/],
      [s => { s.meals = 0; }, 'bad', 0, /^Не указано число трапез/],
      [s => HEAT.filter(h => h.main).forEach(h => { s.heat[h.k].on = false; }), 'bad', 0, /основно[гео]+ теплов/],
      [s => { s.room.openings = s.room.openings.filter(o => o.type !== 'door'); }, 'bad', 1, door],
      ...NET_KEYS.map((key, i) => [s => { s.nets[key] = 'unk'; }, 'warn', 2, networks[i]]),
      [s => { s.res.kw = null; }, 'info', 2, power]
    ];
    const match = (n, text) => typeof text === 'string' ? n.m === text : text.test(n.m);
    const verify = ([, t, step, message]) => {
      const found = readiness().filter(n => n.t === t && n.step === step && match(n, message));
      assert(found.length === 1, 'Ожидалось одно замечание ' + message + ', найдено ' + found.length);
      if (message === door) assert(found[0].room === S.room.id, 'У замечания о двери нет помещения');
    };
    fixture();
    for (const [, , , message] of cases) assert(!readiness().some(n => match(n, message)), 'Лишнее замечание ' + message);
    for (const entry of cases) {
      fixture(entry[0]);
      verify(entry);
    }
    fixture(s => cases.forEach(([change]) => change(s)));
    cases.forEach(verify);
    const list = readiness();
    assert(new Set(list.map(n => n.m)).size === list.length, 'Есть дубли');
    assert(cases.slice(0, 2).concat(cases.slice(3)).every(([, , i, message]) =>
      !stepIss()[i].list.some(n => match(n, message))), 'Минимум попал в замечания шагов');
  });

  test(2, 'Счётчик, список и переходы', () => {
    fixture(s => { s.room.openings = []; });
    const list = readiness();
    const bad = list.filter(n => n.t === 'bad').length;
    assert(+el('#ready-badge').textContent === bad && bad > 0, 'Неверный счётчик ошибок');
    assert(el('#ready-open').nextElementSibling === el('#rep-open'), 'Кнопка готовности расположена не над PDF');
    openFromNav('#ready-open');
    assert(el('#ready-h').textContent === 'Готовность к заданию', 'Неверный заголовок');
    assert(all('#ready-ov [data-ready-index]').length === list.length, 'В окне показаны не все замечания');
    assert(row(door)?.closest('section').querySelector('h3').textContent === STEP_NAMES[1], 'Дверь показана не в том шаге');
    row(door).click();
    assert(step === 1 && !el('#ready-ov'), 'Нет перехода на шаг помещений');

    fixture();
    const units = P.units.filter(u => u.c.mount === 'floor' && u.c.w < 2 && u.c.d < 2).slice(0, 2);
    assert(units.length === 2, 'Для теста нужны два напольных аппарата');
    S.layoutManual = true;
    for (const u of units) {
      S.layout[u.key] = {x:2, y:2, rot:0};
      S.layoutRoom[u.key] = S.room.id;
    }
    recompute();
    go(2);
    const issue = readiness().find(n => n.step === 5 && n.m.includes('наложены друг на друга'));
    assert(issue?.key, 'Для наложения не указан аппарат');
    openFromNav('#ready-open');
    row(issue.m).click();
    assert(step === 5 && sel === issue.key, 'При переходе на план не выделен аппарат');

    fixture(s => { s.layoutManual = true; s.layout = {}; });
    assert(el('#ready-badge').hidden, 'Нулевой счётчик виден');
    openFromNav('#ready-open');
    assert(el('#ready-ov').textContent.includes('Всё готово: замечаний нет'), 'Нет сообщения о пустом списке');
  });

  test(3, 'Закрытие окна и фокус', () => {
    fixture();
    const back = navWide.matches ? el('#ready-open') : navOpen;
    for (const close of [
      () => el('#ready-close').dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true})),
      () => el('#ready-ov').click(),
      () => click('#ready-close')
    ]) {
      openFromNav('#ready-open');
      assert(document.activeElement === el('#ready-close'), 'Фокус не перешёл в окно');
      if (matchMedia('(max-width:600px)').matches) {
        assert(el('#ready-ov .rep-dlg').offsetWidth === document.documentElement.clientWidth, 'Окно на телефоне уже экрана');
      }
      close();
      assert(!el('#ready-ov') && document.activeElement === back, 'Окно не закрыто или фокус не вернулся');
    }
  });

  test(4, 'Предупреждение перед PDF и обе кнопки', () => {
    fixture(s => { s.room.openings = []; s.nets.water = 'unk'; });
    openFromNav('#rep-open');
    const {bad, warn} = readinessCounts(readiness());
    const count = bad + ' ' + plural(bad, 'ошибка', 'ошибки', 'ошибок') + ', ' + warn + ' проверьте';
    assert(el('#rep-warn p')?.textContent === count && warn > 0, 'Неверная сводка перед PDF');
    click('#rep-anyway');
    assert(el('#rep-warn').hidden && el('#rep-ov'), 'Кнопка не скрыла сводку');
    click('#rep-close');
    openFromNav('#rep-open');
    click('#rep-fix');
    assert(!el('#rep-ov') && el('#ready-ov'), 'Кнопка не открыла готовность');
    click('#ready-close');

    fixture(s => { s.layoutManual = true; s.layout = {}; s.res.kw = null; });
    openFromNav('#rep-open');
    assert(!el('#rep-warn'), 'Совет без предупреждений показан как помеха выгрузке');
    click('#rep-close');
    S.nets.water = 'unk';
    openFromNav('#rep-open');
    assert(el('#rep-warn p')?.textContent === '0 ошибок, 1 проверьте', 'Не показано предупреждение без ошибок');
  });

  test(5, 'Уровни замечаний в шагах и в данных PDF', () => {
    fixture(s => { s.room.openings = []; s.nets.water = 'unk'; s.res.kw = null; });
    const levels = [
      ['bad', 'Ошибка', '!', 'var(--bad)', door],
      ['warn', 'Проверьте', '?', 'var(--warn)', networks[0]],
      ['info', 'Совет', 'i', 'var(--steel)', power]
    ];
    const template = document.createElement('template');
    template.innerHTML = notesHtml(levels.map(([t, , , , m]) => ({t, m})));
    const blocks = REPORT.sections.find(s => s.id === 'summary').build(reportCtx());
    const preview = document.createElement('template');
    preview.innerHTML = blocks.map(blockHtml).join('');
    openFromNav('#ready-open');
    for (const [t, label, mark, color, message] of levels) {
      const block = blocks[blocks.findIndex(b => b.t === 'h3' && b.text === label) + 1];
      assert(block?.items?.some(i => i.level === t && i.text === message), 'В сводке PDF нет уровня ' + label);
      const ready = row(message);
      const pdf = [...preview.content.querySelectorAll('.rp-notes li')].find(li => li.lastElementChild.textContent === message);
      for (const node of [template.content.querySelector('.' + t), ready, pdf]) {
        const icon = node?.querySelector('.issue-mark, .mk');
        assert(icon?.textContent === mark && icon.style.getPropertyValue('--issue-color') === color, 'Неверный значок уровня ' + label);
        assert(icon.getAttribute('aria-hidden') === 'true' && node.querySelector('.issue-level')?.textContent.trim() === label + ':',
          'Нет доступного названия уровня ' + label);
      }
    }
  });

  const output = document.createElement('pre');
  output.id = 'test-results';
  output.hidden = true;
  output.textContent = JSON.stringify({results});
  document.body.appendChild(output);
})();
