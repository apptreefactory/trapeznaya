(() => {
  const results = [];
  const el = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const electric = 'Электроснабжение';
  const plumbing = 'Вода и канализация';
  const vent = 'Вентиляция';
  const gas = 'Газ';
  const common = 'Гигиена и здравый смысл';
  const views = [
    ['full', 'Все', [electric, gas, plumbing, vent]],
    ['electric', 'Электрику', [electric]],
    ['plumbing', 'Сантехнику', [plumbing]],
    ['vent', 'Вентиляции', [vent]],
    ['gas', 'Газовой службе', [gas]]
  ];

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  function equal(actual, expected, message) {
    assert(JSON.stringify(actual) === JSON.stringify(expected),
      message + ' — получено ' + JSON.stringify(actual));
  }

  function fixture(change = () => {}) {
    S = exampleState();
    S.pid = '';
    S.norms.strict = false;
    S.res.kw = 99;
    S.nets = {water:'have', sewer:'none', vent:'have', el:'have', gas:'have'};
    S.gas.on = true;
    S.existing.push(normExisting({uid:'eng-gas', n:'Газовый аппарат', qty:1, gas:true, gkw:8}));
    change(S);
    go(6);
  }

  function choose(view) {
    const selector = '[data-seg="eng-audience"]';
    const button = el(selector + ' [data-v="' + view + '"]');
    assert(button?.getClientRects().length, 'Нет переключателя ' + view);
    button.click();
    equal(el(selector + ' [aria-pressed="true"]')?.dataset.v, view, 'Неверный выбранный вид');
  }

  function questions() {
    return all('.eng-questions li > span').map(span => span.textContent);
  }

  function test(id, name, check) {
    try {
      check();
      results.push({id, name, passed:true});
    } catch (error) {
      results.push({id, name, passed:false, note:error.message});
    } finally {
      closeReport();
    }
  }

  test(1, 'Панели для каждого вида на 375 px', () => {
    fixture();
    equal(innerWidth, 375, 'Неверная ширина экрана');
    const audience = '.eng-audience';
    equal(el(audience + ' legend')?.textContent, 'Для кого', 'Неверное название переключателя');
    equal(all(audience + ' button').map(b => b.textContent), views.map(([, label]) => label), 'Неверные варианты');
    equal(el(audience + ' [aria-pressed="true"]')?.dataset.v, 'full', 'При запуске выбран специалист');
    const project = snap();
    for (const [view, , panels] of views) {
      choose(view);
      const headings = all('main .panel > h3').filter(h => h.getClientRects().length).map(h => h.textContent);
      equal(headings, ['Уточнить на объекте', ...panels, common], 'Неверные панели для ' + view);
      assert(el('main .meters')?.getClientRects().length, 'Пропала сводка для ' + view);
      assert(document.documentElement.scrollWidth <= innerWidth, 'Горизонтальная прокрутка для ' + view);
    }
    equal(snap(), project, 'Смена вида изменила проект');
    go(2);
    go(6);
    equal(el(audience + ' [aria-pressed="true"]')?.dataset.v, 'gas', 'Смена шага сбросила вид');
  });

  test(2, 'Уточнения по статусам и переход к подключениям', () => {
    const water = 'Вода: есть ли подключение';
    const sewer = 'Канализация: есть ли выпуск';
    const air = 'Вентиляция: есть ли канал';
    const supply = 'Электрика: есть ли щит и ввод';
    const fuel = 'Газ: есть ли подключение';
    const power = 'Мощность: сколько кВт выделено по договору';
    fixture(s => {
      for (const key of NET_KEYS) s.nets[key] = 'unk';
      s.res.kw = null;
      s.res.max = 50;
    });
    for (const [view, expected] of [
      ['full', [water, sewer, air, supply, fuel, power]],
      ['electric', [supply, power]], ['plumbing', [water, sewer]], ['vent', [air]], ['gas', [fuel]]
    ]) {
      choose(view);
      equal(questions(), expected, 'Неверные уточнения для ' + view);
      equal(all('.eng-questions li button[data-go="2"]').length, expected.length, 'Не у каждой строки есть переход');
    }
    el('.eng-questions li button').click();
    equal(step, 2, 'Кнопка не открыла «Подключения»');

    fixture(s => { s.nets.sewer = 'unk'; s.nets.vent = 'none'; });
    choose('full');
    equal(questions(), [sewer], 'В список попали известные сети или мощность');
    choose('electric');
    equal(questions(), [], 'У электрика есть лишние уточнения');
    equal(el('.eng-questions p')?.textContent, 'Всё указано', 'Нет сообщения о пустом списке');
  });

  test(3, 'Набор задания для каждого вида', () => {
    fixture();
    for (const [view] of views) {
      choose(view);
      S.report = normReport({preset:'custom'});
      S.example = true;
      const button = el('#eng-report');
      assert(button?.getClientRects().length, 'Нет кнопки задания');
      button.click();
      assert(el('#rep-ov'), 'Окно задания не открылось для ' + view);
      equal(el('#rep-ov [data-seg="rep-preset"] [aria-pressed="true"]')?.dataset.v, view, 'Неверный набор в окне');
      equal(S.report.preset, view, 'Неверный набор в проекте');
      assert(S.example === false, 'Изменение задания не зафиксировано');
      closeReport();
    }
  });

  window.parent.postMessage({results}, '*');
})();
