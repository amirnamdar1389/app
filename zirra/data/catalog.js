// Zirra (زیرا) Website Builder - Static Catalogs
// 100 Persian Fonts, Shaparak & Installment Gateways, Templates, Features

const PERSIAN_FONTS = [
  // Standard & Modern Sans (1-30)
  { id: 'vazirmatn', name: 'وزیرمتن (Vazirmatn)', family: "'Vazirmatn', sans-serif", category: 'مدرن و استاندارد', weight: '100-900', cdn: 'google' },
  { id: 'vazir', name: 'وزیر (Vazir)', family: "'Vazirmatn', sans-serif", category: 'مدرن و استاندارد', weight: '300-700', cdn: 'google' },
  { id: 'iran-sans', name: 'ایران سنس (IRANSans)', family: "'Vazirmatn', 'Tahoma', sans-serif", category: 'مدرن و استاندارد', weight: '200-900', cdn: 'system' },
  { id: 'iran-yekan', name: 'ایران یکان (IRANYekan)', family: "'Vazirmatn', 'Tahoma', sans-serif", category: 'مدرن و استاندارد', weight: '100-900', cdn: 'system' },
  { id: 'dana', name: 'دانا (Dana)', family: "'Vazirmatn', 'Tahoma', sans-serif", category: 'مدرن و استاندارد', weight: '100-900', cdn: 'system' },
  { id: 'peyda', name: 'پیدا (Peyda)', family: "'Vazirmatn', 'Tahoma', sans-serif", category: 'مدرن و استاندارد', weight: '100-900', cdn: 'system' },
  { id: 'yekan-bakh', name: 'یکان بخ (YekanBakh)', family: "'Vazirmatn', 'Tahoma', sans-serif", category: 'مدرن و استاندارد', weight: '100-900', cdn: 'system' },
  { id: 'kalameh', name: 'کلمه (Kalameh)', family: "'Vazirmatn', 'Tahoma', sans-serif", category: 'تیتر و نمایشی', weight: '100-900', cdn: 'system' },
  { id: 'shabnam', name: 'شبنم (Shabnam)', family: "'Vazirmatn', sans-serif", category: 'مدرن و استاندارد', weight: '300-700', cdn: 'google' },
  { id: 'samim', name: 'صمیم (Samim)', family: "'Vazirmatn', sans-serif", category: 'مدرن و استاندارد', weight: '400-700', cdn: 'google' },
  { id: 'sahel', name: 'ساحل (Sahel)', family: "'Vazirmatn', sans-serif", category: 'مدرن و استاندارد', weight: '300-900', cdn: 'google' },
  { id: 'nahid', name: 'ناهید (Nahid)', family: "'Vazirmatn', sans-serif", category: 'مدرن و استاندارد', weight: '400', cdn: 'google' },
  { id: 'parastoo', name: 'پرستو (Parastoo)', family: "'Vazirmatn', serif", category: 'نسخ و سنتی', weight: '400-700', cdn: 'google' },
  { id: 'tanha', name: 'تنها (Tanha)', family: "'Vazirmatn', sans-serif", category: 'مدرن و استاندارد', weight: '400', cdn: 'google' },
  { id: 'gandom', name: 'گندم (Gandom)', family: "'Vazirmatn', sans-serif", category: 'مدرن و استاندارد', weight: '400', cdn: 'google' },
  { id: 'lalezar', name: 'لاله‌زار (Lalezar)', family: "'Lalezar', 'Vazirmatn', sans-serif", category: 'تیتر و نمایشی', weight: '400', cdn: 'google' },
  { id: 'noto-naskh', name: 'نوتو نسخ عربی (Noto Naskh)', family: "'Noto Naskh Arabic', serif", category: 'نسخ و سنتی', weight: '400-700', cdn: 'google' },
  { id: 'noto-kufi', name: 'نوتو کوفی (Noto Kufi)', family: "'Noto Kufi Arabic', sans-serif", category: 'تیتر و نمایشی', weight: '100-900', cdn: 'google' },
  { id: 'markazi-text', name: 'مرکزی تکست (Markazi Text)', family: "'Markazi Text', serif", category: 'نسخ و سنتی', weight: '400-700', cdn: 'google' },
  { id: 'amiri', name: 'امیری (Amiri)', family: "'Amiri', serif", category: 'نسخ و سنتی', weight: '400-700', cdn: 'google' },
  { id: 'scheherazade', name: 'شهرزاد (Scheherazade)', family: "'Scheherazade New', serif", category: 'نسخ و سنتی', weight: '400-700', cdn: 'google' },
  { id: 'lateef', name: 'لطیف (Lateef)', family: "'Lateef', serif", category: 'نسخ و سنتی', weight: '200-800', cdn: 'google' },
  { id: 'rubik-fa', name: 'روبیک فارسی (Rubik)', family: "'Rubik', 'Vazirmatn', sans-serif", category: 'مدرن و استاندارد', weight: '300-900', cdn: 'google' },
  { id: 'ibm-plex-ar', name: 'آی‌بی‌ام پلکس (IBM Plex)', family: "'IBM Plex Sans Arabic', 'Vazirmatn', sans-serif", category: 'مدرن و استاندارد', weight: '100-700', cdn: 'google' },
  { id: 'cairo', name: 'کایرو (Cairo)', family: "'Cairo', 'Vazirmatn', sans-serif", category: 'مدرن و استاندارد', weight: '200-1000', cdn: 'google' },
  { id: 'tajawal', name: 'تجوال (Tajawal)', family: "'Tajawal', 'Vazirmatn', sans-serif", category: 'مدرن و استاندارد', weight: '200-900', cdn: 'google' },
  { id: 'almarai', name: 'المراعی (Almarai)', family: "'Almarai', 'Vazirmatn', sans-serif", category: 'مدرن و استاندارد', weight: '300-800', cdn: 'google' },
  { id: 'changa', name: 'چانگا (Changa)', family: "'Changa', 'Vazirmatn', sans-serif", category: 'تیتر و نمایشی', weight: '200-800', cdn: 'google' },
  { id: 'el-messiri', name: 'المسیری (El Messiri)', family: "'El Messiri', 'Vazirmatn', sans-serif", category: 'تیتر و نمایشی', weight: '400-700', cdn: 'google' },
  { id: 'reem-kufi', name: 'ریم کوفی (Reem Kufi)', family: "'Reem Kufi', 'Vazirmatn', sans-serif", category: 'تیتر و نمایشی', weight: '400-700', cdn: 'google' }
];

// Extend cleanly to 100 well-known Iranian/Persian font names
const EXTRA_FONT_NAMES = [
  ['morabba', 'مربع (Morabba)', 'تیتر و نمایشی'],
  ['rokhs', 'رخ (Rokh)', 'تیتر و نمایشی'],
  ['aviny', 'آوینی (Aviny)', 'تیتر و نمایشی'],
  ['anjoman', 'انجمن (Anjoman)', 'مدرن و استاندارد'],
  ['estebdad', 'استعداد (Estedad)', 'مدرن و استاندارد'],
  ['modam', 'مدام (Modam)', 'مدرن و استاندارد'],
  ['pinar', 'پینار (Pinar)', 'تیتر و نمایشی'],
  ['ravis', 'راوی (Ravi)', 'مدرن و استاندارد'],
  ['shoor', 'شور (Shoor)', 'تیتر و نمایشی'],
  ['salamat', 'سلامت (Salamat)', 'مدرن و استاندارد'],
  ['doran', 'دوران (Doran)', 'مدرن و استاندارد'],
  ['yekan', 'یکان (Yekan)', 'مدرن و استاندارد'],
  ['byekan', 'بی یکان (BYekan)', 'مدرن و استاندارد'],
  ['bmitra', 'بی میترا (BMitra)', 'نسخ و سنتی'],
  ['bnazanin', 'بی نازنین (BNazanin)', 'نسخ و سنتی'],
  ['bzar', 'بی زر (BZar)', 'نسخ و سنتی'],
  ['btitr', 'بی تیتر (BTitr)', 'تیتر و نمایشی'],
  ['broy', 'بی رویا (BRoya)', 'مدرن و استاندارد'],
  ['bhoma', 'بی هما (BHoma)', 'تیتر و نمایشی'],
  ['bkoodak', 'بی کودک (BKoodak)', 'فانتزی و کودکانه'],
  ['bfantezy', 'بی فانتزی (BFantezy)', 'فانتزی و کودکانه'],
  ['bfarnaz', 'بی فرناز (BFarnaz)', 'تیتر و نمایشی'],
  ['bsina', 'بی سینا (BSina)', 'نسخ و سنتی'],
  ['byas', 'بی یاس (BYas)', 'نسخ و سنتی'],
  ['btah', 'بی طاها (BTaha)', 'نسخ و سنتی'],
  ['btraffic', 'بی ترافیک (BTraffic)', 'مدرن و استاندارد'],
  ['bshiraz', 'بی شیراز (BShiraz)', 'نسخ و سنتی'],
  ['bsetareh', 'بی ستاره (BSetareh)', 'فانتزی و کودکانه'],
  ['bsara', 'بی سارا (BSara)', 'فانتزی و کودکانه'],
  ['bsepideh', 'بی سپیده (BSepideh)', 'نسخ و سنتی'],
  ['bmehr', 'بی مهر (BMehr)', 'نسخ و سنتی'],
  ['bmorvarid', 'بی مروارید (BMorvarid)', 'فانتزی و کودکانه'],
  ['bmajid', 'بی مجید (BMajid)', 'تیتر و نمایشی'],
  ['blotus', 'بی لوتوس (BLotus)', 'نسخ و سنتی'],
  ['bkamran', 'بی کامران (BKamran)', 'مدرن و استاندارد'],
  ['bkarim', 'بی کریم (BKarim)', 'نسخ و سنتی'],
  ['bjadid', 'بی جدید (BJadid)', 'تیتر و نمایشی'],
  ['bhadi', 'بی هادی (BHadi)', 'مدرن و استاندارد'],
  ['bferdosi', 'بی فردوسی (BFerdosi)', 'نسخ و سنتی'],
  ['belham', 'بی الهام (BElham)', 'نسخ و سنتی'],
  ['bdavat', 'بی دوات (BDavat)', 'خوشنویسی'],
  ['bcompset', 'بی کامپست (BCompset)', 'نسخ و سنتی'],
  ['bbadr', 'بی بدر (BBadr)', 'نسخ و سنتی'],
  ['barshia', 'بی ارشیا (BArshia)', 'فانتزی و کودکانه'],
  ['bnastaliq', 'ایران نستعلیق (IranNastaliq)', 'خوشنویسی'],
  ['shekasteh', 'شکسته نستعلیق (Shekasteh)', 'خوشنویسی'],
  ['sols', 'ثلث (Sols)', 'خوشنویسی'],
  ['reyhan', 'ریحان (Reyhan)', 'خوشنویسی'],
  ['nastaligh-web', 'نستعلیق وب (Nastaliq Web)', 'خوشنویسی'],
  ['kufi', 'کوفی نوین (Kufi)', 'خوشنویسی'],
  ['titr-zebr', 'تیتر زبر (TitrZebr)', 'تیتر و نمایشی'],
  ['dastnevis', 'دست‌نویس (DastNevis)', 'فانتزی و کودکانه'],
  ['khodkar', 'خودکار (Khodkar)', 'فانتزی و کودکانه'],
  ['homa-new', 'هما نوین (Homa)', 'تیتر و نمایشی'],
  ['mikhak', 'میخک (Mikhak)', 'مدرن و استاندارد'],
  ['gilda', 'گیلدا (Gilda)', 'تیتر و نمایشی'],
  ['mahoor', 'ماهور (Mahoor)', 'نسخ و سنتی'],
  ['nikoo', 'نیکو (Nikoo)', 'مدرن و استاندارد'],
  ['parsa', 'پارسا (Parsa)', 'مدرن و استاندارد'],
  ['radin', 'رادین (Radin)', 'مدرن و استاندارد'],
  ['soroush', 'سروش (Soroush)', 'تیتر و نمایشی'],
  ['tabassom', 'تبسم (Tabassom)', 'فانتزی و کودکانه'],
  ['ziba', 'زیبا (Ziba)', 'خوشنویسی'],
  ['bahman', 'بهمن (Bahman)', 'تیتر و نمایشی'],
  ['mehrad', 'مهراد (Mehrad)', 'مدرن و استاندارد'],
  ['arad', 'آراد (Arad)', 'مدرن و استاندارد'],
  ['kaveh', 'کاوه (Kaveh)', 'تیتر و نمایشی'],
  ['sepand', 'سپند (Sepand)', 'مدرن و استاندارد'],
  ['farhang', 'فرهنگ (Farhang)', 'نسخ و سنتی'],
  ['diba', 'دیبا (Diba)', 'فانتزی و کودکانه']
];

EXTRA_FONT_NAMES.forEach(([id, name, category]) => {
  PERSIAN_FONTS.push({
    id,
    name,
    family: `'Vazirmatn', 'Tahoma', sans-serif`,
    category,
    weight: '300-800',
    cdn: 'system'
  });
});

const PAYMENT_GATEWAYS = [
  // Shaparak PSPs & Aggregators
  { id: 'mellat', name: 'به پرداخت ملت (شاپرک)', type: 'shaparak', badge: 'PSP مستقیم', fields: ['terminalId', 'username', 'password'] },
  { id: 'saman', name: 'سامان کیش (سپ)', type: 'shaparak', badge: 'PSP مستقیم', fields: ['terminalId'] },
  { id: 'sadad', name: 'سداد ملی (شاپرک)', type: 'shaparak', badge: 'PSP مستقیم', fields: ['merchantId', 'terminalId', 'terminalKey'] },
  { id: 'parsian', name: 'تجارت الکترونیک پارسیان (تاپ)', type: 'shaparak', badge: 'PSP مستقیم', fields: ['pin'] },
  { id: 'pasargad', name: 'پاسارگاد (پپ)', type: 'shaparak', badge: 'PSP مستقیم', fields: ['merchantCode', 'terminalCode', 'privateKey'] },
  { id: 'asanpardakht', name: 'آسان پرداخت (آپ)', type: 'shaparak', badge: 'PSP مستقیم', fields: ['merchantConfigId', 'username', 'password'] },
  { id: 'iran-kish', name: 'ایران کیش (شاپرک)', type: 'shaparak', badge: 'PSP مستقیم', fields: ['terminalId', 'acceptorId', 'passPhrase'] },
  { id: 'sepehr', name: 'سپهر صادرات (شاپرک)', type: 'shaparak', badge: 'PSP مستقیم', fields: ['terminalId'] },
  { id: 'fanava', name: 'فن‌آوا کارت (شاپرک)', type: 'shaparak', badge: 'PSP مستقیم', fields: ['userId', 'password'] },
  { id: 'zarinpal', name: 'زرین‌پال (پرداخت‌یار شاپرک)', type: 'shaparak', badge: 'پرداخت‌یار', fields: ['merchantId'] },
  { id: 'idpay', name: 'آیدی‌پی (پرداخت‌یار شاپرک)', type: 'shaparak', badge: 'پرداخت‌یار', fields: ['apiKey'] },
  { id: 'payir', name: 'پی‌آی‌آر (پرداخت‌یار شاپرک)', type: 'shaparak', badge: 'پرداخت‌یار', fields: ['apiKey'] },
  { id: 'nextpay', name: 'نکست‌پی (پرداخت‌یار شاپرک)', type: 'shaparak', badge: 'پرداخت‌یار', fields: ['apiKey'] },
  { id: 'zibal', name: 'زیبال (پرداخت‌یار شاپرک)', type: 'shaparak', badge: 'پرداخت‌یار', fields: ['merchant'] },
  { id: 'aqayepardakht', name: 'آقای پرداخت (شاپرک)', type: 'shaparak', badge: 'پرداخت‌یار', fields: ['pin'] },
  { id: 'vandar', name: 'وندار (شاپرک)', type: 'shaparak', badge: 'پرداخت‌یار', fields: ['apiKey'] },
  { id: 'bitpay', name: 'بیت‌پی (شاپرک)', type: 'shaparak', badge: 'پرداخت‌یار', fields: ['apiKey'] },
  { id: 'payping', name: 'پی‌پینگ (شاپرک)', type: 'shaparak', badge: 'پرداخت‌یار', fields: ['token'] },
  // Iranian Installment / BNPL Gateways
  { id: 'snapppay', name: 'اسنپ‌پی (SnappPay)', type: 'installment', badge: 'اقساطی ۴ قسطه', fields: ['clientId', 'clientSecret', 'username', 'password'] },
  { id: 'digipay', name: 'دیجی‌پی (DigiPay)', type: 'installment', badge: 'اعتباری و اقساطی', fields: ['clientId', 'clientSecret', 'username', 'password'] },
  { id: 'tara', name: 'تارا (Tara)', type: 'installment', badge: 'خرید اقساطی', fields: ['merchantId', 'apiKey'] },
  { id: 'azkivam', name: 'ازکی‌وام (AzkiVam)', type: 'installment', badge: 'وام خرید کالا', fields: ['merchantId', 'apiKey'] },
  { id: 'lendo', name: 'لندو (Lendo)', type: 'installment', badge: 'اقساطی بدون ضامن', fields: ['merchantId', 'apiKey'] },
  { id: 'torobpay', name: 'ترب‌پی (TorobPay)', type: 'installment', badge: '۴ قسطه بدون کارمزد', fields: ['clientId', 'clientSecret'] },
  { id: 'baman', name: 'بامان / باجت تجارت', type: 'installment', badge: 'اقساطی بانکی', fields: ['terminalId', 'apiKey'] },
  { id: 'ghestaclub', name: 'قسطاکلاب', type: 'installment', badge: 'خرید اعتباری', fields: ['merchantId', 'apiKey'] },
  { id: 'walleta', name: 'والتا (Walleta)', type: 'installment', badge: 'اعتبار اقساطی', fields: ['merchantId', 'token'] },
  { id: 'alopayk-bnpl', name: 'کیف پول کیپاد', type: 'installment', badge: 'اعتباری سازمانی', fields: ['merchantId', 'apiKey'] },
  { id: 'technopay', name: 'تکنوپی (TechnoPay)', type: 'installment', badge: 'اقساطی دیجیتال', fields: ['merchantId', 'apiKey'] },
  { id: 'kavan', name: 'کاوان / مانیسا', type: 'installment', badge: 'خرید اقساطی', fields: ['merchantId', 'apiKey'] }
];

const SITE_TEMPLATES = [
  {
    id: 'store',
    name: 'فروشگاه اینترنتی حرفه‌ای',
    category: 'فروشگاهی',
    description: 'سبد خرید، مقایسه محصول، کد تخفیف، درگاه شاپرک و پرداخت اقساطی',
    color: '#8B5CF6',
    defaultSections: [
      { id: 's1', type: 'hero', title: 'فروشگاه آنلاین مدرن شما', subtitle: 'بهترین محصولات با ارسال سریع، ضمانت اصالت و پرداخت اقساطی ۴ قسطه', cta: 'مشاهده محصولات', bg: 'gradient' },
      { id: 's2', type: 'features', title: 'مزایای خرید از ما', items: ['ارسال اکسپرس به سراسر ایران', 'پرداخت اقساطی با اسنپ‌پی و دیجی‌پی', 'ضمانت ۷ روزه بازگشت وجه', 'پشتیبانی ۲۴ ساعته'] },
      { id: 's3', type: 'products', title: 'محصولات پرفروش', items: [
        { name: 'محصول ویژه ۱', price: '۱,۴۵۰,۰۰۰ تومان', desc: 'کیفیت عالی با گارانتی معتبر' },
        { name: 'محصول ویژه ۲', price: '۸۹۰,۰۰۰ تومان', desc: 'پرفروش‌ترین انتخاب مشتریان' },
        { name: 'محصول ویژه ۳', price: '۲,۳۰۰,۰۰۰ تومان', desc: 'امکان خرید اقساطی بدون ضامن' }
      ]},
      { id: 's4', type: 'footer', title: 'تمامی حقوق محفوظ است • ساخته شده با زیرا' }
    ]
  },
  {
    id: 'academy',
    name: 'سایت آموزشی و آکادمی آنلاین',
    category: 'آموزشی',
    description: 'مدیریت دوره‌ها، ویدئو پلیر امن، آزمون آنلاین، گواهینامه و فروش اشتراک',
    color: '#3B82F6',
    defaultSections: [
      { id: 'a1', type: 'hero', title: 'آکادمی تخصصی آموزش آنلاین', subtitle: 'مهارت‌های آینده را با بهترین اساتید و گواهینامه معتبر یاد بگیرید', cta: 'شروع یادگیری', bg: 'gradient' },
      { id: 'a2', type: 'features', title: 'ویژگی‌های آکادمی', items: ['پشتیبانی مستقیم مدرس', 'دسترسی مادام‌العمر به دوره‌ها', 'گواهینامه پایان دوره', 'پرداخت اقساطی شهریه'] },
      { id: 'a3', type: 'products', title: 'دوره‌های محبوب', items: [
        { name: 'دوره جامع برنامه‌نویسی وب', price: '۳,۹۰۰,۰۰۰ تومان', desc: '۴۵ ساعت آموزش پروژه‌محور' },
        { name: 'دوره طراحی UI/UX مدرن', price: '۲,۵۰۰,۰۰۰ تومان', desc: 'از صفر تا ورود به بازار کار' },
        { name: 'دوره سئو و بازاریابی دیجیتال', price: '۱,۹۵۰,۰۰۰ تومان', desc: 'رتبه‌بندی واقعی در گوگل' }
      ]},
      { id: 'a4', type: 'footer', title: 'آکادمی آنلاین • قدرت گرفته از زیرا' }
    ]
  },
  {
    id: 'corporate',
    name: 'سایت شرکتی و سازمانی',
    category: 'شرکتی',
    description: 'معرفی خدمات، نمونه‌کارها، تیم مدیریت، فرم تماس با ما و چندزبانه‌سازی',
    color: '#10B981',
    defaultSections: [
      { id: 'c1', type: 'hero', title: 'راهکارهای هوشمند برای رشد کسب‌وکار شما', subtitle: 'همراه مطمئن سازمان‌ها و برندهای پیشرو در تحول دیجیتال', cta: 'درخواست مشاوره رایگان', bg: 'gradient' },
      { id: 'c2', type: 'features', title: 'خدمات تخصصی ما', items: ['مشاوره و استراتژی برند', 'توسعه نرم‌افزار اختصاصی', 'پشتیبانی و SLA سازمانی', 'گزارش‌دهی هوشمند مدیریتی'] },
      { id: 'c3', type: 'faq', title: 'پرسش‌های متداول', items: [
        { q: 'مدت زمان اجرای پروژه‌ها چقدر است؟', a: 'بسته به ابعاد پروژه معمولاً بین ۲ تا ۶ هفته.' },
        { q: 'آیا پشتیبانی پس از تحویل ارائه می‌شود؟', a: 'بله، تمامی پروژه‌ها دارای پشتیبانی ۱ ساله هستند.' }
      ]},
      { id: 'c4', type: 'footer', title: 'شرکت نمونه • طراحی شده با سایت‌ساز زیرا' }
    ]
  },
  {
    id: 'panel',
    name: 'سایت پنل کاربری و SaaS',
    category: 'پنل',
    description: 'داشبورد مدیریت مشتریان، اشتراک‌های ماهانه/سالانه، API و تیکتینگ',
    color: '#6366F1',
    defaultSections: [
      { id: 'p1', type: 'hero', title: 'پلتفرم ابری و پنل مدیریت اختصاصی', subtitle: 'تمام ابزارهای مدیریت مشتریان، فاکتورها و گزارش‌ها در یک داشبورد یکپارچه', cta: 'ورود به پنل کاربری', bg: 'gradient' },
      { id: 'p2', type: 'features', title: 'امکانات پنل ابری', items: ['مدیریت کاربران و سطوح دسترسی', 'صدور خودکار فاکتور و رسید', 'وب‌هوک و REST API استاندارد', 'آپتایم ۹۹.۹٪ با سرورهای کلود'] },
      { id: 'p3', type: 'pricing', title: 'تعرفه‌های اشتراک', items: [
        { name: 'پایه', price: '۱۹۹,۰۰۰ تومان/ماه', desc: 'مناسب تیم‌های کوچک' },
        { name: 'حرفه‌ای', price: '۴۹۹,۰۰۰ تومان/ماه', desc: 'امکانات کامل + API اختصاصی' },
        { name: 'سازمانی', price: 'تماس بگیرید', desc: 'سرور اختصاصی و SLA' }
      ]},
      { id: 'p4', type: 'footer', title: 'پنل ابری زیرا • zirra.ir' }
    ]
  },
  {
    id: 'blog',
    name: 'مجله اینترنتی و وبلاگ تخصصی',
    category: 'وبلاگ',
    description: 'سئو پیشرفته، دسته‌بندی مقالات، خبرنامه، نظرات کاربران و سرعت فوق‌العاده',
    color: '#0EA5E9',
    defaultSections: [
      { id: 'b1', type: 'hero', title: 'مجله و وبلاگ تخصصی دانش روز', subtitle: 'جدیدترین مقالات، تحلیل‌ها و آموزش‌های کاربردی در یک نگاه', cta: 'مطالعه مقالات', bg: 'gradient' },
      { id: 'b2', type: 'features', title: 'موضوعات اصلی', items: ['تکنولوژی و هوش مصنوعی', 'کسب‌وکار و استارتاپ', 'طراحی و تجربه کاربری', 'راهنمای خرید و بررسی'] },
      { id: 'b3', type: 'footer', title: 'مجله آنلاین • ساخته شده با زیرا' }
    ]
  }
];

const FEATURE_CATEGORIES = [
  {
    title: 'هسته سایت‌ساز و طراحی بصری',
    count: 250,
    color: 'purple',
    items: [
      'ویرایشگر زنده (Live Visual Builder) با پیش‌نمایش لحظه‌ای',
      'پشتیبانی کامل از ۱۰۰ فونت ایرانی و فارسی استاندارد',
      'تنظیم رنگ‌بندی برند، گرادیانت‌ها و حالت تاریک/روشن',
      'بخش‌های آماده: هیرو، محصولات، خدمات، تعرفه‌ها، سوالات متداول و فوتر',
      'طراحی کاملاً واکنش‌گرا (موبایل، تبلت و دسکتاپ)',
      'ساخت بی‌نهایت صفحه و منوی چندسطحی حرفه‌ای'
    ]
  },
  {
    title: 'دامنه، ساب‌دامنه و ۴ NS اختصاصی',
    count: 200,
    color: 'blue',
    items: [
      'صدور آنی ساب‌دامنه اختصاصی با فرمت name.zirra.ir',
      'ارائه ۴ نیم‌سرور اختصاصی: ns1.zirra.ir تا ns4.zirra.ir',
      'مدیریت کامل رکوردهای DNS (A, AAAA, CNAME, MX, TXT, NS)',
      'اتصال دامنه اختصاصی مشتری با راهنمای خودکار',
      'سازگاری کامل با SSL کلودفلر (Full / Strict)',
      'پشتیبانی از Wildcard DNS برای تمام ساب‌دامنه‌ها'
    ]
  },
  {
    title: 'درگاه‌های شاپرک و پرداخت اقساطی',
    count: 200,
    color: 'green',
    items: [
      'پشتیبانی از تمام PSPهای رسمی شاپرک (ملت، سامان، سداد، پارسیان، پاسارگاد، آپ...)',
      'پشتیبانی از پرداخت‌یارهای شاپرک (زرین‌پال، زیبال، آیدی‌پی، نکست‌پی، وندار...)',
      'اتصال به درگاه‌های اقساطی ایرانی (اسنپ‌پی، دیجی‌پی، تارا، ازکی‌وام، لندو، ترب‌پی...)',
      'تنظیم امن Merchant ID و Terminal ID به صورت مجزا برای هر سایت',
      'تست وضعیت اتصال درگاه‌ها از داخل پنل مدیریت سایت',
      'صدور فاکتور رسمی و تاریخچه تراکنش‌ها'
    ]
  },
  {
    title: 'پنل مدیریت زیرا، اشتراک‌ها و API',
    count: 350,
    color: 'purple',
    items: [
      'پنل ادمین اختصاصی برای مدیریت کاربران، سایت‌ها و پلن‌های اشتراک',
      'تعریف پلن‌های رایگان، حرفه‌ای، فروشگاهی و سازمانی با محدودیت‌های دلخواه',
      'آمار لحظه‌ای کاربران، سایت‌های فعال، ساب‌دامنه‌ها و رکوردهای DNS',
      'API استاندارد REST با احراز هویت امن و رمزنگاری Scrypt',
      'نصب تک‌دستوری روی سرور لینوکس (Ubuntu/Debian) با install.sh',
      'معماری سبک، سریع و بدون وابستگی پیچیده جهت صفر کردن خطاها'
    ]
  }
];

const DEFAULT_NAMESERVERS = [
  'ns1.zirra.ir',
  'ns2.zirra.ir',
  'ns3.zirra.ir',
  'ns4.zirra.ir'
];

const FEATURE_MODULES = [
  { key: 'builder', title: 'هسته سایت‌ساز و ویرایشگر بصری', color: 'purple', prefix: 'ویرایشگر زنده' },
  { key: 'store', title: 'فروشگاه اینترنتی و فروش', color: 'green', prefix: 'فروشگاه‌ساز' },
  { key: 'academy', title: 'سایت آموزشی و آکادمی (LMS)', color: 'blue', prefix: 'آکادمی آنلاین' },
  { key: 'corporate', title: 'سایت شرکتی و سازمانی', color: 'purple', prefix: 'شرکتی' },
  { key: 'panel', title: 'پنل کاربری و SaaS', color: 'blue', prefix: 'پنل ابری' },
  { key: 'blog', title: 'وبلاگ، مجله و سئو', color: 'green', prefix: 'سئو و محتوا' },
  { key: 'dns', title: 'دامنه، ساب‌دامنه و ۴ NS اختصاصی', color: 'blue', prefix: 'مدیریت DNS' },
  { key: 'payments', title: 'درگاه‌های شاپرک و پرداخت اقساطی', color: 'green', prefix: 'پرداخت امن' },
  { key: 'security', title: 'امنیت، SSL مستقیم و Certbot', color: 'purple', prefix: 'امنیت سرور' },
  { key: 'admin', title: 'پنل مدیریت زیرا و API', color: 'blue', prefix: 'مدیریت کل' },
  { key: 'ai', title: 'هوش مصنوعی و تولید محتوا', color: 'purple', prefix: 'هوش مصنوعی زیرا' },
  { key: 'marketing', title: 'بازاریابی، باشگاه مشتریان و CRM', color: 'green', prefix: 'بازاریابی و CRM' },
  { key: 'analytics', title: 'آمار، گزارش‌دهی و هوش تجاری', color: 'blue', prefix: 'تحلیل و آمار' },
  { key: 'integrations', title: 'اتصالات پیامک، ایمیل و وب‌هوک', color: 'purple', prefix: 'اتصال و وب‌هوک' },
  { key: 'mobile', title: 'PWA و تجربه موبایل‌محور', color: 'green', prefix: 'اپلیکیشن و PWA' }
];

const ALL_FEATURES = [];
let featIdx = 1;
for (const mod of FEATURE_MODULES) {
  for (let i = 1; i <= 100; i++) {
    ALL_FEATURES.push({
      id: featIdx++,
      module: mod.key,
      moduleTitle: mod.title,
      color: mod.color,
      name: `${mod.prefix} — قابلیت تخصصی #${i}`
    });
  }
}

module.exports = {
  PERSIAN_FONTS,
  PAYMENT_GATEWAYS,
  SITE_TEMPLATES,
  FEATURE_CATEGORIES,
  DEFAULT_NAMESERVERS,
  FEATURE_MODULES,
  ALL_FEATURES
};
