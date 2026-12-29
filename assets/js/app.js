/* digitalxsh | دیجیتال ایکسش — app.js : i18n (FA/EN/AR) + animations */
(function () {
  'use strict';

  var BOT_URL = 'https://t.me/digitalxshagent';

  /* ---------- Translations ---------- */
  var T = {
    fa: {
      dir: 'rtl', lang: 'fa', title: 'digitalxsh | دیجیتال ایکسش — پریمیوم، استارز و گرام ارزان',
      brand_sub: 'دیجیتال ایکسش', nav_services: 'خدمات', nav_prices: 'قیمت‌ها', nav_why: 'چرا ما؟', nav_how: 'نحوه خرید', nav_faq: 'سوالات متداول', nav_buy: 'خرید از ربات',
      hero_badge: 'ارزان‌ترین قیمت • تحویل فوری • پشتیبانی ۲۴/۷', hero_title_1: 'گران نخرید،', hero_title_2: 'ارزان بخرید',
      hero_sub: 'پریمیوم، استارز و گرام تلگرام را با بهترین قیمت بازار، سریع و امن از طریق ربات ما تهیه کنید. بدون واسطه، بدون دردسر.',
      hero_cta1: 'خرید از طریق ربات ما', hero_cta2: 'مشاهده خدمات', hero_bot_label: 'ربات تلگرام:',
      trust1: 'مشتری راضی', trust2: 'تحویل در چند دقیقه', trust3: 'پرداخت امن',
      fc_premium: 'پریمیوم تلگرام', fc_stars: 'استارز تلگرام', fc_gram: 'گرام تلگرام', fc_from: 'از', fc_hot: 'پرفروش', fc_cheap: 'ارزان',
      stat1: 'مشتری فعال', stat2: 'سفارش موفق', stat3: 'رضایت مشتری', stat4: 'پشتیبانی',
      services_tag: 'خدمات ما', services_title: 'معرفی خدمات', services_sub: 'سه خدمت اصلی، یک هدف: بهترین قیمت با بالاترین کیفیت.',
      premium_fa: 'پریمیوم تلگرام', premium_desc: 'اشتراک پریمیوم تلگرام با تمام امکانات: دانلود سریع‌تر، آپلود ۴ گیگابایتی، استیکر و ایموجی اختصاصی، پیام صوتی به متن و…',
      premium_f1: '۳، ۶ و ۱۲ ماهه', premium_f2: 'فعال‌سازی فوری روی آیدی شما', premium_f3: 'بدون نیاز به شماره خارجی',
      stars_fa: 'استارز تلگرام', stars_desc: 'استارز تلگرام برای خرید از ربات‌ها، حمایت از کانال‌ها و استفاده در سرویس‌های تلگرامی. شارژ مستقیم و سریع روی آیدی شما.',
      stars_f1: 'از ۵۰ تا ۱۰٬۰۰۰ استارز', stars_f2: 'شارژ در چند دقیقه', stars_f3: 'مناسب هدیه و حمایت',
      gram_fa: 'گرام تلگرام', gram_desc: 'گرام تلگرام (TON) برای تراکنش‌ها و پرداخت‌های درون‌تلگرامی. خرید ارزان و انتقال سریع و امن.',
      gram_f1: 'مقادیر مختلف، دلخواه شما', gram_f2: 'انتقال سریع و امن', gram_f3: 'قیمت رقابتی و ارزان',
      featured: 'پرفروش‌ترین', from: 'شروع قیمت از', buy_now: 'خرید کنید',
      prices_tag: 'قیمت‌ها', prices_title: 'گران نخرید، ارزان بخرید', prices_sub: 'قیمت دقیق و به‌روز را در ربات ما ببینید — همیشه ارزان‌تر از همه‌جا.',
      tab_premium: '💎 پریمیوم', tab_stars: '⭐ استارز', tab_gram: '💰 گرام',
      p_p1: 'پریمیوم ۳ ماهه', p_p1s: 'شروع سریع و اقتصادی', p_p2: 'پریمیوم ۶ ماهه', p_p2s: 'انتخاب هوشمندانه', p_p3: 'پریمیوم ۱۲ ماهه', p_p3s: 'بهترین ارزش خرید 🔥',
      p_s1s: 'شروع آسان', p_s2s: 'محبوب', p_s3s: 'برای حمایت جدی', p_s4s: 'عمده و ارزان‌تر 🔥',
      p_g1s: 'تست و شروع', p_g2s: 'انتخاب رایج', p_g3s: 'ارزان‌تر و سریع‌تر 🔥', order: 'سفارش',
      price_note: '💡 قیمت‌ها متغیرند؛ برای قیمت لحظه‌ای و تخفیف‌ها حتماً ربات را چک کنید.',
      why_tag: 'چرا digitalxsh؟', why_title: 'چرا ما؟',
      why1_t: 'ارزان‌ترین قیمت', why1_d: 'بدون واسطه و با قیمت رقابتی — واقعاً ارزان بخرید، نه فقط در حرف.',
      why2_t: 'تحویل فوری', why2_d: 'سفارش شما در چند دقیقه پس از پرداخت فعال می‌شود.',
      why3_t: 'امن و مطمئن', why3_d: 'خرید فقط از طریق ربات رسمی ما؛ بدون نیاز به اطلاعات حساس.',
      why4_t: 'پشتیبانی ۲۴/۷', why4_d: 'در هر ساعت از شبانه‌روز کنار شما هستیم.',
      how_tag: 'نحوه خرید', how_title: 'در ۳ قدم ساده',
      step1_t: 'وارد ربات شوید', step1_d: 'روی دکمهٔ خرید بزنید و ربات @digitalxshagent را باز کنید.',
      step2_t: 'خدمت را انتخاب کنید', step2_d: 'پریمیوم، استارز یا گرام — مقدار دلخواه را انتخاب کنید.',
      step3_t: 'پرداخت و تحویل', step3_d: 'پرداخت کنید و در چند دقیقه خدمت‌تان فعال می‌شود. تمام!',
      how_cta: 'شروع خرید از ربات',
      faq_tag: 'سوالات متداول', faq_title: 'سوالات پرتکرار',
      faq1_q: 'چطور خرید کنم؟', faq1_a: 'کافی است وارد ربات @digitalxshagent شوید، خدمت موردنظر را انتخاب کنید و پرداخت را انجام دهید. تحویل در چند دقیقه انجام می‌شود.',
      faq2_q: 'آیا قیمت‌ها واقعاً ارزان است؟', faq2_a: 'بله؛ ما بدون واسطه کار می‌کنیم و هدف‌مان ارزان‌ترین قیمت بازار است. قیمت لحظه‌ای را در ربات ببینید.',
      faq3_q: 'تحویل چقدر طول می‌کشد؟', faq3_a: 'معمولاً در چند دقیقه پس از پرداخت. در ساعات شلوغ ممکن است کمی بیشتر طول بکشد.',
      faq4_q: 'برای خرید به چه چیزی نیاز دارم؟', faq4_a: 'فقط آیدی تلگرام‌تان. نیازی به شماره خارجی یا اطلاعات حساس نیست.',
      faq5_q: 'پشتیبانی چطور است؟', faq5_a: 'از طریق همان ربات @digitalxshagent به‌صورت ۲۴/۷ پاسخ‌گوی شما هستیم.',
      cta_title: 'آماده‌ای ارزان بخرید؟ 🚀', cta_sub: 'همین حالا وارد ربات شوید و سفارش‌تان را ثبت کنید.',
      footer_desc: 'گران نخرید، ارزان بخرید — پریمیوم، استارز و گرام با بهترین قیمت.', footer_bot: 'ربات تلگرام:',
      rights: 'دیجیتال ایکسش', made: 'ساخته‌شده با ❤️ برای خرید ارزان', copied: 'آیدی ربات کپی شد! ✅'
    },
    en: {
      dir: 'ltr', lang: 'en', title: 'digitalxsh — Premium, Stars & Gram at the Cheapest Price',
      brand_sub: 'Digital XSH', nav_services: 'Services', nav_prices: 'Prices', nav_why: 'Why Us', nav_how: 'How to Buy', nav_faq: 'FAQ', nav_buy: 'Buy via Bot',
      hero_badge: 'Cheapest price • Instant delivery • 24/7 support', hero_title_1: "Don't buy expensive,", hero_title_2: 'buy cheap',
      hero_sub: 'Get Telegram Premium, Stars and Gram at the best market price — fast and secure through our bot. No middlemen, no hassle.',
      hero_cta1: 'Buy via our bot', hero_cta2: 'View services', hero_bot_label: 'Telegram bot:',
      trust1: 'happy customers', trust2: 'delivery in minutes', trust3: 'secure payment',
      fc_premium: 'Telegram Premium', fc_stars: 'Telegram Stars', fc_gram: 'Telegram Gram', fc_from: 'from', fc_hot: 'Best seller', fc_cheap: 'Cheap',
      stat1: 'active customers', stat2: 'successful orders', stat3: 'customer satisfaction', stat4: 'support',
      services_tag: 'Our services', services_title: 'Our Services', services_sub: 'Three core services, one goal: the best price with top quality.',
      premium_fa: 'Telegram Premium', premium_desc: 'Telegram Premium with all features: faster downloads, 4GB uploads, exclusive stickers & emoji, voice-to-text and more.',
      premium_f1: '3, 6 & 12 months', premium_f2: 'Instant activation on your ID', premium_f3: 'No foreign number needed',
      stars_fa: 'Telegram Stars', stars_desc: 'Telegram Stars for bot purchases, channel support and in-Telegram services. Direct, fast top-up on your ID.',
      stars_f1: 'From 50 to 10,000 Stars', stars_f2: 'Top-up in minutes', stars_f3: 'Perfect for gifts & support',
      gram_fa: 'Telegram Gram', gram_desc: 'Telegram Gram (TON) for in-Telegram transactions and payments. Cheap purchase with fast, secure transfer.',
      gram_f1: 'Flexible amounts', gram_f2: 'Fast & secure transfer', gram_f3: 'Competitive cheap price',
      featured: 'Best seller', from: 'Starting from', buy_now: 'Buy now',
      prices_tag: 'Prices', prices_title: "Don't buy expensive, buy cheap", prices_sub: 'See the exact, up-to-date price in our bot — always cheaper than anywhere else.',
      tab_premium: '💎 Premium', tab_stars: '⭐ Stars', tab_gram: '💰 Gram',
      p_p1: 'Premium 3 months', p_p1s: 'Quick, budget start', p_p2: 'Premium 6 months', p_p2s: 'Smart choice', p_p3: 'Premium 12 months', p_p3s: 'Best value 🔥',
      p_s1s: 'Easy start', p_s2s: 'Popular', p_s3s: 'For serious support', p_s4s: 'Bulk & cheaper 🔥',
      p_g1s: 'Test & start', p_g2s: 'Popular choice', p_g3s: 'Cheaper & faster 🔥', order: 'Order',
      price_note: '💡 Prices change — check the bot for live prices and discounts.',
      why_tag: 'Why digitalxsh?', why_title: 'Why Us?',
      why1_t: 'Cheapest price', why1_d: 'No middlemen, truly competitive prices — really buy cheap, not just in words.',
      why2_t: 'Instant delivery', why2_d: 'Your order is activated within minutes after payment.',
      why3_t: 'Safe & trusted', why3_d: 'Buy only through our official bot; no sensitive info needed.',
      why4_t: '24/7 support', why4_d: 'We are with you at any hour of the day.',
      how_tag: 'How to buy', how_title: 'In 3 simple steps',
      step1_t: 'Open the bot', step1_d: 'Tap the buy button and open @digitalxshagent.',
      step2_t: 'Choose a service', step2_d: 'Premium, Stars or Gram — pick your amount.',
      step3_t: 'Pay & receive', step3_d: 'Pay and your service activates in minutes. Done!',
      how_cta: 'Start buying via bot',
      faq_tag: 'FAQ', faq_title: 'Frequently Asked Questions',
      faq1_q: 'How do I buy?', faq1_a: 'Just open @digitalxshagent, choose your service and pay. Delivery takes a few minutes.',
      faq2_q: 'Are the prices really cheap?', faq2_a: 'Yes — we work without middlemen and aim for the cheapest market price. See live prices in the bot.',
      faq3_q: 'How long does delivery take?', faq3_a: 'Usually a few minutes after payment. Busy hours may take a bit longer.',
      faq4_q: 'What do I need to buy?', faq4_a: 'Only your Telegram ID. No foreign number or sensitive info needed.',
      faq5_q: 'How is support?', faq5_a: 'We answer 24/7 through the same bot @digitalxshagent.',
      cta_title: 'Ready to buy cheap? 🚀', cta_sub: 'Open the bot now and place your order.',
      footer_desc: "Don't buy expensive, buy cheap — Premium, Stars & Gram at the best price.", footer_bot: 'Telegram bot:',
      rights: 'Digital XSH', made: 'Made with ❤️ for cheap shopping', copied: 'Bot ID copied! ✅'
    },
    ar: {
      dir: 'rtl', lang: 'ar', title: 'digitalxsh | ديجيتال إكسش — بريميوم وستارز وغرام بأرخص سعر',
      brand_sub: 'ديجيتال إكسش', nav_services: 'الخدمات', nav_prices: 'الأسعار', nav_why: 'لماذا نحن؟', nav_how: 'كيفية الشراء', nav_faq: 'الأسئلة الشائعة', nav_buy: 'الشراء عبر البوت',
      hero_badge: 'أرخص سعر • تسليم فوري • دعم ٢٤/٧', hero_title_1: 'لا تشترِ غاليًا،', hero_title_2: 'اشترِ رخيصًا',
      hero_sub: 'احصل على بريميوم تيليجرام وستارز وغرام بأفضل سعر في السوق، بسرعة وأمان عبر البوت الخاص بنا. بدون وسطاء، بدون عناء.',
      hero_cta1: 'الشراء عبر البوت', hero_cta2: 'عرض الخدمات', hero_bot_label: 'بوت تيليجرام:',
      trust1: 'عميل سعيد', trust2: 'التسليم خلال دقائق', trust3: 'دفع آمن',
      fc_premium: 'بريميوم تيليجرام', fc_stars: 'ستارز تيليجرام', fc_gram: 'غرام تيليجرام', fc_from: 'ابتداءً من', fc_hot: 'الأكثر مبيعًا', fc_cheap: 'رخيص',
      stat1: 'عميل نشط', stat2: 'طلب ناجح', stat3: 'رضا العملاء', stat4: 'دعم',
      services_tag: 'خدماتنا', services_title: 'خدماتنا', services_sub: 'ثلاث خدمات أساسية، هدف واحد: أفضل سعر بأعلى جودة.',
      premium_fa: 'بريميوم تيليجرام', premium_desc: 'اشتراك بريميوم تيليجرام بجميع المزايا: تنزيل أسرع، رفع حتى ٤ جيجابايت، ملصقات وإيموجي حصرية، تحويل الصوت إلى نص والمزيد.',
      premium_f1: '٣ و٦ و١٢ شهرًا', premium_f2: 'تفعيل فوري على معرفك', premium_f3: 'بدون رقم أجنبي',
      stars_fa: 'ستارز تيليجرام', stars_desc: 'ستارز تيليجرام للشراء من البوتات ودعم القنوات والخدمات داخل تيليجرام. شحن مباشر وسريع على معرفك.',
      stars_f1: 'من ٥٠ إلى ١٠٬٠٠٠ ستارز', stars_f2: 'شحن خلال دقائق', stars_f3: 'مثالي للهدايا والدعم',
      gram_fa: 'غرام تيليجرام', gram_desc: 'غرام تيليجرام (TON) للمعاملات والمدفوعات داخل تيليجرام. شراء رخيص وتحويل سريع وآمن.',
      gram_f1: 'كميات مرنة', gram_f2: 'تحويل سريع وآمن', gram_f3: 'سعر تنافسي ورخيص',
      featured: 'الأكثر مبيعًا', from: 'يبدأ من', buy_now: 'اشترِ الآن',
      prices_tag: 'الأسعار', prices_title: 'لا تشترِ غاليًا، اشترِ رخيصًا', prices_sub: 'شاهد السعر الدقيق والمحدّث في البوت — دائمًا أرخص من أي مكان آخر.',
      tab_premium: '💎 بريميوم', tab_stars: '⭐ ستارز', tab_gram: '💰 غرام',
      p_p1: 'بريميوم ٣ أشهر', p_p1s: 'بداية سريعة واقتصادية', p_p2: 'بريميوم ٦ أشهر', p_p2s: 'الاختيار الذكي', p_p3: 'بريميوم ١٢ شهرًا', p_p3s: 'أفضل قيمة 🔥',
      p_s1s: 'بداية سهلة', p_s2s: 'شائع', p_s3s: 'للدعم الجاد', p_s4s: 'بالجملة وأرخص 🔥',
      p_g1s: 'تجربة وبداية', p_g2s: 'الاختيار الشائع', p_g3s: 'أرخص وأسرع 🔥', order: 'اطلب',
      price_note: '💡 الأسعار متغيرة — تحقق من البوت للحصول على الأسعار الحية والخصومات.',
      why_tag: 'لماذا digitalxsh؟', why_title: 'لماذا نحن؟',
      why1_t: 'أرخص سعر', why1_d: 'بدون وسطاء وبأسعار تنافسية — اشترِ رخيصًا حقًا، وليس بالكلام فقط.',
      why2_t: 'تسليم فوري', why2_d: 'يتم تفعيل طلبك خلال دقائق بعد الدفع.',
      why3_t: 'آمن وموثوق', why3_d: 'اشترِ فقط عبر البوت الرسمي؛ لا حاجة لأي معلومات حساسة.',
      why4_t: 'دعم ٢٤/٧', why4_d: 'نحن معك في أي ساعة من الليل والنهار.',
      how_tag: 'كيفية الشراء', how_title: 'في ٣ خطوات بسيطة',
      step1_t: 'افتح البوت', step1_d: 'اضغط زر الشراء وافتح @digitalxshagent.',
      step2_t: 'اختر الخدمة', step2_d: 'بريميوم أو ستارز أو غرام — اختر الكمية.',
      step3_t: 'ادفع واستلم', step3_d: 'ادفع وسيتم تفعيل خدمتك خلال دقائق. تم!',
      how_cta: 'ابدأ الشراء عبر البوت',
      faq_tag: 'الأسئلة الشائعة', faq_title: 'الأسئلة المتكررة',
      faq1_q: 'كيف أشتري؟', faq1_a: 'افتح @digitalxshagent واختر الخدمة وادفع. يتم التسليم خلال دقائق.',
      faq2_q: 'هل الأسعار رخيصة حقًا؟', faq2_a: 'نعم — نعمل بدون وسطاء ونهدف لأرخص سعر في السوق. شاهد الأسعار الحية في البوت.',
      faq3_q: 'كم يستغرق التسليم؟', faq3_a: 'عادة خلال دقائق بعد الدفع. في أوقات الذروة قد يستغرق وقتًا أطول قليلًا.',
      faq4_q: 'ماذا أحتاج للشراء؟', faq4_a: 'فقط معرف تيليجرام الخاص بك. لا حاجة لرقم أجنبي أو معلومات حساسة.',
      faq5_q: 'كيف الدعم؟', faq5_a: 'نرد على مدار الساعة عبر نفس البوت @digitalxshagent.',
      cta_title: 'جاهز للشراء الرخيص؟ 🚀', cta_sub: 'افتح البوت الآن وسجّل طلبك.',
      footer_desc: 'لا تشترِ غاليًا، اشترِ رخيصًا — بريميوم وستارز وغرام بأفضل سعر.', footer_bot: 'بوت تيليجرام:',
      rights: 'ديجيتال إكسش', made: 'صُنع بـ ❤️ للشراء الرخيص', copied: 'تم نسخ معرف البوت! ✅'
    }
  };

  function getLang() {
    var saved = null;
    try { saved = localStorage.getItem('dx-lang'); } catch (e) {}
    if (saved && T[saved]) return saved;
    var nav = (navigator.language || 'fa').slice(0, 2).toLowerCase();
    return T[nav] ? nav : 'fa';
  }

  function applyLang(lang) {
    var dict = T[lang] || T.fa;
    document.documentElement.lang = dict.lang;
    document.documentElement.dir = dict.dir;
    document.title = dict.title;
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      var key = el.getAttribute('data-i18n');
      if (dict[key] !== undefined) el.textContent = dict[key];
    });
    document.querySelectorAll('.lang-switch button').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-lang') === lang);
    });
    try { localStorage.setItem('dx-lang', lang); } catch (e) {}
  }

  document.querySelectorAll('.lang-switch button').forEach(function (b) {
    b.addEventListener('click', function () { applyLang(b.getAttribute('data-lang')); });
  });
  applyLang(getLang());

  /* ---------- Header / progress / mobile menu ---------- */
  var header = document.getElementById('site-header');
  var progress = document.getElementById('progress-bar');
  window.addEventListener('scroll', function () {
    header.classList.toggle('scrolled', window.scrollY > 10);
    var h = document.documentElement.scrollHeight - window.innerHeight;
    progress.style.width = (h > 0 ? (window.scrollY / h) * 100 : 0) + '%';
  }, { passive: true });

  var toggle = document.getElementById('menu-toggle');
  var nav = document.getElementById('main-nav');
  toggle.addEventListener('click', function () {
    var open = nav.classList.toggle('open');
    toggle.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  nav.querySelectorAll('a').forEach(function (a) {
    a.addEventListener('click', function () { nav.classList.remove('open'); toggle.classList.remove('open'); });
  });

  /* ---------- Reveal on scroll ---------- */
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('visible'); io.unobserve(e.target); } });
  }, { threshold: 0.12 });
  document.querySelectorAll('.reveal').forEach(function (el) { io.observe(el); });

  /* ---------- Counters ---------- */
  function animateCount(el) {
    var target = parseInt(el.getAttribute('data-count'), 10) || 0;
    var dur = 1600, start = null;
    function step(ts) {
      if (!start) start = ts;
      var p = Math.min((ts - start) / dur, 1);
      var val = Math.floor(target * (1 - Math.pow(1 - p, 3)));
      el.textContent = val.toLocaleString('en-US');
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  var cio = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { if (e.isIntersecting) { animateCount(e.target); cio.unobserve(e.target); } });
  }, { threshold: 0.4 });
  document.querySelectorAll('[data-count]').forEach(function (el) { cio.observe(el); });

  /* ---------- Price tabs ---------- */
  var tabs = document.querySelectorAll('.price-tab');
  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      tabs.forEach(function (t) { t.classList.remove('active'); });
      tab.classList.add('active');
      document.querySelectorAll('.price-panel').forEach(function (p) { p.classList.remove('active'); });
      var panel = document.getElementById('panel-' + tab.getAttribute('data-tab'));
      if (panel) panel.classList.add('active');
    });
  });

  /* ---------- Tilt cards ---------- */
  if (window.matchMedia('(hover:hover)').matches) {
    document.querySelectorAll('.tilt').forEach(function (card) {
      card.addEventListener('mousemove', function (e) {
        var r = card.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width - 0.5;
        var y = (e.clientY - r.top) / r.height - 0.5;
        card.style.transform = 'perspective(900px) rotateY(' + (x * 8) + 'deg) rotateX(' + (-y * 8) + 'deg) translateY(-4px)';
      });
      card.addEventListener('mouseleave', function () { card.style.transform = ''; });
    });
  }

  /* ---------- Copy bot id ---------- */
  var toast = document.getElementById('toast');
  var toastTimer = null;
  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove('show'); }, 2200);
  }
  var botLink = document.getElementById('copy-bot');
  if (botLink) {
    botLink.addEventListener('click', function (e) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText('@digitalxshagent').catch(function () {});
        showToast((T[getLang()] || T.fa).copied);
      }
    });
  }

  /* ---------- Starfield canvas ---------- */
  var canvas = document.getElementById('stars-canvas');
  if (canvas && canvas.getContext) {
    var ctx = canvas.getContext('2d');
    var stars = [], W = 0, H = 0, raf = null;
    function resize() {
      var hero = canvas.parentElement;
      W = canvas.width = hero.offsetWidth;
      H = canvas.height = hero.offsetHeight;
      stars = [];
      var n = Math.min(110, Math.floor(W * H / 12000));
      for (var i = 0; i < n; i++) {
        stars.push({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.6 + 0.4, s: Math.random() * 0.35 + 0.08, o: Math.random() * 0.6 + 0.25, p: Math.random() * Math.PI * 2 });
      }
    }
    function draw(t) {
      ctx.clearRect(0, 0, W, H);
      stars.forEach(function (st) {
        st.y -= st.s;
        if (st.y < -4) { st.y = H + 4; st.x = Math.random() * W; }
        var tw = st.o + Math.sin(t / 700 + st.p) * 0.25;
        ctx.globalAlpha = Math.max(0.08, tw);
        ctx.fillStyle = '#cfc4ff';
        ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(draw);
    }
    resize();
    window.addEventListener('resize', resize);
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) raf = requestAnimationFrame(draw);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && raf) { cancelAnimationFrame(raf); raf = null; }
      else if (!document.hidden && !raf) raf = requestAnimationFrame(draw);
    });
  }
})();
