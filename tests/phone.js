(() => {
  const results = [];
  const steps = [1, 2, 5];
  const el = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const visible = element => !!element?.getClientRects().length;
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  function click(selector) {
    if (selector.startsWith('#steps') && visible(el('#nav-open')) && !el('nav.steps').classList.contains('open')) el('#nav-open').click();
    const button = el(selector);
    assert(visible(button), 'Не видна кнопка ' + selector);
    button.click();
  }

  async function test(id, name, check) {
    try {
      await check();
      results.push({id, name, passed: true});
    } catch (error) {
      results.push({id, name, passed: false, note: error.message});
    }
  }

  async function width(px) {
    window.frameElement.width = px;
    await delay(200);
    assert(window.innerWidth === px, 'Ширина фрейма ' + window.innerWidth + ' вместо ' + px);
  }

  function openStep(number) {
    go(0);
    click('#steps [data-step="' + number + '"]');
    assert(step === number, 'Не открылся шаг ' + number);
  }

  function expanded(value) {
    assert(el('.plan-more')?.getAttribute('aria-expanded') === String(value),
      'Неверное состояние «Ещё» на шаге ' + step);
  }

  function buttons() {
    return all('.plan-bar button, .pt-pal-row button')
      .filter(button => !button.matches('.plan-more') && visible(button))
      .map(button => button.getAttribute('aria-label') || button.textContent.trim())
      .sort().join(' | ');
  }

  function checkWidth() {
    const actual = document.documentElement.scrollWidth;
    assert(actual <= window.innerWidth, 'Шаг ' + step + ', ширина страницы ' + actual + ' px');
  }

  async function run() {
    assert(window.innerWidth === 375, 'Начальная ширина фрейма ' + window.innerWidth);
    localStorage.clear();
    // Операции хранилища идут по очереди в единственном тестовом фрейме.
    let storageQueue = Promise.resolve();
    STORE.locked = callback => {
      const next = storageQueue.then(callback);
      storageQueue = next.catch(() => {});
      return next;
    };
    click('[data-pa="example"]');
    for (let i = 0; i < 100 && (!S.pid || el('#pj-screen')); i++) await delay(50);
    assert(S.pid && !el('#pj-screen'), 'Пример не открылся');

    await test(1, 'Высота панелей', () => {
      for (const [touch, edit] of [[false, false], [true, false], [true, true]]) {
        isTouch = () => touch;
        planEdit = edit;
        for (const number of steps) {
          openStep(number);
          expanded(false);
          const height = all('.plan-bar, .pt-pal-row').reduce((sum, panel) => {
            return sum + panel.getBoundingClientRect().height + parseFloat(getComputedStyle(panel).marginBottom);
          }, 0);
          assert(height <= 120, 'Шаг ' + step + ', касания ' + touch + ', правка ' + edit + ', высота ' + height + ' px');
          if (number === 2) {
            const palette = el('.pt-pal');
            const sizes = [...palette.children].map(button => button.getBoundingClientRect());
            assert(palette.scrollWidth > palette.clientWidth, 'Палитра не прокручивается');
            assert(sizes.every(size => size.width >= 44 && size.height >= 44 && size.top === sizes[0].top),
              'Кнопки палитры должны быть в одной строке и размером от 44 × 44 px');
          }
        }
      }
    });

    await test(2, 'Ещё открывает всё', async () => {
      isTouch = () => true;
      planEdit = true;
      for (const number of steps) {
        await width(900);
        openStep(number);
        click('.lay-tgl');
        const wide = buttons();
        await width(375);
        openStep(number);
        expanded(false);
        assert(!visible(el('.lay-menu')) && !visible(el('.zgrp')), 'На шаге ' + step + ' видны дополнительные кнопки');
        click('.plan-more');
        expanded(true);
        render();
        expanded(true);
        click('.lay-tgl');
        assert(buttons() === wide, 'На шаге ' + step + ' набор кнопок отличается от широкого экрана');
        const menu = el('.lay-pop').getBoundingClientRect();
        assert(menu.left >= 0 && menu.right <= innerWidth && el('.lay-pop').scrollWidth <= el('.lay-pop').clientWidth,
          'Меню слоёв выходит за границы окна');
        const labels = el('[data-layer="labels"]').getAttribute('aria-pressed');
        click('[data-layer="labels"]');
        assert(el('[data-layer="labels"]').getAttribute('aria-pressed') !== labels, 'Слой подписей не переключился');
        click('[data-layer="labels"]');
        click('.plan-more');
        expanded(false);
        click('.plan-more');
        click('#steps [data-step="0"]');
        click('#steps [data-step="' + number + '"]');
        expanded(false);
      }
    });

    await test(3, 'Режим добавления', async () => {
      await width(375);
      for (const kind of ['window', 'ob']) {
        openStep(1);
        const selector = '[data-add="' + kind + '"]';
        assert(!visible(el(selector)), 'Кнопка добавления видна до открытия «Ещё»');
        click('.plan-more');
        click(selector);
        click('.plan-more');
        expanded(false);
        assert(addMode === kind && visible(el(selector)) && el(selector).getAttribute('aria-pressed') === 'true',
          'Активная кнопка добавления скрылась');
        click(selector);
        assert(addMode === null && !visible(el(selector)), 'Режим добавления не отменился');
      }
    });

    await test(4, 'Описание шага', async () => {
      await width(375);
      openStep(5);
      const lead = el('.step-head .lead'), button = el('.lead-more');
      const collapsedHeight = lead.clientHeight;
      assert(visible(button) && button.textContent === 'Подробнее' && button.getAttribute('aria-expanded') === 'false'
        && getComputedStyle(lead).webkitLineClamp === '2' && lead.scrollHeight > collapsedHeight, 'Описание не свёрнуто до двух строк');
      click('.lead-more');
      assert(button.textContent === 'Свернуть' && button.getAttribute('aria-expanded') === 'true'
        && lead.clientHeight > collapsedHeight && lead.scrollHeight === lead.clientHeight, 'Описание не раскрылось');
      click('.lead-more');
      assert(lead.clientHeight === collapsedHeight, 'Описание не свернулось повторно');
      await width(900);
      assert(!visible(button) && getComputedStyle(lead).webkitLineClamp === 'none' && getComputedStyle(lead).overflowY === 'visible',
        'На широком экране описание обрезано или видна кнопка');
      await width(375);
      lead.textContent = 'Короткое описание';
      fitLead();
      assert(!visible(button), 'У короткого описания видна кнопка');
    });

    await test(5, 'Нет прокрутки вбок и широкий экран', async () => {
      const actions = {
        1: ['#room-add', '[data-add="door"]', '[data-add="window"]', '[data-add="prot"]', '[data-add="ob"]'],
        2: ['.pt-pal .pt-pb', '.pt-pal .pt-hood'],
        5: ['#auto-lay', '[data-mpick]']
      };
      isTouch = () => true;
      planEdit = true;
      for (const number of steps) {
        await width(375);
        openStep(number);
        checkWidth();
        click('.plan-more');
        checkWidth();
        click('.lay-tgl');
        checkWidth();
        click('.plan-more');
        click('[data-fs-open]');
        assert(visible(el('.plan-fs .zgrp')) && visible(el('.plan-fs .plan-layers')), 'В полноэкранном плане нет масштаба или слоёв');
        click('.plan-fs [data-fs-close]');
        await width(900);
        assert(!visible(el('.plan-more')), 'На широком экране видна кнопка «Ещё»');
        click('.lay-tgl');
        for (const selector of ['.zgrp', '[data-z="fit"]', '[data-pedit]', '[data-fs-open]', '[data-layer="labels"]', ...actions[number]]) {
          assert(visible(el(selector)), 'На широком экране не видна кнопка ' + selector);
        }
        if (el('#gather')) assert(visible(el('#gather')), 'На широком экране скрыта кнопка сбора под зонт');
      }
      openStep(1);
      click('#room-add');
      click('#nr-ok');
      assert(visible(el('#room-arrange')), 'На широком экране скрыта кнопка расстановки помещений');
      await width(375);
      openStep(1);
      assert(!visible(el('#room-arrange')), 'Расстановка помещений видна при закрытом «Ещё»');
      click('.plan-more');
      click('#room-arrange');
      click('#arrange-no');
    });
    return {results};
  }

  run().then(
    output => window.parent.postMessage(output, '*'),
    error => window.parent.postMessage({fatal: error.message}, '*')
  );
})();
