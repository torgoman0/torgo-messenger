/* ==========================================================================
   i18n.js — Arabic / English for TorGo Messenger.
   Arabic is the source language: the app's own strings are written in Arabic
   and this file carries their English. Switching language flips
   <html lang/dir> (ar = rtl, en = ltr) and reloads, so every window is built
   from scratch in the right direction and the right words.

   The choice is saved per user ("tg-lang:<user id>") with a browser-wide
   "tg-lang" fallback, and falls back to the browser language on first visit.
   ========================================================================== */
(function () {
  'use strict';

  var EN = {
    /* ---- window chrome ---- */
    'تسجيل الدخول': 'Sign In',
    'تصغير': 'Minimize',
    'تكبير': 'Maximize',
    'إغلاق': 'Close',
    'ماسنجر': 'Messenger',
    'مساعدة': 'Help',
    'قائمة الأصحاب': 'Buddy List',
    'الحالة': 'Status',
    'غيّر حالتك': 'Change your status',
    'عدّل اسمك وحالتك': 'Edit your name and status',
    'بياناتي': 'My details',
    'طلبات الصداقة': 'Friend requests',
    'اضغط لتحديث الاتصال': 'Click to refresh',
    'متصل': 'Online',
    'الصوت': 'Sound',
    'الصوت شغال': 'Sound is on',
    'اضغط لتقفله': 'Click to mute',
    'الصوت مقفول': 'Sound is off',
    'اضغط تشغله': 'Click to turn on',
    'أوفلاين': 'Offline',
    'إعدادات': 'Settings',
    'اللغة': 'Language',
    'اللغة:': 'Language:',
    'العربية': 'Arabic',
    'إنجليزي': 'English',

    /* ---- sign in ---- */
    'الماسنجر القديم… رجع تاني على الويب': 'The old messenger… back on the web',
    'اسم المستخدم:': 'User name:',
    'كلمة السر:': 'Password:',
    'تفتكرني': 'Remember me',
    'ادخل مخفي': 'Sign in invisible',
    'حالتي': 'My status',
    'متاح': 'Available',
    'مشغول': 'Busy',
    'بعيد': 'Away',
    'مخفي': 'Invisible',
    'دخول': 'Sign In',
    'الاسم اللي يظهر لأصحابك:': 'Name your friends see:',
    'اسم المستخدم (إنجليزي وأرقام و_):': 'User name (letters, digits, _):',
    'كلمة السر (٦ حروف على الأقل):': 'Password (6 characters at least):',
    'كلمة السر مرة تانية:': 'Password again:',
    'اعمل حساب': 'Create account',
    'حساب جديد': 'New account',
    'رجوع للدخول': 'Back to sign in',
    'كلمة السر متخزنة مشفّرة': 'Password stored hashed',
    'اكتب اسم المستخدم وكلمة السر': 'Type your user name and password',
    'بيدخل…': 'Signing in…',
    'مفيش حساب بالاسم ده': 'No account with that name',
    'كلمة السر غلط': 'Wrong password',
    'مش عارف أدخّلك، جرّب تاني': 'Cannot sign you in, try again',
    'مشكلة في الاتصال': 'Connection problem',
    'اكتب اسمك': 'Type your name',
    'اسم المستخدم ٣ حروف إنجليزي على الأقل، من غير مسافات': 'User name: 3+ English letters, no spaces',
    'كلمة السر ٦ حروف على الأقل': 'Password needs 6 characters at least',
    'كلمتين السر مش زي بعض': 'The two passwords do not match',
    'بيتعمل…': 'Creating…',
    'الاسم ده محجوز، جرّب غيره': 'That name is taken, pick another',
    'مش عارف أعمل الحساب': 'Cannot create the account',

    'كلمة السر غلط — جرّب تاني': 'Wrong password — try again',
    'قفلنا الدخول بعد ٥ محاولات غلط — استنى ربع ساعة وجرّب': 'Sign-in is locked after 5 wrong tries — wait 15 minutes',
    'محاولات كتير في وقت قصير — استنى شوية': 'Too many tries in a short time — wait a moment',

    /* ---- buddy list ---- */
    'تسجيل': 'Sign out',
    'تعديل': 'Edit',
    'عرض': 'View',
    'افتح آخر محادثة أو اختار صاحب': 'Open the last chat or pick a friend',
    'الرسائل': 'Messages',
    'أضف صاحب باسم المستخدم': 'Add a friend by user name',
    'عن البرنامج': 'About',
    'قايمة الأصحاب': 'Buddy list',
    'مفيش حد هنا لسه': 'Nobody here yet',
    'الأصحاب (متاح)': 'Friends (online)',
    'الأصحاب (أوفلاين)': 'Friends (offline)',
    'صاحب': 'friend',
    'الحساب ده مش موجود': 'That account does not exist',
    'مفيش أصحاب عندك لسه — اضغط «إضافة»': 'No friends yet — press Add',
    'بيظهر كل الأصحاب دلوقتي': 'All friends are shown now',
    'الأوفلاين مستخبي': 'Offline friends are hidden',
    'الصوت اتقفل': 'Sound is off',
    'النت واقف — بحاول': 'No connection — retrying',
    'انتهت الجلسة — ادخل تاني': 'Session ended — sign in again',
    'الحالة مش اتظبطت': 'Could not change the status',
    'اختار حالتك:': 'Pick your status:',
    'حالتك بقت': 'Your status is now',
    'مش عارف أغير الحالة': 'Could not change the status',
    'الحالة مش اتغيرت': 'The status did not change',

    /* ---- IM window ---- */
    'تغيير': 'Change',
    'صورة العرض': 'display image',
    'الإيموشنز': 'Emoticons',
    'آخر رسالة وصلت': 'Last message received on',
    'الساعة': 'at',
    'محادثة': 'Conversation',
    'إجراءات': 'Actions',
    'ابحث في الويب': 'Search the web',
    'اتصال': 'Call',
    'خيارات الاتصال': 'Call options',
    'إضافات': 'Plug-ins',
    'ويب كام': 'Webcam',
    'ألعاب': 'Games',
    'إرسال ملف': 'Send File',
    'صور': 'Photos',
    'أدوات تانية': 'More tools',
    'إضافة': 'Add',
    'تجاهل': 'Ignore',
    'بياناته': 'Profile',
    'عريض': 'Bold',
    'مائل': 'Italic',
    'حجب المستخدم': 'Block user',
    'اكتب رسالتك… (Enter يبعت)': 'Type your message… (Enter sends)',
    'إرسال': 'Send',
    'تغيير صورة العرض': 'Change display image',
    'لسه مش متاح — جاي قريب': 'Not available yet — coming soon',
    'لسه مش متاح في النسخة الويب — جاي قريب': 'Not available in the web version yet — coming soon',
    'ده صاحبك بالفعل — مش محتاج تضيفه': 'This is already your friend — no need to add',
    'انتوا أصحاب — مش محتاج تتجاهله': 'You are friends — no need to ignore',
    'ده صاحبك بالفعل': 'Already your friend',
    'مش محتاج تتجاهله': 'No need to ignore',
    'بيانات': 'Profile of',
    'حالته دلوقتي:': 'Status now:',
    'رسالته:': 'Status message:',
    'البحث في الويب لسه مش متاح': 'Web search is not available yet',
    'الوقت ظاهر جنب كل رسالة': 'Timestamps are shown on every message',
    'الوقت بيظهر لما تقف على الرسالة': 'Timestamps show when you hover a message',
    'بيشوفوك offline ومش هيعرفوا انك متاح.': 'they see you offline and will not know you are around.',
    'لسه مفيش كلام بينكم — ابدأ انت': 'Nothing said yet — you start',
    'أنا': 'Me',
    'صاحبك': 'your friend',
    'أنت بعتّ Buzz!': 'You sent a Buzz!',
    'بعتلك Buzz!': 'sent you a Buzz!',
    'الرسالة مش اتبعتت': 'The message was not sent',
    'النص رجع في الخانة': 'Your text is back in the box',

    'ابعت صورة': 'Send a photo',
    'ابعت ملف': 'Send a file',
    'غيّر صورة العرض': 'Change your display picture',
    'صورة العرض اتغيرت': 'Your display picture changed',
    'خيارات صورة العرض': 'Display picture options',
    'اختار صورة من المربع اللي جنبها': 'Pick a picture from the box beside it',
    'الحد الأقصى ٣ ميجا': 'The limit is 3 MB',
    'النوع ده مش مسموح': 'That file type is not allowed',
    'مش عارف أرفع الملف': 'Could not upload the file',
    'بعّد شوية وكمان جرّب': 'Too many uploads, try again later',
    'الملف فاضي': 'The file is empty',
    'الملف مش موجود': 'The file is gone',
    '(الملف مش موجود)': '(the file is gone)',
    'استنى شوية': 'Slow down a moment',

    'اختار لعبة:': 'Pick a game:',
    'XO — تلاتة في صف': 'XO — three in a row',
    'شطرنج — جاي قريب': 'Chess — coming soon',
    'دورك': 'Your turn',
    'مستني صاحبك': 'Waiting for your friend',
    'كسبت!': 'You win!',
    'خسرت': 'You lost',
    'تعادل': 'Draw',
    ' بدأ لعبة XO': ' started a game of XO',

    'دعاك': 'You were invited by',
    'اعمل حسابك وهتلاقي طلب صداقة منه مستنيك': 'create your account and their friend request will be waiting',
    'لينك الدعوة بتاعك:': 'Your invite link:',
    'انسخ': 'Copy',
    'اتنسخ': 'Copied',
    'أي حد يدخل من اللينك ده ويعمل حساب، بيبعتلك طلب صداقة لوحده.': 'Anyone who signs up through this link sends you a friend request automatically.',
    'اللي دخلوا من لينكك:': 'People who joined through your link:',
    'مفيش حد دخل من لينكك لسه': 'Nobody has joined through your link yet',
    'صاحب بالفعل': 'friend already',
    'طلب صداقة مبعوت': 'friend request pending',
    'لسه مش صاحب': 'not a friend yet',
    'مش عارف أجيب القايمة': 'Could not load the list',

    /* ---- friend requests ---- */
    'ده اسمك انت': 'That is your own name',
    'انتوا أصحاب بالفعل': 'You are already friends',
    'الطلب مبعوت قبل كده ومستني موافقته': 'Request already sent and waiting',
    'هو بعتلك طلب — افتح «طلبات الصداقة» ووافق عليه': 'They asked you — open Friend requests and accept',
    'مش عارف أبعت الطلب': 'Could not send the request',
    'مستني موافقته': 'waiting for their answer',
    'الناس اللي عايزة تضيفك:': 'People who want to add you:',
    'مفيش طلبات جديدة.': 'No new requests.',
    'موافقة': 'Accept',
    'رفض': 'Decline',
    'الموافقة مش تمت': 'Could not accept',
    'بقيتوا أصحاب': 'You are friends now',
    'الرفض مش تم': 'Could not decline',
    'الطلب اترفض': 'Request declined',
    'اختار مين تحادثه:': 'Pick who to talk to:',
    'إضافة صاحب': 'Add a friend',
    'اكتب اسم المستخدم بتاع صاحبك (زي ahmed):': "Type your friend's user name (like ahmed):",
    'ابعت الطلب': 'Send request',
    'اكتب اسم المستخدم': 'Type the user name',

    /* ---- profile ---- */
    'تعديل بياناتي': 'Edit my details',
    'حالة مكتوبة (اختياري):': 'Status message (optional):',
    'إلغاء': 'Cancel',
    'حفظ': 'Save',
    'اكتب الاسم': 'Type the name',
    'مش عارف أحفظ': 'Could not save',
    'اتحفظ': 'Saved',
    'مش عارف أجيب البيانات': 'Could not load your details',
    'من غير حالة مكتوبة': 'no status message',

    /* ---- about ---- */
    'أصحاب': 'Friends',
    'طلبات جاية': 'Requests in',
    'طلبات مبعوتة': 'Requests out',
    'على البرنامج من': 'using the app since',
    'الدخول:': 'Signing in:',
    'باسم المستخدم وكلمة السر. لو جديد اعمل «حساب جديد».': 'with your user name and password. New here? Press New account.',
    'الأصحاب:': 'Friends:',
    'اضغط «إضافة» واكتب اسم المستخدم': 'press Add and type the user name',
    'الطلب بيوصله وهو يوافق، وبعدها بيظهر في قايمتك.': 'They accept the request, then they appear in your list.',
    'الشات:': 'Chat:',
    'دوس على اسم أي صاحب. Enter بيبعت، وShift': 'Click any friend. Enter sends, Shift',
    'بينزل سطر.': 'starts a new line.',
    'زرار في نافذة الشات': 'button in the chat window',
    'بيهزّ نافذة صاحبك.': 'shakes your friend\u2019s window.',
    'الحالة:': 'Status:',
    'مخفي من صف «الحالة» تحت.': 'pick Invisible from the Status row at the bottom.',
    'رسايل وانت أوفلاين:': 'Messages while offline:',
    'بتوصل أول ما تفتح البرنامج.': 'arrive as soon as you open the app.',
    'تمام': 'OK',
    'نسخة 1.2': 'version 1.2',
    'شات ويب بشكل الماسنجر القديم: قايمة أصحاب بحالات، نوافذ محادثة، Buzz، وأصوات.':
      'A web chat in the shape of the old messenger: buddy list with statuses, chat windows, Buzz and sounds.',
    'بيفتح من أي جهاز من المتصفح، والبيانات على قاعدة بيانات.':
      'Opens from any device in a browser, and the data lives in a database.',
    'الأيقونات والوجوه والأصوات كلها من صنعنا.': 'Every icon, face and sound is our own.'
  };

  var KEY = 'tg-lang';
  var SKEY = 'torgo-sess-v1';

  function uid() {
    try {
      var raw = localStorage.getItem(SKEY) || sessionStorage.getItem(SKEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      return s && s.user && s.user.id ? s.user.id : null;
    } catch (e) { return null; }
  }

  function stored() {
    var u = uid();
    try {
      return (u && localStorage.getItem(KEY + ':' + u)) || localStorage.getItem(KEY) || null;
    } catch (e) { return null; }
  }

  function initial() {
    var s = stored();
    if (s === 'ar' || s === 'en') return s;
    var nav = (navigator.language || 'ar').toLowerCase();
    return nav.indexOf('ar') === 0 ? 'ar' : 'en';
  }

  var lang = initial();

  function t(s) {
    if (lang !== 'en' || !s) return s;
    return EN[s] || s;
  }

  /* Text nodes and tooltips the app builds in Arabic get their English here.
     User content is never touched: messages, buddy names and inputs are skipped. */
  var SKIP = '.im-transcript, .im-input, .buddy, textarea, [data-no-i18n]';

  function translateNode(node) {
    var parent = node.parentElement;
    if (!parent || !node.nodeValue) return;
    if (parent.closest(SKIP)) return;
    var raw = node.nodeValue;
    var key = raw.trim();
    if (!key || !EN[key]) return;
    node.nodeValue = raw.replace(key, EN[key]);
  }

  function apply(root) {
    if (lang !== 'en') return;
    root = root || document.body;
    if (!root) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var batch = [], n;
    while ((n = walker.nextNode())) batch.push(n);
    batch.forEach(translateNode);
    var attrs = ['title', 'placeholder', 'aria-label'];
    root.querySelectorAll('[title],[placeholder],[aria-label]').forEach(function (el) {
      if (el.closest('.im-transcript, .buddy, [data-no-i18n]')) return;
      attrs.forEach(function (a) {
        var v = el.getAttribute(a);
        if (!v) return;
        var k = v.trim();
        if (EN[k]) el.setAttribute(a, EN[k]);
      });
    });
  }

  function setLang(next, reload) {
    lang = (next === 'en') ? 'en' : 'ar';
    try {
      localStorage.setItem(KEY, lang);
      var u = uid();
      if (u) localStorage.setItem(KEY + ':' + u, lang);
    } catch (e) {}
    document.documentElement.lang = lang;
    document.documentElement.dir = (lang === 'ar') ? 'rtl' : 'ltr';
    if (reload !== false) location.reload();
  }

  /* ---- voice and video calls ---- */
  Object.assign(EN, {
    'مكالمة صوت': 'Voice call',
    'مكالمة فيديو': 'Video call',
    'مكالمة جاية': 'Incoming call',
    'خيارات الاتصال': 'Call options',
    'اتصل بـ': 'Call',
    'كتم الصوت': 'Mute',
    'شغّل الصوت': 'Unmute',
    'الكاميرا': 'Camera',
    'شغّل الكاميرا': 'Camera on',
    'اقفل': 'Hang up',
    'قبول': 'Accept',
    'رفض': 'Decline',
    'تمام': 'OK',
    'المكالمة': 'Call',
    'بندق عليه…': 'Calling…',
    'بنجهز الخط…': 'Connecting…',
    'متصل — المكالمة شغالة': 'Connected — the call is live',
    'الخط واقع… بحاول أرجع': 'The line dropped… trying to get it back',
    'المكالمة اتقفلت': 'The call ended',
    'مردش على المكالمة': 'No answer',
    'مشغول في مكالمة تانية': 'They are on another call',
    'مش عارف أبدأ المكالمة': 'Could not start the call',
    'مش عارف أرد على المكالمة': 'Could not answer the call',
    'محتاج إذن المايك والكاميرا من المتصفح عشان المكالمة تشتغل': 'The browser needs permission to use your mic and camera',
    'مفيش مايك أو كاميرا متوصلة': 'No microphone or camera found',
    'مش عارف أفتح المايك': 'Could not open the microphone',
    'المتصفح ده مش بيدعم المكالمات': 'This browser does not support calls',
    'فيه مكالمة شغالة بالفعل': 'A call is already running',
    'مش متاح دلوقتي — المكالمة محتاجة يكون فاتح الماسنجر': 'Not available right now — they need the messenger open',
    'المكالمة دي صوت بس': 'This is a voice call',
    'المكالمة سقطت — محدش رد': 'The call ended — no answer',
    'حد': 'Someone',
    'بيتصل بيك بمكالمة فيديو': 'is video calling you',
    'بيتصل بيك بمكالمة صوت': 'is voice calling you',
    'الشبكة منعت المكالمة تعدي — الاتصال المباشر بينك وبينه مقفول. جرّب شبكة تانية، أو استنى لما نضيف سيرفر وسيط.': 'The network blocked this call. The direct connection between you two could not be made. Try another network, or wait until we add a relay server.'
  });

  window.TG = { t: t, apply: apply, setLang: setLang, lang: function () { return lang; } };
  window.T = t;

  document.documentElement.lang = lang;
  document.documentElement.dir = (lang === 'ar') ? 'rtl' : 'ltr';

  function boot() {
    apply();
    if (lang !== 'en') return;
    /* Anything the app draws later (a new chat window, a dialog, a toast)
       is translated as it lands. English text never matches an Arabic key,
       so a second pass is a no-op and this cannot loop. */
    var pending = null;
    var obs = new MutationObserver(function () {
      if (pending) return;
      pending = setTimeout(function () { pending = null; apply(); }, 40);
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
