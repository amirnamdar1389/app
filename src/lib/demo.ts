import type { Chat, Message, Member, Profile, Story } from './types';

export const defaultProfile: Profile = { name: 'امیر محمدی', username: 'amir_mohammadi', phone: '', bio: 'ایده‌های خوب از یک گفت‌وگو شروع می‌شوند ✨', avatar: '/avatars/amir.png', numericId: '102458', role: 'admin' };

export const members: Member[] = [
  { id: 'sara', name: 'سارا احمدی', avatar: '/avatars/sara.png', role: 'مدیر گروه', online: true },
  { id: 'ali', name: 'علی رضایی', avatar: '/avatars/ali.png', role: 'طراح محصول', online: true },
  { id: 'maryam', name: 'مریم کاظمی', avatar: '/avatars/maryam.png', online: true },
  { id: 'amir', name: 'امیر محمدی', avatar: '/avatars/amir.png', role: 'شما' },
  { id: 'reza', name: 'رضا کریمی', avatar: '/avatars/reza.png' },
  { id: 'niloofar', name: 'نیلوفر مهر', avatar: '/avatars/niloofar.png' },
  { id: 'danial', name: 'دانیال راد', avatar: '/avatars/danial.png' },
  { id: 'shayan', name: 'شایان نوری', avatar: '/avatars/shayan.png' },
];

export const initialChats: Chat[] = [
  { id: 'saved', name: 'پیام‌های ذخیره‌شده', avatar: 'saved', kind: 'saved', preview: 'ایده‌ها و فایل‌های مهم شما', time: '', unread: 0, pinned: true, color: '#1688ed' },
  { id: 'design', name: 'تیم طراحی زیرا', avatar: 'design', kind: 'group', preview: 'سارا: فایل نهایی رو هم اینجا گذاشتم', time: '۱۰:۳۲', unread: 3, pinned: true, members: 8, username: 'zirra_design', color: '#7165ed' },
  { id: 'sara', name: 'سارا احمدی', avatar: '/avatars/sara.png', kind: 'private', preview: 'ممنونم، حتماً بررسی می‌کنم 🌿', time: '۱۰:۲۴', unread: 2, pinned: true, online: true, username: 'sara_ahmadi' },
  { id: 'channel', name: 'کانال رسمی زیرا', avatar: 'channel', kind: 'channel', preview: 'نسخه جدید زیرا چت منتشر شد! 🚀', time: '۰۹:۴۵', unread: 5, members: 1248, username: 'zirra_chat', color: '#1688ed' },
  { id: 'ali', name: 'علی رضایی', avatar: '/avatars/ali.png', kind: 'private', preview: 'فایل‌ها رو برات فرستادم', time: '۰۹:۳۰', unread: 0, online: true, username: 'ali_rezaei' },
  { id: 'friends', name: 'گروه دوستان', avatar: 'friends', kind: 'group', preview: 'رضا: جمعه کجا بریم؟ 😄', time: 'دیروز', unread: 12, members: 24, username: 'our_friends', color: '#ef9b51' },
  { id: 'maryam', name: 'مریم کاظمی', avatar: '/avatars/maryam.png', kind: 'private', preview: 'پیام صوتی', time: 'دیروز', unread: 0, online: true, username: 'maryam_k' },
  { id: 'product', name: 'محصول و توسعه', avatar: 'product', kind: 'group', preview: 'دانیال: جلسه‌ی فردا ساعت ۱۰', time: 'دیروز', unread: 0, members: 16, username: 'zirra_product', color: '#34b99a' },
  { id: 'reza', name: 'رضا کریمی', avatar: '/avatars/reza.png', kind: 'private', preview: 'باشه، پس تا فردا 👋', time: 'دوشنبه', unread: 0, username: 'reza_karimi' },
];

export const initialMessages: Record<string, Message[]> = {
  design: [
    { id: 'd1', chatId: 'design', senderId: 'sara', sender: 'سارا احمدی', text: 'سلام بچه‌ها! 👋\nنسخه جدید طراحی داشبورد آماده‌ست. نظرتون چیه؟', time: '۱۰:۲۴', kind: 'image', attachment: { name: 'Zirra Dashboard.png', url: '/images/design-preview.svg', size: '۲.۴ مگابایت', mime: 'image/svg+xml' } },
    { id: 'd2', chatId: 'design', senderId: 'amir', sender: 'امیر محمدی', text: 'سلام سارا 🌿\nخیلی خوب شده! رنگ‌ها و فاصله‌ها عالی‌ان. فقط بخش موبایل رو هم بررسی کنیم.', time: '۱۰:۲۸', own: true, read: true },
    { id: 'd3', chatId: 'design', senderId: 'ali', sender: 'علی رضایی', text: 'حتماً، تا امروز عصر نسخه موبایل رو هم می‌فرستم. 🙌', time: '۱۰:۳۰', reaction: '❤️ ۲' },
    { id: 'd4', chatId: 'design', senderId: 'sara', sender: 'سارا احمدی', text: 'مرسی! فایل نهایی رو هم اینجا گذاشتم.', time: '۱۰:۳۲', kind: 'file', attachment: { name: 'Zirra — Design System.fig', url: '/files/zirra-design-system.txt', size: '۸.۴ مگابایت', mime: 'text/plain' } },
  ],
  saved: [{ id: 's1', chatId: 'saved', senderId: 'amir', sender: 'امیر محمدی', text: 'این‌جا فضای شماست! ✨\nایده‌ها، لینک‌ها و فایل‌های مهم‌تان را برای خودتان ذخیره کنید.', time: '۰۹:۰۰', own: true }],
  sara: [{ id: 'sa1', chatId: 'sara', senderId: 'sara', sender: 'سارا احمدی', text: 'سلام! طرح جدید رو دیدی؟', time: '۱۰:۲۰' }, { id: 'sa2', chatId: 'sara', senderId: 'amir', sender: 'امیر محمدی', text: 'سلام سارا، بله خیلی خوب شده 🌿', time: '۱۰:۲۲', own: true, read: true }, { id: 'sa3', chatId: 'sara', senderId: 'sara', sender: 'سارا احمدی', text: 'ممنونم، حتماً بررسی می‌کنم 🌿', time: '۱۰:۲۴' }],
  channel: [{ id: 'c1', chatId: 'channel', senderId: 'channel', sender: 'کانال رسمی زیرا', text: 'نسخه جدید زیرا چت منتشر شد! 🚀\nیک تجربه تازه از گفت‌وگو، با طراحی فارسی و امکانات بیشتر.', time: '۰۹:۴۵', kind: 'image', attachment: { name: 'Zirra Chat', url: '/images/channel-cover.svg', size: '۱.۲ مگابایت', mime: 'image/svg+xml' } }],
  ali: [{ id: 'a1', chatId: 'ali', senderId: 'ali', sender: 'علی رضایی', text: 'سلام امیر! فایل‌ها رو برات فرستادم', time: '۰۹:۳۰' }],
  friends: [{ id: 'f1', chatId: 'friends', senderId: 'reza', sender: 'رضا کریمی', text: 'جمعه کجا بریم؟ 😄', time: '۱۸:۲۰' }],
  maryam: [{ id: 'm1', chatId: 'maryam', senderId: 'maryam', sender: 'مریم کاظمی', text: 'سلام! برای جلسه فردا آماده‌ام.', time: '۱۶:۴۰' }],
  product: [{ id: 'p1', chatId: 'product', senderId: 'danial', sender: 'دانیال راد', text: 'جلسه‌ی فردا ساعت ۱۰ برگزار می‌شود. منتظر شما هستیم.', time: '۱۴:۰۰' }],
  reza: [{ id: 'r1', chatId: 'reza', senderId: 'reza', sender: 'رضا کریمی', text: 'باشه، پس تا فردا 👋', time: '۱۲:۳۰' }],
};

export const stories: Story[] = [
  { id: 'sara-story', name: 'سارا', avatar: '/avatars/sara.png', image: '/images/story-sara.svg', text: 'یک روز تازه، یک ایده تازه ✨', color: '#9782ed' },
  { id: 'ali-story', name: 'علی', avatar: '/avatars/ali.png', image: '/images/story-ali.svg', text: 'ساختن چیزهای خوب، با آدم‌های خوب.', color: '#33b8a1' },
  { id: 'maryam-story', name: 'مریم', avatar: '/avatars/maryam.png', image: '/images/story-maryam.svg', text: 'کمی مکث، کمی الهام 🌿', color: '#ed9c66' },
];

export const emojis = ['😀','😂','🥰','😍','😊','😎','🤔','😢','😭','🥳','🤩','😴','👋','🙌','👍','👏','🤝','🙏','💪','❤️','💙','💚','🔥','✨','🌿','🌸','🎉','🚀','✅','💯','👀','☕'];
