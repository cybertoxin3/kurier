// ------------------------------------------------------------ заказы, попытки и купоны
const rewards = (() => {
  const DELIVERY_MINUTES = 10;
  const SHOP_REFRESH_DAYS = 14;
  const COUPON_VALID_DAYS = 14;
  const ATTEMPTS = 3;
  const REFILL_MS = 60 * 60 * 1000;
  const DAY = 24 * 60 * 60 * 1000;
  const SHOP_PERIOD = SHOP_REFRESH_DAYS * DAY;
  const STORAGE_KEY = 'kurier_nevsky_rewards';
  const coupons = [
    { id: 'delivery', cost: 500, title: 'Бесплатная доставка' },
    { id: 'discount10', cost: 700, title: 'Скидка 10% на заказ' },
    { id: 'discount20', cost: 1000, title: 'Скидка 20% на заказ' },
  ];

  const $ = id => document.getElementById(id);
  const set = (id, value) => { $(id).textContent = value; };
  const pad = value => String(value).padStart(2, '0');
  const time = seconds => pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60);
  const couponDate = timestamp => new Date(timestamp).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
  function newOrder(previous) {
    const now = Date.now();
    const id = Math.max(now, previous ? previous.id + 1 : now);
    return { id, endsAt: now + DELIVERY_MINUTES * 60000, lives: ATTEMPTS, coupon: null };
  }
  const defaults = () => ({
    balance: 0, best: 0, order: null, trialLives: ATTEMPTS, freeLives: ATTEMPTS, freeRefillAt: 0, customer: 'regular',
    purchases: [], refreshAt: Date.now() + SHOP_PERIOD, bought: [],
  });
  let data = defaults();
  data.order = newOrder();
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) data = { ...data, ...JSON.parse(saved) };
    else data.best = parseInt(localStorage.getItem('kurier_nevsky_best') || '0', 10) || 0;
  } catch (e) {}

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (e) {}
  }

  let hooks, ready = false, screen = 'menu', previousScreen = 'menu';
  let run = null, result = null;

  const active = (now = Date.now()) => data.order && now < data.order.endsAt;
  const trial = () => !active() && data.customer === 'returning' && data.trialLives > 0;
  const rewardMode = () => (active() && data.order.lives > 0) ? 'order' : trial() ? 'trial' :
    data.freeLives > 0 ? 'free' : null;
  const modeLives = mode => mode === 'order' ? data.order?.lives || 0 : mode === 'trial' ? data.trialLives :
    mode === 'free' ? data.freeLives : 0;
  const refillText = () => 'Попытки закончились. Новые 3 попытки через ' +
    time(Math.max(0, Math.ceil((data.freeRefillAt - Date.now()) / 1000)));
  const unavailable = refillText;

  function refillFree(now = Date.now()) {
    if (data.freeLives >= ATTEMPTS) return false;
    if (!data.freeRefillAt) data.freeRefillAt = now + REFILL_MS;
    if (now < data.freeRefillAt) return false;
    data.freeLives = ATTEMPTS;
    data.freeRefillAt = 0;
    save();
    return true;
  }

  function hearts(id, lives) {
    set(id, '♥'.repeat(lives) + '♡'.repeat(ATTEMPTS - lives));
    $(id).setAttribute('aria-label', 'Осталось попыток: ' + lives + ' из ' + ATTEMPTS);
  }

  function clocks() {
    const now = Date.now();
    const delivery = active(now)
      ? 'Курьер приедет через ' + time(Math.ceil((data.order.endsAt - now) / 1000))
      : data.order ? 'Курьер приехал!' : '';
    if ($('menuDelivery').textContent !== delivery) set('menuDelivery', delivery);
    if ($('hudDelivery').textContent !== delivery) set('hudDelivery', delivery);
    if (!rewardMode()) {
      set('startReason', refillText());
      if (result && result.mode !== 'practice') set('finalReason', refillText());
    }
    $('hudDelivery').hidden = !run || !delivery;
    const minutes = Math.max(0, Math.ceil((data.refreshAt - now) / 60000));
    set('shopRefresh', 'Магазин обновится через ' + Math.floor(minutes / 1440) + ' дн. ' +
      pad(Math.floor(minutes / 60) % 24) + ':' + pad(minutes % 60));
  }

  function refreshShop(now = Date.now()) {
    if (now < data.refreshAt) return false;
    data.refreshAt += (Math.floor((now - data.refreshAt) / SHOP_PERIOD) + 1) * SHOP_PERIOD;
    data.bought = [];
    save();
    return true;
  }

  function render() {
    const mode = rewardMode();
    hearts('menuLives', modeLives(mode));
    hearts('hudLives', run ? modeLives(run.mode) : 0);
    $('hudLives').hidden = !run || run.mode === 'practice';
    $('trialBanner').hidden = data.customer !== 'returning' || data.trialLives === 0;
    $('customerStatus').value = data.customer;
    $('practiceBtn').disabled = !ready;
    $('startBtn').disabled = !mode || !ready;
    $('startReason').hidden = Boolean(mode);
    set('startReason', unavailable());
    set('menuBalance', data.balance);
    set('menuBest', data.best);
    set('best', data.best);

    if (result) {
      const practice = result.mode === 'practice';
      $('finalLives').hidden = practice;
      hearts('finalLives', modeLives(result.mode));
      set('fBalance', data.balance);
      set('fBest', data.best);
      $('againBtn').hidden = !practice && !mode;
      $('againPracticeBtn').hidden = practice || Boolean(mode);
      $('finalReason').hidden = practice || Boolean(mode);
      set('finalReason', refillText());
      $('couponHint').hidden = !coupons.some(coupon => (
        (!data.bought.includes(coupon.id) && data.balance >= coupon.cost) ||
        data.purchases.some(purchase => purchase.id === coupon.id && !purchase.applied && purchase.expiresAt > Date.now())
      ));
    }
    if (screen === 'shop') renderShop();
    clocks();
  }

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function shopNotice(message = '') {
    set('shopNotice', message);
    $('shopNotice').hidden = !message;
  }

  function canApply(purchase) {
    return active() && !data.order.coupon && !purchase.applied &&
      purchase.expiresAt > Date.now() && purchase.orderId !== data.order.id;
  }

  function applyButton(card, purchase) {
    if (!canApply(purchase)) return;
    const button = node('button', 'Применить к заказу');
    button.onclick = () => {
      if (!canApply(purchase)) { render(); return; }
      purchase.applied = true;
      data.order.coupon = purchase.id;
      save();
      shopNotice('Купон применён к заказу');
      render();
    };
    card.append(button);
  }

  function purchaseCoupon(coupon) {
    const canBuy = () => !data.bought.includes(coupon.id) && data.balance >= coupon.cost;
    refreshShop();
    if (!canBuy() || !window.confirm('Купить купон «' + coupon.title + '» за ' + coupon.cost + ' заказов?')) {
      render();
      return;
    }
    const now = Date.now();
    refreshShop(now);
    if (!canBuy()) { render(); return; }
    data.balance -= coupon.cost;
    data.bought.push(coupon.id);
    data.purchases.push({
      id: coupon.id, boughtAt: now, expiresAt: now + COUPON_VALID_DAYS * DAY,
      orderId: active() ? data.order.id : null, applied: false,
    });
    save();
    shopNotice('Купон куплен');
    render();
  }

  function renderShop() {
    set('shopBalance', data.balance);
    $('shopSoldOut').hidden = data.bought.length !== coupons.length;
    const cards = $('couponCards');
    const owned = $('ownedCoupons');
    cards.replaceChildren();
    owned.replaceChildren();
    const latest = new Map(data.purchases.map(purchase => [purchase.id, purchase]));
    for (const coupon of coupons) {
      const card = node('article', '', 'coupon');
      card.append(node('h3', coupon.title));
      if (data.bought.includes(coupon.id)) {
        const purchase = latest.get(coupon.id);
        card.classList.add('owned');
        card.append(node('p', 'Куплен', 'purchased'), node('p', 'до ' + couponDate(purchase.expiresAt)));
        applyButton(card, purchase);
      } else if (data.balance < coupon.cost) {
        card.classList.add('locked');
        const progress = node('progress');
        progress.max = coupon.cost;
        progress.value = data.balance;
        const label = data.balance + ' из ' + coupon.cost + ' заказов';
        progress.setAttribute('aria-label', label);
        card.append(node('p', label), progress);
      } else {
        const button = node('button', 'Купить за ' + coupon.cost + ' заказов');
        button.onclick = () => purchaseCoupon(coupon);
        card.append(button);
      }
      cards.append(card);
    }
    for (const purchase of data.purchases) {
      if (purchase.expiresAt <= Date.now()) continue;
      const coupon = coupons.find(item => item.id === purchase.id);
      const card = node('article', '', 'coupon owned');
      card.append(node('h3', coupon.title), node('p', 'до ' + couponDate(purchase.expiresAt)));
      if (purchase.applied) card.append(node('p', 'Применён'));
      else if (!data.bought.includes(purchase.id) || latest.get(purchase.id) !== purchase) {
        applyButton(card, purchase);
      }
      owned.append(card);
    }
    if (!owned.childElementCount) owned.append(node('p', 'Пока нет купонов', 'hint'));
  }

  function show(next) {
    screen = next;
    for (const id of ['menu', 'over', 'shop']) {
      const visible = id === next;
      $(id).classList.toggle('show', visible);
      if (visible) $(id).scrollTop = 0;
    }
    render();
  }

  function checkDelivery() {
    if (run && run.orderId && (!active() || run.orderId !== data.order.id)) hooks.arrive();
  }

  let lastTick = Date.now();
  function tick() {
    const now = Date.now();
    const delivered = data.order && data.order.endsAt > lastTick && data.order.endsAt <= now;
    const expired = data.purchases.some(item => item.expiresAt > lastTick && item.expiresAt <= now);
    const refreshed = refreshShop(now) | refillFree(now);
    lastTick = now;
    checkDelivery();
    if (delivered || expired || refreshed) render();
    else clocks();
  }

  function begin(practice) {
    if (!ready || run) return false;
    const mode = practice ? 'practice' : rewardMode();
    if (!mode) { render(); return false; }
    run = { mode, orderId: active() ? data.order.id : null, settled: false };
    show('play');
    return true;
  }

  function settle(score, orders) {
    if (!run || run.settled) return;
    run.settled = true;
    if (run.mode === 'order') {
      data.order.lives--;
      data.balance += orders;
    } else if (run.mode === 'trial') {
      data.trialLives--;
      data.balance += orders;
    } else if (run.mode === 'free') {
      data.freeLives--;
      if (data.freeLives <= 0) data.freeRefillAt = Date.now() + REFILL_MS;
      data.balance += orders;
    }
    run.record = score > data.best;
    if (run.record) data.best = score;
    save();
  }

  function finish(score, orders, elapsed, delivered) {
    settle(score, orders);
    result = run;
    run = null;
    set('finalTitle', delivered ? 'Курьер приехал!' : 'Авария!');
    set('fScore', score);
    set('fOrders', orders);
    set('fTime', time(Math.floor(elapsed)));
    $('newRecord').style.display = result.record ? 'block' : 'none';
    show('over');
  }

  function init(callbacks) {
    hooks = callbacks;
    const openShop = () => {
      previousScreen = screen;
      shopNotice();
      refreshShop();
      show('shop');
    };
    $('startBtn').onclick = () => hooks.start(false);
    $('practiceBtn').onclick = $('againPracticeBtn').onclick = () => hooks.start(true);
    $('againBtn').onclick = () => hooks.start(result.mode === 'practice');
    $('shopBtn').onclick = $('finalShopBtn').onclick = openShop;
    $('shopBack').onclick = () => show(previousScreen);
    $('homeBtn').onclick = () => { hooks.menu(); show('menu'); };
    $('customerStatus').onchange = event => {
      data.customer = event.target.value;
      save();
      render();
    };
    const demo = (id, action) => {
      $(id).onclick = () => { $('demo').open = false; action(); save(); render(); };
    };
    demo('demoOrder', () => {
      if (run) hooks.arrive();
      data.order = newOrder(data.order);
    });
    demo('demoArrival', () => {
      if (active()) {
        data.order.endsAt = Date.now();
        if (run) hooks.arrive();
      }
    });
    demo('demoBalance', () => { data.balance += 100; });
    demo('demoShop', () => {
      data.refreshAt = Date.now();
      refreshShop();
      shopNotice();
    });
    demo('demoReset', () => {
      data = defaults();
      run = result = null;
      hooks.menu();
      show('menu');
    });
    refreshShop();
    refillFree();
    save();
    render();
    setInterval(tick, 250);
  }

  return {
    init, begin, settle, finish, checkDelivery,
    loaded: () => { ready = true; set('startBtn', 'Играть'); render(); },
    keyboardStart: () => {
      if (screen === 'menu') hooks.start(false);
      else if (screen === 'over' && !$('againBtn').hidden) $('againBtn').onclick();
    },
  };
})();
