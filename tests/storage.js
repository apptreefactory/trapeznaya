(() => {
  const results = [];
  const day = 86400000;
  const select = selector => document.querySelector(selector);
  const reminder = () => select('#store-bar #pj-copy-later');
  const meta = () => STORE.meta(S.pid);
  const date = time => new Date(time).toISOString();

  function assert(condition, message) {
    if (!condition) throw new Error(message);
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
    // Очередь заменяет Web Locks в одной вкладке с виртуальными часами Edge.
    let queue = Promise.resolve();
    STORE.locked = callback => {
      const next = queue.then(callback);
      queue = next.catch(() => {});
      return next;
    };

    await test(1, 'Запрос постоянного хранилища и три состояния', async () => {
      let active = false;
      let calls = 0;
      const setStorage = storage => Object.defineProperty(navigator, 'storage', {configurable: true, value: storage});
      const status = () => select('#pj-persistence');
      Object.defineProperty(navigator, 'userActivation', {configurable: true, get: () => ({hasBeenActive: active})});
      setStorage({persist: async () => { calls++; return true; }});
      try {
        await createProject(blankProject('Проверка хранилища', 40));
        assert(S.pid && calls === 0, 'Запрос сделан до действия пользователя');
        openProjects();
        assert(status().hidden && !status().textContent, 'Показан результат до запроса');
        closeProjects();

        active = true;
        await Promise.all([save(), save()]);
        assert(calls === 1, 'Ожидался один вызов при двух сохранениях');
        openProjects();
        assert(!status().hidden && status().textContent === 'Браузер не удалит проекты сам', 'Нет строки о разрешении');

        const variants = [
          [{persist: async () => { calls++; return false; }}, 'Браузер может удалить проекты при нехватке места — скачивайте копии'],
          [{persist: async () => { calls++; throw new Error('отказ'); }}, ''],
          [{}, '']
        ];
        for (const [storage, expected] of variants) {
          // Каждый вариант начинается с состояния новой вкладки.
          persistRequested = false;
          persistentStorage = null;
          setStorage(storage);
          await save();
          assert(status().textContent === expected && status().hidden === !expected, 'Неверная строка о хранилище');
        }
        assert(calls === 3, 'Неверное число вызовов при отказе и ошибке');
      } finally {
        delete navigator.userActivation;
        delete navigator.storage;
        closeProjects();
      }
    });

    await test(2, 'Неделя с создания или выгрузки', async () => {
      const stamp = Date.parse(S.createdAt);
      const now = Date.now;
      try {
        Date.now = () => stamp + 8 * day;
        await save();
        assert(!staleCopy(meta()) && !reminder(), 'Сохранение без правок вызвало напоминание');
        openProjects();
        assert(select('[data-card="' + S.pid + '"]').textContent.includes('копия файлом не сохранялась'), 'На карточке нет сведений о копии');
        closeProjects();

        S.name += ' с изменением';
        commit();
        await saveQueue;
        Date.now = () => stamp + 7 * day;
        updStoreBar();
        assert(!staleCopy(meta()) && !reminder(), 'Напоминание видно ровно через неделю');
        Date.now = () => stamp + 7 * day + 1;
        updStoreBar();
        assert(staleCopy(meta()) && reminder(), 'Напоминание не появилось через неделю с создания');

        const exportedAt = date(stamp + day);
        await STORE.mark(S.pid, {exportedAt, copyChangedAt: exportedAt, copyChanges: 0});
        Date.now = () => stamp + 8 * day + 1;
        updStoreBar();
        assert(!staleCopy(meta()) && !reminder(), 'Есть напоминание без изменений после выгрузки');
        await STORE.mark(S.pid, {copyChangedAt: date(stamp + 2 * day)});
        Date.now = () => stamp + 8 * day;
        updStoreBar();
        assert(!reminder(), 'Неделя посчитана от создания вместо выгрузки');
        Date.now = () => stamp + 8 * day + 1;
        updStoreBar();
        assert(staleCopy(meta()) && reminder(), 'Нет напоминания после недели с выгрузки');
      } finally {
        Date.now = now;
        await STORE.mark(S.pid, {exportedAt: new Date().toISOString(), copyChanges: 0});
        updStoreBar();
      }
    });

    await test(3, 'Тридцать изменений и сброс после скачивания', async () => {
      const originalDownload = downloadProjectInBrowser;
      let downloads = 0;
      downloadProjectInBrowser = () => { downloads++; };
      try {
        for (let i = 0; i < 29; i++) {
          S.name = 'Изменение ' + i;
          commit();
        }
        commit();
        await saveQueue;
        assert(meta().copyChanges === 29 && !reminder(), 'Ожидалось 29 изменений без напоминания');
        S.name = 'Изменение 30';
        commit();
        await saveQueue;
        assert(meta().copyChanges === 30 && staleCopy(meta()) && reminder(), 'Нет напоминания после 30 изменений');
        const button = select('#store-bar [data-proj="download"]');
        assert(button?.textContent === 'Скачать копию', 'Нет кнопки скачивания копии');
        button.click();
        S.name = 'Изменение после выгрузки';
        commit();
        await saveQueue;
        assert(downloads === 1 && meta().copyChanges === 1 && !reminder(), 'После сброса должно остаться только изменение после выгрузки');
        openProjects();
        const card = select('[data-card="' + S.pid + '"]');
        assert(card.textContent.includes('копия от ' + fmtDT(meta().exportedAt)), 'На карточке нет даты копии');
      } finally {
        downloadProjectInBrowser = originalDownload;
        closeProjects();
      }
    });

    await test(4, 'Отложить на сутки для одного проекта', async () => {
      const id = S.pid, stamp = Date.now(), now = Date.now, previous = saveInfo;
      const key = 'trapeznaya:copy-later:' + id;
      try {
        await STORE.mark(id, {copyChanges: 30});
        Date.now = () => stamp;
        saveInfo = {...saveInfo, ok: false, err: 'quota'};
        updStoreBar();
        const bar = select('#store-bar');
        assert(bar.firstElementChild.getAttribute('role') === 'alert' && reminder(), 'Ошибка должна стоять перед напоминанием');
        assert(reminder().textContent === 'Позже', 'Нет кнопки «Позже»');
        reminder().click();
        assert(!reminder() && bar.firstElementChild.getAttribute('role') === 'alert', 'Скрылась ошибка или осталась плашка');
        assert(localStorage.getItem(key) === String(stamp + day), 'Отсрочка не сохранена для проекта');

        saveInfo = previous;
        await createProject(blankProject('Другой проект', 40));
        const otherId = S.pid;
        assert(otherId !== id, 'Другой проект не открылся');
        await STORE.mark(otherId, {copyChanges: 30});
        updStoreBar();
        assert(reminder(), 'Отсрочка перешла на другой проект');
        await openProjectId(id);
        Date.now = () => stamp + day - 1;
        updStoreBar();
        assert(!reminder(), 'Плашка вернулась раньше суток');
        Date.now = () => stamp + day;
        updStoreBar();
        assert(reminder(), 'Плашка не вернулась через сутки');
      } finally {
        Date.now = now;
        saveInfo = previous;
        localStorage.removeItem(key);
        updStoreBar();
      }
    });

    await test(5, 'Занятое место и предупреждение от 80 %', () => {
      localStorage.clear();
      const key = 'trapeznaya:test';
      const legacy = 'trapeznaya-v1';
      localStorage.setItem(legacy, 'Я🙂');
      localStorage.setItem('другой-ключ', 'Я'.repeat(51000));
      const overhead = key.length + legacy.length + 'Я🙂'.length;
      localStorage.setItem(key, 'Я'.repeat(3950000 - overhead));
      openProjects();
      const screen = select('#pj-screen');
      assert(storageUsed() === 7900000 && screen.textContent.includes('Занято 7,9 из 10 МБ'), 'Неверный объём ниже порога');
      assert(!screen.querySelector('.bad'), 'Предупреждение появилось раньше порога');
      localStorage.setItem(key, 'Я'.repeat(4000000 - overhead));
      renderProjects();
      assert(storageUsed() === 8000000 && screen.textContent.includes('Занято 8 из 10 МБ'), 'Неверный объём на пороге');
      assert(screen.querySelector('.bad')?.textContent === 'Место почти закончилось. Скачайте копии и удалите ненужные проекты', 'Нет предупреждения на пороге 80 %');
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

  run().then(publish, error => publish({fatal: error.message || String(error)}));
})();
