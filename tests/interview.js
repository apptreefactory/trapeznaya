(() => {
  const results = [];
  const titles = [
    'О какой трапезной речь?', 'Как питание устроено сейчас?', 'Каким питание должно стать?',
    'Кто будет готовить?', 'Сколько человек ест?', 'Как часто бывают трапезы?', 'Что готовят?',
    'Как подают и чем запасаются?', 'Что известно о помещении?'
  ];
  const el = selector => document.querySelector(selector);
  const field = key => el('#pj-interview [name="' + key + '"]');
  const action = key => click('[data-interview="' + key + '"]');

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  function equal(actual, expected, message) {
    assert(JSON.stringify(actual) === JSON.stringify(expected), message +
      ' (получено ' + JSON.stringify(actual) + ', ожидалось ' + JSON.stringify(expected) + ')');
  }

  function click(selector) {
    const button = el(selector);
    assert(button && !button.disabled, 'Недоступен элемент ' + selector);
    button.click();
  }

  function write(key, value) {
    const input = field(key);
    assert(input, 'Нет поля ' + key);
    input.value = String(value);
    input.dispatchEvent(new Event('input', {bubbles: true}));
  }

  function choose(key, ...values) {
    for (const value of values) click('#pj-interview [name="' + key + '"][value="' + value + '"]');
  }

  function screen(number) {
    equal(el('#interview-progress-label')?.textContent, 'Вопрос ' + number + ' из 9', 'Неверный номер вопроса');
    equal(el('#interview-title')?.textContent, titles[number - 1], 'Неверный заголовок');
    equal(el('#pj-interview progress')?.value, number, 'Неверное заполнение полосы прогресса');
  }

  function next(count = 1) {
    for (let i = 0; i < count; i++) action('next');
  }

  function start() {
    closeProjects();
    openProjects();
    click('[data-pa="new"]');
    screen(1);
  }

  async function waitFor(check, message) {
    for (let i = 0; i < 100; i++) {
      if (check()) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert(check(), message);
  }

  async function submitProject() {
    const previous = S.pid;
    next();
    await waitFor(() => S.pid && S.pid !== previous && !el('#pj-screen'), 'Проект не открылся');
  }

  function checkWidth(width) {
    equal(window.innerWidth, width, 'Неверная ширина области проверки');
    start();
    for (let number = 1; number <= 9; number++) {
      screen(number);
      const overlay = el('#pj-screen');
      assert(overlay.scrollWidth <= overlay.clientWidth, 'Горизонтальная прокрутка на экране ' + number + ' при ' + width + ' px');
      for (const key of ['back', 'next']) {
        const box = el('[data-interview="' + key + '"]').getBoundingClientRect();
        assert(box.left >= 0 && box.right <= width && box.bottom <= overlay.clientHeight,
          'Не видна кнопка ' + key + ' на экране ' + number + ' при ' + width + ' px');
      }
      if (number === 5) write('usual', 42);
      if (number < 9) next();
    }
  }

  async function checkInFrame(width) {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;top:0;left:0;border:0;visibility:hidden;width:' + width + 'px;height:850px';
    frame.src = new URL('#interview-test-' + width, location.href);
    let result;
    const receive = event => {
      if (event.source === frame.contentWindow && event.data?.width === width) result = event.data;
    };
    window.addEventListener('message', receive);
    document.body.appendChild(frame);
    try {
      await waitFor(() => result, 'Нет результатов проверки при ' + width + ' px');
      assert(!result.error, result.error);
    } finally {
      window.removeEventListener('message', receive);
      frame.remove();
    }
  }

  async function test(id, name, check) {
    try {
      await check();
      results.push({id, name, passed: true});
    } catch (error) {
      results.push({id, name, passed: false, note: error.message || String(error)});
    }
  }

  async function run() {
    localStorage.clear();
    // В одной вкладке порядок операций сохраняется в очереди без ожидания Web Locks виртуальными часами Edge.
    let storageQueue = Promise.resolve();
    STORE.locked = callback => {
      const next = storageQueue.then(callback);
      storageQueue = next.catch(() => {});
      return next;
    };

    await test(1, 'Полный расспрос', async () => {
      start();
      const name = 'Трапезная «Покров» <&"';
      const remark = '<b>Отдельный вход</b> & шкаф';
      assert(document.activeElement === el('#interview-title'), 'Фокус остался вне заголовка');
      write('name', name);
      choose('place', 'monastery');
      field('name').dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}));
      screen(2);
      assert(document.activeElement === el('#interview-title'), 'После Enter нет фокуса на заголовке');
      choose('now', 'kitchen');
      choose('issues', 'power', 'dish');
      next();
      screen(3);
      choose('target', 'semi');
      next();
      screen(4);
      choose('cooks', 'mix');
      write('cooksN', 6);
      next();
      screen(5);
      write('usual', 75);
      write('peak', 140);
      assert(!el('[data-interview-group="calc"]').hidden, 'Нет выбора расчёта после ввода людного дня');
      choose('calc', 'peak');
      choose('ages', 'adult', 'teens');
      next();
      screen(6);
      choose('days', 'sunday');
      choose('meals', 3);
      next();
      screen(7);
      choose('menu', 'soup', 'rice', 'fish', 'meat', 'blini');
      choose('fasting', 'some');
      next();
      screen(8);
      choose('service', 'self');
      write('dishware', 5);
      choose('supply', 'week');
      choose('coldOn', false);
      next();
      screen(9);
      write('d', 5);
      write('w', '8,5');
      const nets = {water: 'have', sewer: 'none', vent: 'unk', el: 'have', gas: 'have'};
      for (const [key, value] of Object.entries(nets)) choose(key, value);
      write('kw', '42,5');
      choose('ph', 1);
      write('remark', remark);
      await submitProject();
      equal([S.name, S.people, S.meals, S.dishware, S.coldOn], [name, 140, 3, 5, false], 'Неверные данные проекта');
      equal(S.feats, {fish: true, meat: true}, 'Не сохранены признаки меню');
      equal([S.rooms[0].w, S.rooms[0].d], [8.5, 5], 'Неверные размеры кухни');
      equal(S.nets, nets, 'Неверные данные сетей');
      equal([S.gas.on, S.res.kw, S.res.ph, S.utilities], [true, 42.5, 1, 'existing'], 'Неверное энергоснабжение');
      equal(S.brief, {
        place: 'monastery', now: 'kitchen', issues: ['power', 'dish'], target: 'semi', cooks: 'mix', cooksN: 6,
        usual: 75, peak: 140, calc: 'peak', ages: ['adult', 'teens'], days: 'sunday',
        menu: ['soup', 'rice', 'fish', 'meat', 'blini'], fasting: 'some', service: 'self', supply: 'week', remark
      }, 'Неверные ответы');
      assert(el('.stack > .panel')?.classList.contains('brief-panel'), 'Панель ответов не первая');
      assert(el('.brief-panel').textContent.includes(remark) && !el('.brief-panel td b'), 'Примечание выведено как разметка');
      assert(el('#toast').textContent.includes('Проект создан по вашим ответам. Проверьте исходные данные'), 'Нет сообщения о создании');
    });

    await test(2, 'Только обязательный ответ', async () => {
      start();
      next(4);
      assert(el('[data-interview-group="calc"]').hidden, 'Показан выбор расчёта без людного дня');
      write('usual', 38);
      next(4);
      await submitProject();
      equal([S.name, S.people, S.meals, S.dishware, S.coldOn], ['Новая трапезная', 38, 1, 3, true], 'Неверные значения по умолчанию');
      equal([S.rooms[0].w, S.rooms[0].d, S.res.kw, S.res.ph, S.gas.on, S.utilities], [6, 4, null, 3, false, 'existing'], 'Неверные параметры кухни по умолчанию');
      equal(Object.values(S.nets), ['unk', 'unk', 'unk', 'unk', 'unk'], 'Неверные сети по умолчанию');
      equal(S.feats, {fish: false, meat: false}, 'Выбраны блюда, которых не указали');
      equal(S.heat, heatRecommend(38), 'Неверный типовой подбор');
      equal(S.brief, {
        place: '', now: '', issues: [], target: '', cooks: '', cooksN: null, usual: 38, peak: null, calc: 'usual',
        ages: [], days: '', menu: [], fasting: '', service: '', supply: '', remark: ''
      }, 'Сохранены ответы, которых не было');
      assert(el('.brief-panel').textContent.includes('Не указано: Что это'), 'Нет перечня пропущенных вопросов');
    });

    await test(3, 'Проверка чисел', () => {
      start();
      next(4);
      function rejected(stepNumber, message) {
        next();
        screen(stepNumber);
        const alerts = [...document.querySelectorAll('#pj-interview [role="alert"]:not([hidden])')];
        assert(alerts.some(alert => alert.textContent === message), 'Нет ошибки «' + message + '»');
      }
      for (const value of ['', 0, 601]) {
        write('usual', value);
        rejected(5, 'Укажите число от 1 до 600');
      }
      write('usual', 70);
      for (const value of [0, 69]) {
        write('peak', value);
        rejected(5, 'Не может быть меньше, чем в обычный день');
      }
      write('peak', 70);
      next(4);
      write('w', 7);
      rejected(9, 'Укажите оба размера или ни одного');
    });

    await test(4, 'Правила подбора', () => {
      const data = projectFromBrief({
        name: 'Подбор по людному дню', usual: 70, peak: 200, calc: 'peak',
        menu: ['blini', 'rice', 'fish', 'meat'], target: 'reheat',
        nets: {water: 'none', sewer: 'none', vent: 'none', el: 'none', gas: 'have'}
      });
      equal(data.people, 200, 'Подбор рассчитан по другому числу');
      equal(data.feats, {fish: true, meat: true}, 'Не учтены рыба и мясо');
      const expected = heatRecommend(200);
      expected.crepe.on = expected.rice.on = true;
      expected.kettle.on = expected.pan.on = false;
      equal(data.heat, expected, 'Неверный набор или исполнение аппаратов');
      equal(data.utilities, 'design', 'Сети не помечены как проектируемые');
    });

    await test(5, 'Назад, отмена, правка', async () => {
      start();
      write('name', 'Черновик');
      choose('place', 'school');
      next();
      choose('now', 'home');
      action('back');
      screen(1);
      assert(field('name').value === 'Черновик' && el('[name="place"][value="school"]').checked, 'Ответы потерялись при возврате');
      next();
      assert(el('[name="now"][value="home"]').checked, 'Ответ на втором экране потерялся при возврате');
      action('cancel');
      const confirm = el('[data-interview-confirm]');
      assert(!confirm.hidden && confirm.textContent.includes('Закрыть расспрос? Ответы не сохранятся'), 'Нет подтверждения отмены');
      action('continue');
      screen(2);
      assert(confirm.hidden && el('[name="now"][value="home"]').checked, 'Продолжение не вернуло введённый ответ');
      action('cancel');
      action('close');
      assert(!el('#pj-interview') && el('[data-pa="new"]'), 'Отмена не вернула к списку');

      await createProject(projectFromBrief({name: 'Правка ответов', usual: 42, place: 'parish', remark: 'Первый ответ'}));
      await waitFor(() => S.name === 'Правка ответов' && el('.brief-panel')?.textContent.includes('Первый ответ'), 'Не открыт проект для правки');
      const otherData = () => JSON.stringify(S, (key, value) => ['brief', 'updatedAt', 'cur'].includes(key) ? undefined : value);
      const before = otherData();
      click('#brief-edit');
      screen(1);
      assert(!field('name') && el('[name="place"][value="parish"]').checked, 'На первом экране неверные поля или значения');
      choose('place', 'other');
      next(4);
      assert(field('usual').value === '42', 'Число из прежних ответов не загружено');
      write('usual', 75);
      for (const [number, keys] of [[6, ['meals']], [7, []], [8, ['dishware', 'coldOn']], [9, ['d', 'w', 'water', 'sewer', 'vent', 'el', 'gas', 'kw', 'ph']]]) {
        next();
        screen(number);
        assert(keys.every(key => !field(key)), 'В правке есть поле, которого нет в ответах');
      }
      equal(el('[data-interview="next"]').textContent, 'Сохранить ответы', 'Неверная кнопка на последнем экране');
      write('remark', 'Ответ уточнён');
      next();
      await waitFor(() => !el('#pj-screen') && el('.brief-panel')?.textContent.includes('Ответ уточнён'), 'Панель не обновилась');
      equal([S.brief.place, S.brief.usual, S.brief.remark], ['other', 75, 'Ответ уточнён'], 'Правки не сохранены');
      assert(otherData() === before, 'Изменились другие данные проекта');
    });

    await test(6, 'Старые проекты', async () => {
      const old = blankProject('Прежний проект', 62);
      delete old.brief;
      equal(migrate(old).brief, null, 'Старый проект получил ответы');
      await createProject(old);
      assert(S.name === 'Прежний проект' && !el('.brief-panel'), 'На старом проекте появилась панель');
      const garbage = {
        place: 'другой', now: 'home', issues: ['old', false, 'unknown'], target: [], cooks: 2,
        cooksN: 51, usual: '42', peak: 40.5, calc: 'anything', ages: 'adult', days: 'feast',
        menu: ['fish', {}, 'blini'], fasting: 'no', service: 'self', supply: 'week', remark: 'Я'.repeat(510), extra: 1
      };
      const clean = {
        place: '', now: 'home', issues: ['old'], target: '', cooks: '', cooksN: null, usual: null, peak: null,
        calc: 'usual', ages: [], days: 'feast', menu: ['fish', 'blini'], fasting: 'no', service: 'self', supply: 'week', remark: 'Я'.repeat(500)
      };
      equal(normBrief(garbage), clean, 'Мусор остался в ответах');
      equal(normBrief([]), null, 'Список принят как объект ответов');
      const data = projectFromBrief({name: 'Выгрузка ответов', usual: 67, place: 'pilgrim', remark: 'Примечание'});
      const file = projectFile(data);
      validateProjectImport(JSON.parse(file).project);
      const restored = parseProjectText(file);
      assert(!restored.error, restored.error);
      equal(restored.data.brief, data.brief, 'Ответы потерялись при выгрузке и импорте');

      start();
      action('manual');
      assert(el('#pj-new-form') && !el('#pj-interview'), 'Не открылась прежняя форма');
      el('#pj-new-name').value = 'Без расспроса';
      el('#pj-new-people').value = '64';
      click('#pj-new-form [type="submit"]');
      await waitFor(() => S.name === 'Без расспроса' && !el('#pj-screen'), 'Прежняя форма не создала проект');
      assert(S.people === 64 && S.brief === null && !el('.brief-panel'), 'Проект без расспроса открыт с ответами');
    });

    await test(7, 'Ответы в задании', async () => {
      await createProject(projectFromBrief({name: 'Задание с ответами', place: 'school', usual: 42, menu: ['rice', 'veg'], remark: 'Проверить вытяжку & вход'}));
      const pdf = () => REPORT.get('input').build({});
      const report = pdf();
      const heading = report.findIndex(block => block.t === 'h3' && block.text === 'Со слов заказчика');
      assert(heading === 2 && report[1].t === 'kv', 'Раздел ответов стоит не после первой таблицы');
      const table = report[heading + 1];
      assert(table.t === 'kv' && table.cols === 1, 'Нет таблицы ответов PDF');
      const rows = Object.fromEntries(table.rows);
      equal([rows['Что это'], rows['За одной трапезой в обычный день'], rows['Что готовят?'],
        rows['Что ещё важно знать'], rows['Что мешает']],
      ['Воскресная школа', '42', 'Каши и рис, Овощи и салаты', 'Проверить вытяжку & вход', 'не указано'], 'Неверные ответы PDF');
      await createProject(blankProject('Задание без ответов', 42));
      assert(pdf().every(block => block.text !== 'Со слов заказчика'), 'В PDF без расспроса есть раздел ответов');

      await checkInFrame(700);
      await checkInFrame(375);
    });

    return {results};
  }

  function publish(output) {
    const pre = document.createElement('pre');
    pre.id = 'test-results';
    pre.hidden = true;
    pre.textContent = JSON.stringify(output);
    document.body.appendChild(pre);
  }

  if (window.parent !== window) {
    const width = Number(location.hash.split('-').pop());
    let error;
    try {
      checkWidth(width);
    } catch (failure) {
      error = failure.message || String(failure);
    }
    window.parent.postMessage({width, error}, '*');
  } else {
    run().then(publish, error => publish({fatal: error.message || String(error)}));
  }
})();
