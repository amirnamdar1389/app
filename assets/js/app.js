/* ============================================================
   digitalxsh | دیجیتال ایکسش — App Logic
   i18n (FA / EN / AR) • Animations • Canvas stars • Tilt
   ============================================================ */
(function () {
  "use strict";
  const CFG = window.DX_CONFIG || { botUsername: "digitalxshagent", prices: {} };
  const $ = (s, c) => (c || document).querySelector(s);
  const $$ = (s, c) => Array.from((c || document).querySelectorAll(s));

  /* ---------------- i18n ---------------- */
  const T = {
    fa: {
      tagline: "دیجیتال ایکسش", nav_services: "خدمات", nav_why: "چرا ما؟", nav_how: "نحوه خرید", nav_faq: "سوالات متداول", nav_buy: "خرید از ربات ✈️",
      hero_badge: "تحویل فوری • پشتیبانی ۲۴ ساعته • قیمت ارزان",
      hero_t1: "گران نخرید،", hero_t2: "ارزان بخرید!",
      hero_lead: "دیجیتال ایکسش — مرجع خرید ارزان پریمیوم تلگرام، استارز و گرام. بدون واسطه، با بهترین قیمت و تحویل در چند دقیقه، مستقیم از ربات ما.",
      hero_cta1: "خرید از طریق ربات", hero_cta2: "مشاهده خدمات ↓",
      hero_m1: "تحویل فوری", hero_m2: "خرید امن", hero_m3: "پشتیبانی ۲۴/۷",
      fc_popular: "پرفروش‌ترین", fc1: "اشتراک تلگرام پریمیوم با تمام امکانات ویژه", fc2: "استارز تلگرام برای خرید درون‌برنامه‌ای و حمایت از کانال‌ها", fc3: "گرام با تحویل سریع و قیمت باورنکردنی",
      svc_kicker: "✦ خدمات ما", svc_title: "معرفی خدمات دیجیتال ایکسش", svc_sub: "سه خدمت پرطرفدار، یک قیمت باورنکردنی. همه‌چیز از طریق ربات ما، سریع و امن.",
      sc_popular: "⭐ پرفروش", buy_btn: "خرید از ربات ✈️",
      s1_title: "پریمیوم", s1_desc: "اشتراک تلگرام پریمیوم با همه امکانات ویژه: آپلود فایل بزرگ‌تر، سرعت بیشتر، ایموجی و استیکر اختصاصی و…",
      s1_f1: "آپلود فایل تا ۴ گیگابایت", s1_f2: "سرعت دانلود و آپلود بالاتر", s1_f3: "ایموجی و استیکر اختصاصی", s1_f4: "فعال‌سازی فوری روی اکانت شما", s1_old: "قیمت بازار",
      s2_title: "استارز", s2_desc: "استارز تلگرام برای خرید درون‌برنامه‌ای، حمایت از کانال‌ها و دسترسی به محتوای ویژه — با بهترین نرخ.",
      s2_f1: "شارژ سریع و خودکار", s2_f2: "بسته‌بندی‌های متنوع و ارزان", s2_f3: "مناسب کانال‌ها و تولیدکنندگان محتوا", s2_f4: "پشتیبانی در تمام مراحل", s2_old: "قیمت بازار",
      s3_title: "گرام", s3_desc: "گرام با تحویل سریع، قیمت رقابتی و بدون دردسر — انتخاب هوشمندانه برای خریدهای مکرر.",
      s3_f1: "تحویل در چند دقیقه", s3_f2: "قیمت ویژه خریدهای عمده", s3_f3: "بدون نیاز به اطلاعات اضافی", s3_f4: "تضمین بازگشت در صورت عدم تحویل", s3_old: "قیمت بازار",
      st1: "سفارش موفق", st2: "رضایت مشتریان", st3: "میانگین تحویل", st3_unit: "دقیقه", st4: "پشتیبانی آنلاین",
      cmp_kicker: "⚖️ مقایسه", cmp_title: "چرا دیجیتال ایکسش؟", cmp_sub: "خودتان مقایسه کنید؛ تفاوت قیمت و کیفیت را ببینید.",
      cmp_feat: "ویژگی", cmp_others: "فروشگاه‌های دیگر",
      cmp_r1: "قیمت", cmp_r1b: "گران و پرنوسان", cmp_r1g: "ارزان‌ترین قیمت بازار",
      cmp_r2: "سرعت تحویل", cmp_r2b: "چند ساعت تا چند روز", cmp_r2g: "فوری، در چند دقیقه",
      cmp_r3: "پشتیبانی", cmp_r3b: "محدود و کند", cmp_r3g: "۲۴ ساعته و پاسخ‌گو",
      cmp_r4: "خرید", cmp_r4b: "فرم‌های طولانی", cmp_r4g: "فقط با یک ربات، در ۱ دقیقه",
      cmp_r5: "تضمین", cmp_r5b: "بدون تضمین", cmp_r5g: "تضمین بازگشت وجه",
      f1t: "تحویل فوری", f1d: "سفارش شما بلافاصله پس از پرداخت، به‌صورت خودکار فعال و تحویل داده می‌شود.",
      f2t: "خرید امن و مطمئن", f2d: "پرداخت امن از طریق ربات و تضمین بازگشت وجه در صورت عدم تحویل.",
      f3t: "قیمت ارزان", f3d: "بدون واسطه خرید کنید؛ همان کیفیت، با نصف قیمت فروشگاه‌های دیگر.",
      f4t: "ربات اختصاصی", f4d: "کل خرید فقط در تلگرام و در کمتر از یک دقیقه، بدون ثبت‌نام و فرم طولانی.",
      f5t: "پشتیبانی ۲۴/۷", f5d: "تیم پشتیبانی ما در تمام ساعات شبانه‌روز پاسخ‌گوی شما است.",
      f6t: "تخفیف و هدیه", f6d: "برای مشتریان وفادار و خریدهای عمده، تخفیف‌های ویژه و هدیه در نظر گرفته‌ایم.",
      how_kicker: "🤖 نحوه خرید", how_title: "در ۴ قدم ساده، خرید کنید", how_sub: "بدون ثبت‌نام، بدون فرم — فقط با ربات ما.",
      h1t: "وارد ربات شوید", h1d: "روی دکمه خرید بزنید و ربات @digitalxshagent را در تلگرام باز کنید.",
      h2t: "سرویس را انتخاب کنید", h2d: "پریمیوم، استارز یا گرام — بسته دلخواهتان را از منوی ربات برگزینید.",
      h3t: "پرداخت کنید", h3d: "مبلغ را به‌صورت امن از طریق درگاه پرداخت ربات واریز کنید.",
      h4t: "تحویل فوری بگیرید", h4d: "سفارش شما در چند دقیقه فعال می‌شود و نتیجه در ربات نمایش داده می‌شود.",
      bot_badge: "ربات رسمی دیجیتال ایکسش", bot_title: "خرید از طریق ربات ما",
      bot_desc: "همه خدمات — پریمیوم، استارز و گرام — فقط از طریق ربات رسمی ما ارائه می‌شود. وارد شوید، انتخاب کنید و در چند دقیقه تحویل بگیرید.",
      copy_btn: "کپی 📋", bot_cta: "شروع خرید در تلگرام", qr_text: "اسکن کنید و وارد ربات شوید",
      faq_kicker: "❓ سوالات متداول", faq_title: "پرسش‌های پرتکرار",
      q1: "چطور خرید کنم؟", a1: "کافی است وارد ربات @digitalxshagent در تلگرام شوید، سرویس موردنظرتان (پریمیوم، استارز یا گرام) را انتخاب کنید و پرداخت را انجام دهید. تحویل به‌صورت خودکار و فوری انجام می‌شود.",
      q2: "تحویل چقدر طول می‌کشد؟", a2: "در بیشتر موارد کمتر از ۳ دقیقه. در ساعات شلوغ ممکن است تا چند دقیقه بیشتر طول بکشد؛ پشتیبانی ما در تمام مراحل همراه شماست.",
      q3: "آیا خرید امن است؟", a3: "بله. پرداخت فقط از طریق ربات رسمی و درگاه امن انجام می‌شود و در صورت عدم تحویل، وجه شما بازگردانده خواهد شد.",
      q4: "چرا قیمت‌های شما ارزان‌تر است؟", a4: "چون بدون واسطه و مستقیم کار می‌کنیم. هزینه‌های واسطه‌گری حذف شده و همان کیفیت با قیمت بسیار پایین‌تر به دست شما می‌رسد.",
      q5: "برای خرید به چه چیزی نیاز دارم؟", a5: "فقط یک اکانت تلگرام و آیدی عددی یا یوزرنیم اکانتتان. بدون نیاز به رمز عبور یا اطلاعات حساس.",
      final_t1: "همین حالا شروع کنید؛", final_t2: "گران نخرید، ارزان بخرید!",
      final_d: "پریمیوم، استارز و گرام با بهترین قیمت بازار — فقط از طریق ربات دیجیتال ایکسش.",
      final_cta: "ورود به ربات @digitalxshagent",
      footer_desc: "مرجع خرید ارزان پریمیوم، استارز و گرام تلگرام. گران نخرید، ارزان بخرید.",
      footer_links: "دسترسی سریع", footer_contact: "تماس با ما", footer_rights: "تمامی حقوق محفوظ است.",
      copied: "✅ آیدی ربات کپی شد!", marquee: ["PREMIUM", "STARS", "GRAM", "گران نخرید", "ارزان بخرید", "تحویل فوری", "پشتیبانی ۲۴/۷", "@digitalxshagent"]
    },
    en: {
      tagline: "DigitalXsh", nav_services: "Services", nav_why: "Why Us", nav_how: "How to Buy", nav_faq: "FAQ", nav_buy: "Buy via Bot ✈️",
      hero_badge: "Instant delivery • 24/7 support • Best prices",
      hero_t1: "Don't buy expensive,", hero_t2: "buy cheap!",
      hero_lead: "DigitalXsh — your source for cheap Telegram Premium, Stars and Gram. No middlemen, best prices, delivery in minutes, directly through our bot.",
      hero_cta1: "Buy via our bot", hero_cta2: "View services ↓",
      hero_m1: "Instant delivery", hero_m2: "Secure purchase", hero_m3: "24/7 support",
      fc_popular: "Best seller", fc1: "Telegram Premium with all special features", fc2: "Telegram Stars for in-app purchases & channel support", fc3: "Gram with fast delivery and unbelievable price",
      svc_kicker: "✦ Our Services", svc_title: "Introducing DigitalXsh services", svc_sub: "Three popular services, one unbelievable price. Everything through our bot — fast and secure.",
      sc_popular: "⭐ Best seller", buy_btn: "Buy via bot ✈️",
      s1_title: "Premium", s1_desc: "Telegram Premium with all special features: larger uploads, faster speed, custom emoji & stickers and more…",
      s1_f1: "Upload files up to 4 GB", s1_f2: "Faster download & upload", s1_f3: "Custom emoji & stickers", s1_f4: "Instant activation on your account", s1_old: "Market price",
      s2_title: "Stars", s2_desc: "Telegram Stars for in-app purchases, supporting channels and unlocking premium content — at the best rate.",
      s2_f1: "Fast, automatic top-up", s2_f2: "Varied, affordable packages", s2_f3: "Perfect for channels & creators", s2_f4: "Support at every step", s2_old: "Market price",
      s3_title: "Gram", s3_desc: "Gram with fast delivery, competitive pricing and zero hassle — the smart choice for repeat purchases.",
      s3_f1: "Delivery in minutes", s3_f2: "Special bulk pricing", s3_f3: "No extra info needed", s3_f4: "Refund guarantee if not delivered", s3_old: "Market price",
      st1: "Successful orders", st2: "Customer satisfaction", st3: "Average delivery", st3_unit: "min", st4: "Online support",
      cmp_kicker: "⚖️ Comparison", cmp_title: "Why DigitalXsh?", cmp_sub: "Compare for yourself — see the difference in price and quality.",
      cmp_feat: "Feature", cmp_others: "Other shops",
      cmp_r1: "Price", cmp_r1b: "Expensive & overpriced", cmp_r1g: "Cheapest price on the market",
      cmp_r2: "Delivery speed", cmp_r2b: "Hours to days", cmp_r2g: "Instant, in minutes",
      cmp_r3: "Support", cmp_r3b: "Limited & slow", cmp_r3g: "24/7 & responsive",
      cmp_r4: "Checkout", cmp_r4b: "Long forms", cmp_r4g: "Just one bot, in 1 minute",
      cmp_r5: "Guarantee", cmp_r5b: "No guarantee", cmp_r5g: "Money-back guarantee",
      f1t: "Instant delivery", f1d: "Your order is activated and delivered automatically right after payment.",
      f2t: "Secure & trusted", f2d: "Secure payment through the bot with a money-back guarantee.",
      f3t: "Cheap prices", f3d: "Buy without middlemen — same quality, half the price of other shops.",
      f4t: "Custom bot", f4d: "The whole purchase happens in Telegram in under a minute — no sign-up, no long forms.",
      f5t: "24/7 support", f5d: "Our support team is with you around the clock.",
      f6t: "Discounts & gifts", f6d: "Special discounts and gifts for loyal customers and bulk orders.",
      how_kicker: "🤖 How to buy", how_title: "Buy in 4 simple steps", how_sub: "No sign-up, no forms — just our bot.",
      h1t: "Open the bot", h1d: "Tap the buy button and open @digitalxshagent in Telegram.",
      h2t: "Choose a service", h2d: "Premium, Stars or Gram — pick your package from the bot menu.",
      h3t: "Pay securely", h3d: "Pay through the bot's secure payment gateway.",
      h4t: "Get instant delivery", h4d: "Your order is activated within minutes and shown in the bot.",
      bot_badge: "Official DigitalXsh bot", bot_title: "Buy via our bot",
      bot_desc: "All services — Premium, Stars and Gram — are delivered only through our official bot. Join, choose and get your order in minutes.",
      copy_btn: "Copy 📋", bot_cta: "Start buying on Telegram", qr_text: "Scan to open the bot",
      faq_kicker: "❓ FAQ", faq_title: "Frequently asked questions",
      q1: "How do I buy?", a1: "Just open @digitalxshagent on Telegram, choose your service (Premium, Stars or Gram) and pay. Delivery is automatic and instant.",
      q2: "How long does delivery take?", a2: "Usually under 3 minutes. At peak times it may take a few minutes longer — our support is with you throughout.",
      q3: "Is the purchase secure?", a3: "Yes. Payment is only through the official bot and a secure gateway, and you get a refund if delivery fails.",
      q4: "Why are your prices cheaper?", a4: "Because we work directly, without middlemen. Middleman costs are removed, so you get the same quality for much less.",
      q5: "What do I need to buy?", a5: "Just a Telegram account and your numeric ID or username. No password or sensitive info needed.",
      final_t1: "Start right now —", final_t2: "don't buy expensive, buy cheap!",
      final_d: "Premium, Stars and Gram at the best market prices — only through the DigitalXsh bot.",
      final_cta: "Open @digitalxshagent",
      footer_desc: "Your source for cheap Telegram Premium, Stars and Gram. Don't buy expensive, buy cheap.",
      footer_links: "Quick links", footer_contact: "Contact us", footer_rights: "All rights reserved.",
      copied: "✅ Bot ID copied!", marquee: ["PREMIUM", "STARS", "GRAM", "DON'T BUY EXPENSIVE", "BUY CHEAP", "INSTANT DELIVERY", "24/7 SUPPORT", "@digitalxshagent"]
    },
    ar: {
      tagline: "ديجيتال إكسش", nav_services: "الخدمات", nav_why: "لماذا نحن؟", nav_how: "طريقة الشراء", nav_faq: "الأسئلة الشائعة", nav_buy: "الشراء عبر البوت ✈️",
      hero_badge: "تسليم فوري • دعم ٢٤/٧ • أسعار رخيصة",
      hero_t1: "لا تشترِ غاليًا،", hero_t2: "اشترِ رخيصًا!",
      hero_lead: "ديجيتال إكسش — مرجعك لشراء بريميوم تيليغرام وستارز وغرام بأسعار رخيصة. بدون وسطاء، بأفضل الأسعار وتسليم خلال دقائق، مباشرة عبر البوت.",
      hero_cta1: "الشراء عبر البوت", hero_cta2: "عرض الخدمات ↓",
      hero_m1: "تسليم فوري", hero_m2: "شراء آمن", hero_m3: "دعم ٢٤/٧",
      fc_popular: "الأكثر مبيعًا", fc1: "اشتراك تيليغرام بريميوم مع جميع المزايا الخاصة", fc2: "ستارز تيليغرام للمشتريات داخل التطبيق ودعم القنوات", fc3: "غرام بتسليم سريع وسعر لا يُصدق",
      svc_kicker: "✦ خدماتنا", svc_title: "تعريف بخدمات ديجيتال إكسش", svc_sub: "ثلاث خدمات رائجة بسعر لا يُصدق. كل شيء عبر البوت — بسرعة وأمان.",
      sc_popular: "⭐ الأكثر مبيعًا", buy_btn: "الشراء عبر البوت ✈️",
      s1_title: "بريميوم", s1_desc: "اشتراك تيليغرام بريميوم مع كل المزايا الخاصة: رفع ملفات أكبر، سرعة أعلى، إيموجي وملصقات مخصصة والمزيد…",
      s1_f1: "رفع ملفات حتى ٤ غيغابايت", s1_f2: "تنزيل ورفع أسرع", s1_f3: "إيموجي وملصقات مخصصة", s1_f4: "تفعيل فوري على حسابك", s1_old: "سعر السوق",
      s2_title: "ستارز", s2_desc: "ستارز تيليغرام للمشتريات داخل التطبيق ودعم القنوات والوصول إلى المحتوى المميز — بأفضل سعر.",
      s2_f1: "شحن سريع وتلقائي", s2_f2: "باقات متنوعة ورخيصة", s2_f3: "مثالي للقنوات وصنّاع المحتوى", s2_f4: "دعم في كل خطوة", s2_old: "سعر السوق",
      s3_title: "غرام", s3_desc: "غرام بتسليم سريع وسعر تنافسي وبدون تعقيد — الخيار الذكي للمشتريات المتكررة.",
      s3_f1: "التسليم خلال دقائق", s3_f2: "أسعار خاصة للكميات الكبيرة", s3_f3: "بدون الحاجة لمعلومات إضافية", s3_f4: "ضمان الاسترداد عند عدم التسليم", s3_old: "سعر السوق",
      st1: "طلب ناجح", st2: "رضا العملاء", st3: "متوسط التسليم", st3_unit: "دقيقة", st4: "دعم متاح دائمًا",
      cmp_kicker: "⚖️ مقارنة", cmp_title: "لماذا ديجيتال إكسش؟", cmp_sub: "قارن بنفسك — شاهد الفرق في السعر والجودة.",
      cmp_feat: "الميزة", cmp_others: "المتاجر الأخرى",
      cmp_r1: "السعر", cmp_r1b: "غالي ومبالغ فيه", cmp_r1g: "أرخص سعر في السوق",
      cmp_r2: "سرعة التسليم", cmp_r2b: "ساعات إلى أيام", cmp_r2g: "فوري، خلال دقائق",
      cmp_r3: "الدعم", cmp_r3b: "محدود وبطيء", cmp_r3g: "٢٤/٧ وسريع الاستجابة",
      cmp_r4: "إتمام الشراء", cmp_r4b: "نماذج طويلة", cmp_r4g: "بوت واحد فقط، في دقيقة",
      cmp_r5: "الضمان", cmp_r5b: "بدون ضمان", cmp_r5g: "ضمان استرداد المبلغ",
      f1t: "تسليم فوري", f1d: "يتم تفعيل طلبك وتسليمه تلقائيًا فور الدفع.",
      f2t: "شراء آمن وموثوق", f2d: "دفع آمن عبر البوت مع ضمان استرداد المبلغ.",
      f3t: "أسعار رخيصة", f3d: "اشترِ بدون وسطاء — نفس الجودة بنصف سعر المتاجر الأخرى.",
      f4t: "بوت مخصص", f4d: "كل عملية الشراء تتم في تيليغرام خلال أقل من دقيقة — بدون تسجيل أو نماذج طويلة.",
      f5t: "دعم ٢٤/٧", f5d: "فريق الدعم لدينا معك على مدار الساعة.",
      f6t: "خصومات وهدايا", f6d: "خصومات خاصة وهدايا للعملاء الدائمين والطلبات الكبيرة.",
      how_kicker: "🤖 طريقة الشراء", how_title: "اشترِ في ٤ خطوات بسيطة", how_sub: "بدون تسجيل، بدون نماذج — فقط بوتنا.",
      h1t: "افتح البوت", h1d: "اضغط زر الشراء وافتح @digitalxshagent في تيليغرام.",
      h2t: "اختر الخدمة", h2d: "بريميوم أو ستارز أو غرام — اختر باقتك من قائمة البوت.",
      h3t: "ادفع بأمان", h3d: "ادفع عبر بوابة الدفع الآمنة في البوت.",
      h4t: "استلم فورًا", h4d: "يتم تفعيل طلبك خلال دقائق ويظهر في البوت.",
      bot_badge: "البوت الرسمي لديجيتال إكسش", bot_title: "الشراء عبر البوت",
      bot_desc: "جميع الخدمات — بريميوم وستارز وغرام — تُقدَّم فقط عبر البوت الرسمي. ادخل واختر واستلم خلال دقائق.",
      copy_btn: "نسخ 📋", bot_cta: "ابدأ الشراء في تيليغرام", qr_text: "امسح لفتح البوت",
      faq_kicker: "❓ الأسئلة الشائعة", faq_title: "الأسئلة الأكثر تكرارًا",
      q1: "كيف أشتري؟", a1: "افتح @digitalxshagent في تيليغرام، اختر خدمتك (بريميوم أو ستارز أو غرام) وادفع. التسليم تلقائي وفوري.",
      q2: "كم يستغرق التسليم؟", a2: "عادة أقل من ٣ دقائق. في أوقات الذروة قد يستغرق بضع دقائق إضافية — دعمنا معك طوال الوقت.",
      q3: "هل الشراء آمن؟", a3: "نعم. الدفع يتم فقط عبر البوت الرسمي وبوابة آمنة، ويتم استرداد المبلغ عند عدم التسليم.",
      q4: "لماذا أسعاركم أرخص؟", a4: "لأننا نعمل مباشرة بدون وسطاء. تمت إزالة تكاليف الوساطة، لتحصل على نفس الجودة بسعر أقل بكثير.",
      q5: "ما الذي أحتاجه للشراء؟", a5: "فقط حساب تيليغرام ومعرّفك الرقمي أو اسم المستخدم. بدون كلمة مرور أو معلومات حساسة.",
      final_t1: "ابدأ الآن —", final_t2: "لا تشترِ غاليًا، اشترِ رخيصًا!",
      final_d: "بريميوم وستارز وغرام بأفضل أسعار السوق — فقط عبر بوت ديجيتال إكسش.",
      final_cta: "افتح @digitalxshagent",
      footer_desc: "مرجعك لشراء بريميوم وستارز وغرام تيليغرام بأسعار رخيصة. لا تشترِ غاليًا، اشترِ رخيصًا.",
      footer_links: "روابط سريعة", footer_contact: "اتصل بنا", footer_rights: "جميع الحقوق محفوظة.",
      copied: "✅ تم نسخ معرّف البوت!", marquee: ["PREMIUM", "STARS", "GRAM", "لا تشترِ غاليًا", "اشترِ رخيصًا", "تسليم فوري", "دعم ٢٤/٧", "@digitalxshagent"]
    }
  };

  let lang = localStorage.getItem("dx-lang") || "fa";
  if (!T[lang]) lang = "fa";

  function applyLang(l) {
    lang = l;
    localStorage.setItem("dx-lang", l);
    const dict = T[l];
    document.documentElement.lang = l;
    document.documentElement.dir = l === "en" ? "ltr" : "rtl";
    document.body.className = "lang-" + l;
    $$("[data-i18n]").forEach((el) => {
      const k = el.getAttribute("data-i18n");
      if (dict[k] !== undefined) el.textContent = dict[k];
    });
    $$(".lang-switch button").forEach((b) => b.classList.toggle("active", b.dataset.lang === l));
    // marquee
    const items = dict.marquee || [];
    const track = $("#marqueeTrack");
    if (track) {
      const chunk = items.map((m, i) => (i % 2 ? `<span>✦</span><b>${m}</b>` : `<b>${m}</b><span>✦</span>`)).join("");
      track.innerHTML = chunk + chunk;
    }
    // prices (localized digits for FA/AR)
    const prices = CFG.prices || {};
    $$("[data-price]").forEach((el) => {
      let p = prices[el.dataset.price] || "";
      if (l === "en") p = p.replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/٬/g, ",").replace("تومان", "Toman").replace("از ", "From ");
      el.textContent = p;
    });
  }
  $$(".lang-switch button").forEach((b) => b.addEventListener("click", () => applyLang(b.dataset.lang)));
  applyLang(lang);

  /* ---------------- Preloader ---------------- */
  window.addEventListener("load", () => setTimeout(() => $("#preloader").classList.add("done"), 500));
  setTimeout(() => { const p = $("#preloader"); if (p) p.classList.add("done"); }, 3200);

  /* ---------------- Header / progress / menu ---------------- */
  const header = $("#header"), progress = $("#progress");
  window.addEventListener("scroll", () => {
    header.classList.toggle("scrolled", window.scrollY > 30);
    const h = document.documentElement;
    const pct = (h.scrollTop / (h.scrollHeight - h.clientHeight)) * 100;
    progress.style.width = pct + "%";
  }, { passive: true });
  const nav = $("#mainNav");
  $("#menuBtn").addEventListener("click", () => nav.classList.toggle("open"));
  $$("nav.main a").forEach((a) => a.addEventListener("click", () => nav.classList.remove("open")));

  /* ---------------- Reveal on scroll ---------------- */
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
  }, { threshold: 0.12 });
  $$(".reveal").forEach((el) => io.observe(el));

  /* ---------------- Counters ---------------- */
  const cio = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      const el = e.target, target = +el.dataset.count, dur = 1600, t0 = performance.now();
      (function tick(t) {
        const p = Math.min((t - t0) / dur, 1), ease = 1 - Math.pow(1 - p, 3);
        el.textContent = Math.round(target * ease).toLocaleString(lang === "en" ? "en-US" : "fa-IR");
        if (p < 1) requestAnimationFrame(tick);
      })(t0);
      cio.unobserve(el);
    });
  }, { threshold: 0.5 });
  $$("[data-count]").forEach((el) => cio.observe(el));

  /* ---------------- Tilt cards ---------------- */
  if (matchMedia("(hover:hover)").matches) {
    $$(".tilt").forEach((card) => {
      card.addEventListener("mousemove", (e) => {
        const r = card.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        card.style.transform = `perspective(900px) rotateY(${(x - .5) * 10}deg) rotateX(${(.5 - y) * 10}deg) translateY(-4px)`;
        card.style.setProperty("--mx", x * 100 + "%");
        card.style.setProperty("--my", y * 100 + "%");
      });
      card.addEventListener("mouseleave", () => { card.style.transform = ""; });
    });
  }

  /* ---------------- FAQ accordion ---------------- */
  $$(".faq-item").forEach((item) => {
    const q = $(".faq-q", item), a = $(".faq-a", item);
    q.addEventListener("click", () => {
      const open = item.classList.contains("open");
      $$(".faq-item.open").forEach((o) => { o.classList.remove("open"); $(".faq-a", o).style.maxHeight = "0"; });
      if (!open) { item.classList.add("open"); a.style.maxHeight = a.scrollHeight + "px"; }
    });
  });

  /* ---------------- Copy bot id + toast ---------------- */
  const toast = $("#toast");
  function showToast(msg) { toast.textContent = msg; toast.classList.add("show"); setTimeout(() => toast.classList.remove("show"), 2400); }
  $("#copyBtn").addEventListener("click", async () => {
    const id = "@" + (CFG.botUsername || "digitalxshagent");
    try { await navigator.clipboard.writeText(id); }
    catch (e) {
      const ta = document.createElement("textarea"); ta.value = id; document.body.appendChild(ta);
      ta.select(); document.execCommand("copy"); ta.remove();
    }
    showToast(T[lang].copied);
  });

  /* ---------------- Canvas starfield ---------------- */
  const canvas = $("#stars");
  if (canvas && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const ctx = canvas.getContext("2d");
    let W, H, stars = [];
    function resize() {
      W = canvas.width = canvas.offsetWidth; H = canvas.height = canvas.offsetHeight;
      stars = Array.from({ length: Math.min(130, W / 9) }, () => ({
        x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.7 + .4,
        s: Math.random() * .35 + .08, o: Math.random() * .7 + .25, ph: Math.random() * Math.PI * 2
      }));
    }
    resize(); window.addEventListener("resize", resize);
    (function draw(t) {
      ctx.clearRect(0, 0, W, H);
      stars.forEach((st) => {
        st.y -= st.s; if (st.y < -4) { st.y = H + 4; st.x = Math.random() * W; }
        const tw = st.o * (0.65 + 0.35 * Math.sin(t / 900 + st.ph));
        ctx.globalAlpha = tw; ctx.fillStyle = "#cdd6ff";
        ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalAlpha = 1;
      requestAnimationFrame(draw);
    })(0);
  }

  $("#year").textContent = new Date().getFullYear();
})();
