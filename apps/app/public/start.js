/*
 * YuhShi in a browser that can't run it (NOTICE 118). Written so that very old browsers understand it, and it asks and
 * sends nothing. It says so only when YuhShi really didn't open: something in it failed, or the page has been empty for
 * long. When YuhShi opens after all, this goes. The words are the language packs' (apps/app/test/start.test.ts).
 */
(function () {
  var WORDS = {
    "en": {
      "cant": "YuhShi can’t open in this browser",
      "cantWhy": "The browser is too old, or leaves out something YuhShi needs. Your account is fine.",
      "update": "Update this browser, or open app.yuhshi.com in Chrome, Edge, Firefox or Safari.",
      "mini": "Opera Mini: open its menu, change the data savings from Extreme to High, and load the page again.",
      "slow": "YuhShi isn’t open yet",
      "slowWhy": "Your line may be slow. YuhShi opens by itself when it is ready.",
      "again": "Try again",
      "public": "Pages that work in any browser",
      "basic": "YuhShi on a basic phone",
      "help": "YuhSupport"
    },
    "ar": {
      "cant": "لا يمكن فتح YuhShi في هذا المتصفح",
      "cantWhy": "المتصفح قديم جدًا، أو ينقصه شيء يحتاجه YuhShi. حسابك بخير.",
      "update": "حدّث هذا المتصفح، أو افتح app.yuhshi.com في Chrome أو Edge أو Firefox أو Safari.",
      "mini": "Opera Mini: افتح قائمته، وغيّر توفير البيانات من Extreme إلى High، ثم حمّل الصفحة من جديد.",
      "slow": "لم يُفتح YuhShi بعد",
      "slowWhy": "قد يكون اتصالك بطيئًا. يُفتح YuhShi من تلقاء نفسه عندما يصبح جاهزًا.",
      "again": "حاول مرة أخرى",
      "public": "صفحات تعمل في أي متصفح",
      "basic": "YuhShi على هاتف بسيط",
      "help": "YuhSupport"
    }
  };
  /* Which way it is read, and its folder on yuhshi.com while the site is in that language. */
  var ABOUT = { "en": { "dir": "ltr", "at": "" }, "ar": { "dir": "rtl", "at": "" } };
  var root = document.getElementById('root');
  var box = null, shown = '', broke = false, waited = 0, timer;
  var mini = Object.prototype.toString.call(window.operamini) === '[object OperaMini]';
  function lang() {
    var l = '';
    try { l = window.localStorage.getItem('yuh_lang') || ''; } catch (e) { /* no storage here */ }
    l = String(l || navigator.language || navigator.userLanguage || 'en').replace(/"/g, '').toLowerCase().split('-')[0];
    return WORDS.hasOwnProperty(l) ? l : 'en';
  }
  function add(to, tag, words, href) {
    var x = document.createElement(tag);
    x.appendChild(document.createTextNode(words));
    if (href) x.setAttribute('href', href);
    to.appendChild(x);
    return x;
  }
  function show(why) {
    if (shown === why) return;
    away();
    shown = why;
    var l = lang(), w = WORDS[l], cant = why === 'cant';
    box = document.createElement('div');
    box.id = 'start';
    box.setAttribute('role', 'alert');
    box.setAttribute('lang', l);
    box.setAttribute('dir', ABOUT[l].dir);
    add(box, 'h1', cant ? w.cant : w.slow);
    add(box, 'p', cant ? w.cantWhy : w.slowWhy);
    if (cant) add(box, 'p', mini ? w.mini : w.update);
    add(box, 'button', w.again).onclick = function () { window.location.reload(); };
    add(add(box, 'p', ''), 'a', w['public'], 'https://yuhshi.com' + ABOUT[l].at);
    add(add(box, 'p', ''), 'a', w.basic, 'https://yuhshi.com' + ABOUT[l].at + '/basic-phones');
    add(add(box, 'p', ''), 'a', w.help, 'https://yuhshi.com' + ABOUT[l].at + '/support');
    document.body.insertBefore(box, root);
  }
  function away() {
    if (box && box.parentNode) box.parentNode.removeChild(box);
    box = null;
    shown = '';
  }
  window.onerror = function (words, file) {
    if (/_expo\//.test(String(file))) broke = true;
    return false;
  };
  function look() {
    if (root.firstChild) {
      clearInterval(timer);
      window.onerror = null;
      away();
      return;
    }
    waited += 1;
    if (mini || broke) show('cant');
    else if (waited >= 20) show('slow');
  }
  timer = setInterval(look, 1000);
})();
