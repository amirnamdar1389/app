#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
زیرا | آموزش برنامه‌نویسی رایگان
اسکریپت تولیدکنندهٔ آموزش‌ها، صفحات دسته‌بندی، داده‌های جاوااسکریپت، نقشه سایت و robots.txt

اجرا:
    python3 generate.py
"""
import json
import os
import random
from datetime import date, timedelta

BASE = os.path.dirname(os.path.abspath(__file__))
SITE = "https://zira.example.com"  # ← دامنهٔ خود را اینجا جایگزین کنید
SITE_NAME = "زیرا | آموزش برنامه‌نویسی رایگان"

random.seed(42)

# ============================================================
# دسته‌بندی‌ها و موضوع‌ها
# ============================================================
CATEGORIES = {
    "python": {
        "fa": "پایتون", "en": "Python", "icon": "🐍", "color": "#3776ab",
        "desc": "محبوب‌ترین زبان برای شروع برنامه‌نویسی، هوش مصنوعی و اتوماسیون.",
        "lang": "python",
        "code": '''# مثال: %%TOPIC%% در پایتون
def greet(name):
    """تابع ساده برای سلام کردن"""
    return f"سلام، {name}! به زیرا خوش آمدید."

# استفاده از تابع
message = greet("برنامه‌نویس")
print(message)

# حلقه و لیست
skills = ["پایتون", "%%TOPIC%%", "پروژه عملی"]
for skill in skills:
    print(f"- {skill}")''',
        "topics": ["متغیرها", "حلقه‌ها", "توابع", "لیست‌ها", "دیکشنری‌ها", "کلاس‌ها و شی‌گرایی",
                   "مدیریت خطا", "کار با فایل‌ها", "ماژول‌ها", "دکوراتورها", "جنریتورها",
                   "برنامه‌نویسی ناهمزمان", "وب اسکریپینگ", "ساخت API", "کار با دیتابیس",
                   "تست‌نویسی", "محیط مجازی و venv", "مدیریت پکیج‌ها با pip", "پردازش تصویر",
                   "علم داده با pandas", "رسم نمودار با matplotlib", "اتوماسیون با selenium",
                   "ساخت ربات تلگرام", "بازی‌سازی با pygame", "ساخت وب با Flask"],
    },
    "javascript": {
        "fa": "جاوااسکریپت", "en": "JavaScript", "icon": "🟨", "color": "#f7df1e",
        "desc": "زبان اصلی وب؛ صفحات تعاملی، اپ‌های مدرن و فرانت‌اند حرفه‌ای.",
        "lang": "javascript",
        "code": '''// مثال: %%TOPIC%% در جاوااسکریپت
const skills = ["جاوااسکریپت", "%%TOPIC%%", "پروژه عملی"];

// تابع پیکانی
const greet = (name) => `سلام، ${name}! به زیرا خوش آمدید.`;
console.log(greet("برنامه‌نویس"));

// کار با آرایه
skills.forEach((skill, index) => {
  console.log(`${index + 1}. ${skill}`);
});''',
        "topics": ["متغیرها و انواع داده", "توابع", "آرایه‌ها", "آبجکت‌ها", "کار با DOM",
                   "رویدادها (Events)", "Fetch API", "Promise", "Async و Await", "ES6",
                   "ماژول‌ها", "کلاس‌ها", "مدیریت خطا", "حافظه و Garbage Collection",
                   "LocalStorage", "وب‌سوکت", "ساخت بازی ساده", "اعتبارسنجی فرم‌ها",
                   "انیمیشن در وب", "Canvas", "تست با Jest", "TypeScript مقدماتی",
                   "الگوهای طراحی", "بهینه‌سازی عملکرد", "پروژه عملی فروشگاه"],
    },
    "html-css": {
        "fa": "HTML و CSS", "en": "HTML & CSS", "icon": "🎨", "color": "#e34f26",
        "desc": "اسکلت و زیبایی وب؛ ساخت صفحات مدرن، رسپانسیو و چشم‌نواز.",
        "lang": "css",
        "code": '''/* مثال: %%TOPIC%% با CSS */
.card {
  background: linear-gradient(135deg, #7c5cff, #22d3ee);
  border-radius: 18px;
  padding: 24px;
  color: #fff;
  transition: transform .3s ease;
}

.card:hover {
  transform: translateY(-6px);
}

/* چیدمان با Flexbox */
.container {
  display: flex;
  gap: 16px;
  justify-content: center;
  align-items: center;
}''',
        "topics": ["تگ‌های اصلی HTML", "فرم‌ها در HTML", "Flexbox", "CSS Grid", "طراحی رسپانسیو",
                   "انیمیشن و ترنزیشن", "متغیرهای CSS", "سایه‌ها و گرادیان‌ها", "فونت‌ها و تایپوگرافی",
                   "سئو در HTML", "دسترسی‌پذیری (Accessibility)", "Tailwind CSS", "Bootstrap",
                   "Sass", "طراحی کارت", "منوی ناوبری", "اسلایدر", "مودال و پاپ‌آپ",
                   "تم تاریک (Dark Mode)", "صفحه‌بندی چاپ", "پوزیشن‌ها", "Pseudo-classها",
                   "مدیا کوئری", "طراحی لندینگ پیج", "پروژه عملی وب‌سایت شخصی"],
    },
    "react": {
        "fa": "ری‌اکت", "en": "React", "icon": "⚛️", "color": "#61dafb",
        "desc": "ساخت رابط‌های کاربری مدرن و سریع با محبوب‌ترین کتابخانهٔ فرانت‌اند.",
        "lang": "jsx",
        "code": '''// مثال: %%TOPIC%% در ری‌اکت
import { useState } from "react";

function Counter() {
  const [count, setCount] = useState(0);

  return (
    <div className="counter">
      <h2>شمارنده: {count}</h2>
      <button onClick={() => setCount(count + 1)}>
        افزایش
      </button>
    </div>
  );
}

export default Counter;''',
        "topics": ["کامپوننت‌ها", "JSX", "Props", "State", "هوک‌ها (Hooks)", "useEffect",
                   "useState", "Context API", "React Router", "فرم‌ها در ری‌اکت",
                   "دریافت داده (Fetch)", "مدیریت state با Redux", "Zustand",
                   "تست کامپوننت", "بهینه‌سازی عملکرد", "ساخت پروژه کامل", "TypeScript در ری‌اکت",
                   "Next.js", "رندر سمت سرور (SSR)", "استایل‌دهی در ری‌اکت",
                   "مدیریت خطا", "Custom Hooks", "دیپلوی پروژه", "پروژه عملی فروشگاه آنلاین",
                   "پروژه عملی داشبورد مدیریت"],
    },
    "nodejs": {
        "fa": "نود.جی‌اس", "en": "Node.js", "icon": "🟢", "color": "#339933",
        "desc": "ساخت بک‌اند سریع و مقیاس‌پذیر با جاوااسکریپت در سمت سرور.",
        "lang": "javascript",
        "code": '''// مثال: %%TOPIC%% در نود.جی‌اس
const express = require("express");
const app = express();
const PORT = 3000;

// مسیر اصلی
app.get("/", (req, res) => {
  res.json({ message: "سلام از زیرا!", topic: "%%TOPIC%%" });
});

// شروع سرور
app.listen(PORT, () => {
  console.log(`سرور روی پورت ${PORT} در حال اجراست`);
});''',
        "topics": ["نصب و راه‌اندازی", "ماژول‌ها", "Express", "ساخت REST API", "احراز هویت JWT",
                   "دیتابیس MongoDB", "دیتابیس PostgreSQL", "آپلود فایل", "وب‌سوکت",
                   "تست API", "امنیت در نود", "کش و Redis", "صف‌ها (Queues)",
                   "میکروسرویس", "GraphQL", "اعتبارسنجی داده‌ها", "لاگ‌گیری",
                   "دیپلوی پروژه", "PM2", "ساخت CLI", "پردازش فایل", "ارسال ایمیل",
                   "درگاه پرداخت", "پروژه عملی بلاگ", "پروژه عملی فروشگاه"],
    },
    "java": {
        "fa": "جاوا", "en": "Java", "icon": "☕", "color": "#ed8b00",
        "desc": "زبان قدرتمند و پایدار برای اپ‌های سازمانی، اندروید و بک‌اند.",
        "lang": "java",
        "code": '''// مثال: %%TOPIC%% در جاوا
public class Main {
    public static void main(String[] args) {
        String[] skills = {"جاوا", "%%TOPIC%%", "پروژه عملی"};

        for (String skill : skills) {
            System.out.println("- " + skill);
        }

        System.out.println("سلام! به زیرا خوش آمدید.");
    }
}''',
        "topics": ["نصب JDK", "متغیرها", "حلقه‌ها", "کلاس‌ها", "ارث‌بری", "اینترفیس",
                   "کالکشن‌ها", "Generics", "مدیریت Exception", "کار با فایل‌ها",
                   "Thread و همروندی", "JDBC", "Spring Boot", "ساخت REST API",
                   "JPA و Hibernate", "تست با JUnit", "Maven", "Gradle", "Stream API",
                   "Lambda", "Enum", "Record", "سوکت و شبکه", "ساخت بازی ساده",
                   "پروژه عملی سیستم مدیریت"],
    },
    "cpp": {
        "fa": "سی‌پلاس‌پلاس", "en": "C++", "icon": "⚙️", "color": "#00599c",
        "desc": "زبان سریع و قدرتمند برای بازی‌سازی، سیستم‌ها و برنامه‌های سنگین.",
        "lang": "cpp",
        "code": '''// مثال: %%TOPIC%% در سی‌پلاس‌پلاس
#include <iostream>
#include <vector>
#include <string>

int main() {
    std::vector<std::string> skills = {"C++", "%%TOPIC%%", "پروژه عملی"};

    for (const auto& skill : skills) {
        std::cout << "- " << skill << std::endl;
    }

    std::cout << "سلام! به زیرا خوش آمدید." << std::endl;
    return 0;
}''',
        "topics": ["نصب و کامپایل", "متغیرها", "حلقه‌ها", "توابع", "آرایه‌ها", "پوینترها",
                   "ارجاع‌ها (Reference)", "کلاس‌ها", "ارث‌بری", "قالب‌ها (Template)",
                   "کتابخانه STL", "وکتورها", "مپ‌ها", "کار با فایل‌ها", "مدیریت Exception",
                   "مدیریت حافظه", "مولتی‌تردینگ", "الگوریتم‌های مرتب‌سازی",
                   "ساختمان داده", "بازی‌سازی", "OpenGL مقدماتی", "تست‌نویسی",
                   "بهینه‌سازی کد", "کار با رشته‌ها", "پروژه عملی بازی حدس عدد"],
    },
    "php": {
        "fa": "پی‌اچ‌پی", "en": "PHP", "icon": "🐘", "color": "#777bb4",
        "desc": "زبان محبوب وب برای ساخت سایت‌های داینامیک و سیستم‌های مدیریت محتوا.",
        "lang": "php",
        "code": '''<?php
// مثال: %%TOPIC%% در پی‌اچ‌پی
$skills = ["PHP", "%%TOPIC%%", "پروژه عملی"];

foreach ($skills as $index => $skill) {
    echo ($index + 1) . ". " . $skill . PHP_EOL;
}

echo "سلام! به زیرا خوش آمدید.";
?>''',
        "topics": ["نصب XAMPP", "متغیرها", "آرایه‌ها", "توابع", "فرم‌ها", "کوکی و سشن",
                   "کار با فایل‌ها", "برنامه‌نویسی شی‌گرا", "دیتابیس MySQL", "PDO",
                   "امنیت در PHP", "ساخت CMS", "لاراول مقدماتی", "ساخت REST API",
                   "آپلود فایل", "ارسال ایمیل", "درگاه پرداخت", "کش و بهینه‌سازی",
                   "تست‌نویسی", "ساخت فروشگاه آنلاین", "احراز هویت", "اعتبارسنجی فرم‌ها",
                   "پروژه عملی وبلاگ", "پروژه عملی سیستم رزرو", "دیپلوی پروژه"],
    },
    "sql": {
        "fa": "اس‌کیو‌ال", "en": "SQL", "icon": "🗄️", "color": "#336791",
        "desc": "زبان استاندارد کار با دیتابیس؛ قلب هر اپلیکیشن داده‌محور.",
        "lang": "sql",
        "code": '''-- مثال: %%TOPIC%% در SQL
CREATE TABLE users (
    id INT PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150) UNIQUE
);

INSERT INTO users (name, email)
VALUES ('برنامه‌نویس زیرا', 'hello@zira.example.com');

SELECT * FROM users
WHERE name LIKE '%برنامه‌نویس%'
ORDER BY id DESC;''',
        "topics": ["نصب MySQL", "ساخت دیتابیس", "ساخت جدول", "درج داده", "SELECT",
                   "WHERE", "JOIN", "GROUP BY", "ORDER BY", "توابع تجمیعی",
                   "زیرکوئری", "ایندکس", "نرمال‌سازی", "تراکنش‌ها", "View",
                   "Stored Procedure", "Trigger", "PostgreSQL", "SQLite",
                   "بهینه‌سازی کوئری", "امنیت دیتابیس", "بکاپ و بازیابی",
                   "طراحی ERD", "کار با SQL در پایتون", "پروژه عملی سیستم فروشگاه"],
    },
    "git": {
        "fa": "گیت و گیت‌هاب", "en": "Git & GitHub", "icon": "🌿", "color": "#f05032",
        "desc": "مدیریت نسخهٔ کد و همکاری تیمی؛ مهارتی که هر برنامه‌نویس لازم دارد.",
        "lang": "bash",
        "code": '''# مثال: %%TOPIC%% با گیت
git init
git add .
git commit -m "شروع پروژه زیرا"

# ساخت برنچ جدید
git checkout -b feature/%%TOPIC%%

# ارسال به گیت‌هاب
git remote add origin https://github.com/you/repo.git
git push -u origin main''',
        "topics": ["نصب گیت", "ساخت ریپو", "Commit", "Branch", "Merge", "Rebase",
                   "Stash", "Remote", "Push و Pull", "گیت‌هاب", "گیت‌لب", "Fork",
                   "Pull Request", "حل تعارض", ".gitignore", "Tag", "Cherry-pick",
                   "Submodule", "Git Flow", "GitHub Actions", "مفاهیم گیت",
                   "دستورات پرکاربرد", "کار تیمی با گیت", "دیپلوی با گیت", "ترفندهای حرفه‌ای"],
    },
    "flutter": {
        "fa": "فلاتر", "en": "Flutter", "icon": "🦋", "color": "#02569b",
        "desc": "ساخت اپ موبایل زیبا برای اندروید و iOS با یک کدبیس.",
        "lang": "dart",
        "code": '''// مثال: %%TOPIC%% در فلاتر
import 'package:flutter/material.dart';

void main() => runApp(const MyApp());

class MyApp extends StatelessWidget {
  const MyApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      home: Scaffold(
        appBar: AppBar(title: const Text('زیرا')),
        body: const Center(
          child: Text('سلام! به زیرا خوش آمدید.'),
        ),
      ),
    );
  }
}''',
        "topics": ["نصب فلاتر", "زبان Dart مقدماتی", "ویجت‌ها", "Layout", "مدیریت State",
                   "Navigation", "فرم‌ها", "اتصال به API", "Firebase", "انیمیشن",
                   "طراحی رسپانسیو", "تم و استایل", "ذخیره‌سازی محلی", "نوتیفیکیشن",
                   "تست اپ", "ساخت اپ فروشگاهی", "ساخت اپ چت", "نقشه و لوکیشن",
                   "دوربین", "دیپلوی اندروید", "دیپلوی iOS", "پکیج‌های مفید",
                   "پروژه عملی اپ لیست کار", "بهینه‌سازی عملکرد", "انتشار در گوگل‌پلی"],
    },
    "ai": {
        "fa": "هوش مصنوعی", "en": "AI & ML", "icon": "🤖", "color": "#a855f7",
        "desc": "یادگیری ماشین و عمیق؛ ساخت مدل‌های هوشمند و چت‌بات.",
        "lang": "python",
        "code": '''# مثال: %%TOPIC%% در هوش مصنوعی
import numpy as np

# ساخت دادهٔ نمونه
data = np.array([1, 2, 3, 4, 5])
print("میانگین:", data.mean())
print("واریانس:", data.var())

# یک مدل سادهٔ رگرسیون خطی
X = np.array([1, 2, 3, 4, 5])
y = 2 * X + 1  # y = 2x + 1
print("پیش‌بینی برای x=6:", 2 * 6 + 1)''',
        "topics": ["مفاهیم هوش مصنوعی", "یادگیری ماشین", "یادگیری عمیق", "شبکه‌های عصبی",
                   "پایتون برای هوش مصنوعی", "NumPy", "Pandas", "Matplotlib",
                   "Scikit-learn", "TensorFlow", "PyTorch", "پردازش تصویر",
                   "پردازش زبان طبیعی", "ساخت چت‌بات", "رگرسیون", "طبقه‌بندی",
                   "خوشه‌بندی", "بینایی ماشین", "تشخیص چهره", "پیش‌بینی داده",
                   "مدل‌های زبانی", "مهندسی پرامپت", "ساخت پروژه عملی", "ارزیابی مدل",
                   "دیپلوی مدل"],
    },
}

# ============================================================
# الگوهای عنوان
# ============================================================
PATTERNS = [
    ("آموزش {topic} در {cat} — راهنمای کامل",
     "در این آموزش رایگان از زیرا، {topic} در {cat} را به‌صورت کامل و قدم‌به‌قدم یاد می‌گیرید. اگر تازه شروع کرده‌اید یا می‌خواهید دانش‌تان را عمیق‌تر کنید، این آموزش برای شماست."),
    ("{topic} در {cat} — از صفر تا صد",
     "آموزش {topic} در {cat} را از صفر شروع می‌کنیم و تا رسیدن به سطح حرفه‌ای پیش می‌رویم. در این مسیر، مفاهیم پایه را با مثال‌های واقعی و کدهای قابل اجرا یاد می‌گیرید."),
    ("پروژه عملی: ساخت {topic} با {cat}",
     "بهترین راه یادگیری {topic} در {cat}، ساختن است! در این آموزش پروژه‌محور، قدم‌به‌قدم یک پروژهٔ واقعی می‌سازیم و در مسیر، همهٔ مفاهیم لازم را یاد می‌گیرید."),
    ("{topic} در {cat} برای مبتدیان — قدم به قدم",
     "اگر مبتدی هستید، نگران نباشید! این آموزش {topic} در {cat} مخصوص مبتدیان نوشته شده؛ با زبانی ساده، مثال‌های فراوان و تمرین‌های عملی، از همان روز اول شروع می‌کنید."),
]

LEVELS = ["مبتدی", "متوسط", "پیشرفته"]

LEARN_POINTS = [
    "مفاهیم پایه و اصلی {topic} در {cat} را به‌صورت عمیق یاد بگیرید",
    "با مثال‌های واقعی و کدهای قابل اجرا تمرین کنید",
    "اشتباهات رایج مبتدیان در {topic} را بشناسید و از آن‌ها دوری کنید",
    "بهترین روش‌ها (Best Practices) در {cat} را بیاموزید",
    "یک پروژهٔ عملی بسازید و آن را در رزومه‌تان بگذارید",
]

STEPS = [
    "محیط کار را آماده کنید و ابزارهای لازم را نصب کنید",
    "مفاهیم پایهٔ {topic} را با مثال‌های ساده یاد بگیرید",
    "کد نمونهٔ این آموزش را اجرا و تغییر دهید",
    "تمرین‌های عملی را انجام دهید و خروجی را بررسی کنید",
    "پروژهٔ نهایی را بسازید و آن را با دیگران به اشتراک بگذارید",
]

TIPS = [
    "هر روز کمی تمرین کنید؛ تداوم مهم‌تر از مدت طولانی است.",
    "کدهای این آموزش را خودتان بنویسید و تغییر دهید، فقط کپی نکنید.",
    "اگر جایی گیر کردید، اول خطا را بخوانید و در مستندات جستجو کنید.",
]

FAQS = [
    ("برای یادگیری {topic} در {cat} چه پیش‌نیازی لازم است؟",
     "برای شروع این آموزش فقط به یک کامپیوتر و علاقه به یادگیری نیاز دارید. اگر با مفاهیم پایهٔ {cat} آشنا باشید، یادگیری سریع‌تر می‌شود؛ اما آموزش طوری طراحی شده که مبتدیان هم بتوانند از آن استفاده کنند."),
    ("آیا این آموزش رایگان است؟",
     "بله، همهٔ آموزش‌های زیرا از جمله این آموزش کاملاً رایگان است و برای همیشه رایگان می‌ماند."),
    ("بعد از این آموزش چه کار کنم؟",
     "پیشنهاد می‌کنیم آموزش‌های بعدی همین مسیر را در زیرا دنبال کنید و در کنار آن، یک پروژهٔ شخصی بسازید. ساختن پروژه، بهترین راه تثبیت یادگیری است."),
]

CONCLUSION = ("در این آموزش، {topic} در {cat} را به‌صورت کامل یاد گرفتید؛ از مفاهیم پایه تا اجرای کد و ساخت پروژه. "
              "حالا نوبت شماست که تمرین کنید و پروژهٔ خودتان را بسازید. آموزش‌های بعدی این مسیر را در زیرا دنبال کنید و به جمع برنامه‌نویسان بپیوندید. موفق باشید! 🚀")


def esc(s):
    return (s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
             .replace('"', "&quot;"))


def fa_num(n):
    return str(n).translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹"))


def build_articles():
    articles = []
    idx = 0
    for cat_slug, cat in CATEGORIES.items():
        for i, topic in enumerate(cat["topics"]):
            for pi, (title_tpl, intro_tpl) in enumerate(PATTERNS):
                idx += 1
                title = title_tpl.format(topic=topic, cat=cat["fa"])
                intro = intro_tpl.format(topic=topic, cat=cat["fa"])
                level = LEVELS[(i + pi) % 3]
                minutes = 5 + ((idx * 7) % 11)
                day = date(2024, 1, 1) + timedelta(days=(idx * 13) % 700)
                code = cat["code"].replace("%%TOPIC%%", topic)
                articles.append({
                    "id": idx,
                    "slug": f"{cat_slug}-{i * 4 + pi + 1:03d}",
                    "title": title,
                    "cat": cat_slug,
                    "catFa": cat["fa"],
                    "level": level,
                    "time": minutes,
                    "date": day.isoformat(),
                    "desc": intro,
                    "tags": [cat["fa"], topic, level, "آموزش رایگان"],
                    "popular": (i % 5 == 0 and pi == 0),
                    "topic": topic,
                    "intro": intro,
                    "code": code,
                    "lang": cat["lang"],
                })
    return articles


def code_html(code):
    """هایلایت سادهٔ کد برای نمایش."""
    out = []
    for line in code.split("\n"):
        e = esc(line)
        # کامنت‌ها
        if e.lstrip().startswith("#") or e.lstrip().startswith("//") or e.lstrip().startswith("--"):
            out.append(f'<span class="tok-c">{e}</span>')
        else:
            out.append(e)
    return "\n".join(out)


ARTICLE_TPL = """<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{title} | زیرا — آموزش برنامه‌نویسی رایگان</title>
<meta name="description" content="{desc}">
<meta name="keywords" content="{keywords}">
<meta name="robots" content="index, follow">
<link rel="canonical" href="{SITE}/articles/{slug}.html">
<meta property="og:type" content="article">
<meta property="og:locale" content="fa_IR">
<meta property="og:site_name" content="{SITE_NAME}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{SITE}/articles/{slug}.html">
<meta name="twitter:card" content="summary">
<meta name="theme-color" content="#070b14">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' rx='22' fill='%237c5cff'/><text x='50' y='68' font-size='52' text-anchor='middle' fill='white' font-family='sans-serif' font-weight='bold'>Z</text></svg>">
<script type="application/ld+json">
{{"@context":"https://schema.org","@type":"Article","headline":"{title_json}","description":"{desc_json}","inLanguage":"fa","author":{{"@type":"Organization","name":"زیرا"}},"publisher":{{"@type":"Organization","name":"زیرا | آموزش برنامه‌نویسی رایگان"}},"datePublished":"{date}","dateModified":"{date}"}}
</script>
<link rel="stylesheet" href="../assets/css/style.css">
</head>
<body>
<div id="progress-bar"></div>

<header class="site-header">
  <div class="container header-inner">
    <a class="logo" href="../index.html"><span class="logo-badge">Z</span><span>زیرا<small>آموزش برنامه‌نویسی رایگان</small></span></a>
    <nav class="main-nav" aria-label="ناوبری اصلی">
      <a href="../index.html">خانه</a>
      <a href="../tutorials.html">همه آموزش‌ها</a>
      <a href="../categories.html">دسته‌بندی‌ها</a>
      <a href="../faq.html">سوالات متداول</a>
      <a href="../about.html">درباره ما</a>
      <a href="../contact.html">تماس</a>
    </nav>
    <a class="header-cta" href="../tutorials.html">شروع یادگیری 🚀</a>
    <button class="menu-toggle" aria-label="منو">☰</button>
  </div>
</header>

<main class="container">
  <nav class="breadcrumb" aria-label="مسیر صفحه">
    <a href="../index.html">خانه</a><span class="sep">‹</span>
    <a href="../categories.html">دسته‌بندی‌ها</a><span class="sep">‹</span>
    <a href="../categories/{cat}.html">{catFa}</a><span class="sep">‹</span>
    <span>{title}</span>
  </nav>

  <div class="article-head">
    <div class="tut-meta">
      <span class="tag" style="--cat-color:{color}">{catFa}</span>
      <span class="tag level">سطح: {level}</span>
    </div>
    <h1>{title}</h1>
    <div class="article-meta">
      <span>📅 انتشار: {dateFa}</span>
      <span>⏱ زمان مطالعه: {timeFa} دقیقه</span>
      <span>🏷 {tags}</span>
    </div>
  </div>

  <div class="article-layout">
    <article class="article-content">
      <p>{intro}</p>
      <p>در دنیای امروز، تسلط بر {topic} در {catFa} یکی از مهارت‌های کلیدی هر برنامه‌نویس است. در این آموزش رایگان از زیرا، بدون هیچ پیش‌زمینهٔ پیچیده‌ای، قدم‌به‌قدم جلو می‌رویم تا در پایان، با اعتمادبه‌نفس بتوانید از این مهارت در پروژه‌های واقعی استفاده کنید.</p>

      <h2 id="learn">🎯 در این آموزش چه می‌آموزید؟</h2>
      <ul>
{learn_items}
      </ul>

      <h2 id="example">💻 مثال عملی</h2>
      <p>بیایید با یک مثال ساده و کاربردی شروع کنیم. کد زیر، نمونه‌ای از {topic} در {catFa} است؛ آن را اجرا کنید و خروجی را ببینید:</p>
      <div class="code-block">
        <div class="code-head"><span>{lang}</span><button class="copy-btn">کپی کد</button></div>
        <pre><code>{code}</code></pre>
      </div>

      <h2 id="steps">🪜 قدم‌به‌قدم تا تسلط</h2>
      <ol>
{steps_items}
      </ol>

      <div class="callout">💡 <strong>نکتهٔ مهم:</strong> یادگیری {topic} در {catFa} یک شبه اتفاق نمی‌افتد؛ اما با تمرین روزانه و ساختن پروژه، خیلی زود به نتیجه می‌رسید. هر خط کد را خودتان بنویسید و آزمایش کنید.</div>

      <h2 id="tips">⭐ نکته‌های حرفه‌ای</h2>
      <ul>
{tips_items}
      </ul>

      <h2 id="faq">❓ سوالات متداول</h2>
{faq_items}

      <h2 id="conclusion">✅ جمع‌بندی</h2>
      <p>{conclusion}</p>

      <div class="share-box">
        <button id="share-btn">🔗 اشتراک‌گذاری این آموزش</button>
        <a href="../categories/{cat}.html">مشاهده همه آموزش‌های {catFa} ←</a>
      </div>
    </article>

    <aside class="toc">
      <h4>📑 فهرست این آموزش</h4>
      <a href="#learn">در این آموزش چه می‌آموزید؟</a>
      <a href="#example">مثال عملی</a>
      <a href="#steps">قدم‌به‌قدم تا تسلط</a>
      <a href="#tips">نکته‌های حرفه‌ای</a>
      <a href="#faq">سوالات متداول</a>
      <a href="#conclusion">جمع‌بندی</a>
    </aside>
  </div>

  <div class="prev-next">
{prev_next}
  </div>

  <h2 style="font-size:1.4rem;font-weight:900;margin:30px 0 18px">آموزش‌های مرتبط</h2>
  <div class="related-grid">
{related}
  </div>
</main>

<footer class="site-footer">
  <div class="container">
    <div class="footer-grid">
      <div class="footer-about">
        <a class="logo" href="../index.html"><span class="logo-badge">Z</span><span>زیرا<small>آموزش برنامه‌نویسی رایگان</small></span></a>
        <p>مرجع آموزش رایگان برنامه‌نویسی با بیش از ۱۰۰۰ آموزش و مقالهٔ پروژه‌محور.</p>
      </div>
      <div>
        <h4>دسترسی سریع</h4>
        <a href="../tutorials.html">همه آموزش‌ها</a>
        <a href="../categories.html">دسته‌بندی‌ها</a>
        <a href="../faq.html">سوالات متداول</a>
        <a href="../about.html">درباره ما</a>
        <a href="../contact.html">تماس با ما</a>
      </div>
      <div>
        <h4>مسیرهای محبوب</h4>
        <a href="../categories/python.html">آموزش پایتون</a>
        <a href="../categories/javascript.html">آموزش جاوااسکریپت</a>
        <a href="../categories/react.html">آموزش ری‌اکت</a>
        <a href="../categories/ai.html">آموزش هوش مصنوعی</a>
        <a href="../categories/flutter.html">آموزش فلاتر</a>
      </div>
      <div>
        <h4>منابع</h4>
        <a href="../sitemap.xml">نقشه سایت</a>
        <a href="../robots.txt">robots.txt</a>
        <a href="../faq.html">راهنمای شروع</a>
        <a href="../contact.html">پیشنهاد آموزش جدید</a>
      </div>
    </div>
    <div class="footer-bottom">
      <span>© ۱۴۰۴ زیرا — آموزش برنامه‌نویسی رایگان.</span>
      <span>ساخته‌شده با ❤️ برای برنامه‌نویسان فارسی‌زبان</span>
    </div>
  </div>
</footer>

<button id="to-top" aria-label="بازگشت به بالا">↑</button>
<script src="../assets/js/data.js"></script>
<script src="../assets/js/app.js"></script>
</body>
</html>
"""

CAT_TPL = """<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>آموزش {catFa} رایگان | زیرا — آموزش برنامه‌نویسی رایگان</title>
<meta name="description" content="آموزش رایگان {catFa} در زیرا: {count} آموزش و مقالهٔ پروژه‌محور از مبتدی تا پیشرفته. {catDesc}">
<meta name="robots" content="index, follow">
<link rel="canonical" href="{SITE}/categories/{cat}.html">
<meta property="og:type" content="website">
<meta property="og:locale" content="fa_IR">
<meta property="og:title" content="آموزش {catFa} رایگان | زیرا">
<meta property="og:description" content="{catDesc}">
<meta property="og:url" content="{SITE}/categories/{cat}.html">
<meta name="theme-color" content="#070b14">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' rx='22' fill='%237c5cff'/><text x='50' y='68' font-size='52' text-anchor='middle' fill='white' font-family='sans-serif' font-weight='bold'>Z</text></svg>">
<link rel="stylesheet" href="../assets/css/style.css">
</head>
<body>
<div id="progress-bar"></div>

<header class="site-header">
  <div class="container header-inner">
    <a class="logo" href="../index.html"><span class="logo-badge">Z</span><span>زیرا<small>آموزش برنامه‌نویسی رایگان</small></span></a>
    <nav class="main-nav" aria-label="ناوبری اصلی">
      <a href="../index.html">خانه</a>
      <a href="../tutorials.html">همه آموزش‌ها</a>
      <a href="../categories.html" class="active">دسته‌بندی‌ها</a>
      <a href="../faq.html">سوالات متداول</a>
      <a href="../about.html">درباره ما</a>
      <a href="../contact.html">تماس</a>
    </nav>
    <a class="header-cta" href="../tutorials.html">شروع یادگیری 🚀</a>
    <button class="menu-toggle" aria-label="منو">☰</button>
  </div>
</header>

<main class="container">
  <section class="page-hero">
    <div style="font-size:3.4rem">{icon}</div>
    <h1>آموزش <span class="grad-text">{catFa}</span> رایگان</h1>
    <p>{catDesc} در این مسیر {count} آموزش رایگان از سطح مبتدی تا پیشرفته پیدا می‌کنید.</p>
  </section>

  <div class="tut-grid" id="category-list" data-category="{cat}"></div>
</main>

<footer class="site-footer">
  <div class="container">
    <div class="footer-grid">
      <div class="footer-about">
        <a class="logo" href="../index.html"><span class="logo-badge">Z</span><span>زیرا<small>آموزش برنامه‌نویسی رایگان</small></span></a>
        <p>مرجع آموزش رایگان برنامه‌نویسی با بیش از ۱۰۰۰ آموزش و مقالهٔ پروژه‌محور.</p>
      </div>
      <div>
        <h4>دسترسی سریع</h4>
        <a href="../tutorials.html">همه آموزش‌ها</a>
        <a href="../categories.html">دسته‌بندی‌ها</a>
        <a href="../faq.html">سوالات متداول</a>
        <a href="../about.html">درباره ما</a>
        <a href="../contact.html">تماس با ما</a>
      </div>
      <div>
        <h4>مسیرهای محبوب</h4>
        <a href="python.html">آموزش پایتون</a>
        <a href="javascript.html">آموزش جاوااسکریپت</a>
        <a href="react.html">آموزش ری‌اکت</a>
        <a href="ai.html">آموزش هوش مصنوعی</a>
        <a href="flutter.html">آموزش فلاتر</a>
      </div>
      <div>
        <h4>منابع</h4>
        <a href="../sitemap.xml">نقشه سایت</a>
        <a href="../robots.txt">robots.txt</a>
        <a href="../faq.html">راهنمای شروع</a>
        <a href="../contact.html">پیشنهاد آموزش جدید</a>
      </div>
    </div>
    <div class="footer-bottom">
      <span>© ۱۴۰۴ زیرا — آموزش برنامه‌نویسی رایگان.</span>
      <span>ساخته‌شده با ❤️ برای برنامه‌نویسان فارسی‌زبان</span>
    </div>
  </div>
</footer>

<button id="to-top" aria-label="بازگشت به بالا">↑</button>
<script src="../assets/js/data.js"></script>
<script src="../assets/js/app.js"></script>
</body>
</html>
"""


def main():
    articles = build_articles()
    print(f"تعداد آموزش‌ها: {len(articles)}")

    # ---- data.js ----
    data = [{
        "id": a["id"], "slug": a["slug"], "title": a["title"], "cat": a["cat"],
        "catFa": a["catFa"], "level": a["level"], "time": a["time"],
        "date": a["date"], "desc": a["desc"], "tags": a["tags"],
        "popular": a["popular"],
    } for a in articles]
    cats_js = {slug: {"fa": c["fa"], "icon": c["icon"], "color": c["color"], "desc": c["desc"]}
               for slug, c in CATEGORIES.items()}
    with open(os.path.join(BASE, "assets/js/data.js"), "w", encoding="utf-8") as f:
        f.write("// زیرا | داده‌های آموزش‌ها — تولیدشده با generate.py\n")
        f.write("window.CATEGORIES = " + json.dumps(cats_js, ensure_ascii=False) + ";\n")
        f.write("window.TUTORIALS = " + json.dumps(data, ensure_ascii=False) + ";\n")

    # ---- صفحات مقاله ----
    by_cat = {}
    for a in articles:
        by_cat.setdefault(a["cat"], []).append(a)

    for i, a in enumerate(articles):
        cat = CATEGORIES[a["cat"]]
        prev_a = articles[i - 1] if i > 0 else None
        next_a = articles[i + 1] if i < len(articles) - 1 else None
        pn = ""
        if prev_a:
            pn += f'<a class="pn-card" href="{prev_a["slug"]}.html"><small>→ آموزش قبلی</small><b>{esc(prev_a["title"])}</b></a>'
        else:
            pn += '<span></span>'
        if next_a:
            pn += f'<a class="pn-card next" href="{next_a["slug"]}.html"><small>آموزش بعدی ←</small><b>{esc(next_a["title"])}</b></a>'

        related = [x for x in by_cat[a["cat"]] if x["slug"] != a["slug"]][:3]
        rel_html = ""
        for r in related:
            rel_html += (
                f'<article class="tut-card" style="--cat-color:{cat["color"]}">'
                f'<a class="tut-thumb" href="{r["slug"]}.html">{cat["icon"]}</a>'
                f'<div class="tut-body"><div class="tut-meta"><span class="tag">{r["catFa"]}</span>'
                f'<span class="tag level">{r["level"]}</span></div>'
                f'<h3><a href="{r["slug"]}.html">{esc(r["title"])}</a></h3>'
                f'<p>{esc(r["desc"])}</p>'
                f'<div class="tut-foot"><span>⏱ {r["time"]} دقیقه</span><span class="read">شروع آموزش ←</span></div>'
                f'</div></article>'
            )

        learn_items = "\n".join(
            f"        <li>{p.format(topic=a['topic'], cat=a['catFa'])}</li>" for p in LEARN_POINTS)
        steps_items = "\n".join(
            f"        <li>{s.format(topic=a['topic'], cat=a['catFa'])}</li>" for s in STEPS)
        tips_items = "\n".join(f"        <li>{t}</li>" for t in TIPS)
        faq_items = "\n".join(
            f'      <details class="faq-item"><summary>{q.format(topic=a["topic"], cat=a["catFa"])}</summary>'
            f'<div class="faq-body">{ans.format(topic=a["topic"], cat=a["catFa"])}</div></details>'
            for q, ans in FAQS)

        html = ARTICLE_TPL.format(
            SITE=SITE, SITE_NAME=SITE_NAME,
            title=esc(a["title"]), title_json=a["title"].replace('"', '\\"'),
            desc=esc(a["desc"]), desc_json=a["desc"].replace('"', '\\"'),
            keywords=esc("، ".join(a["tags"]) + f"، آموزش {a['catFa']} رایگان، زیرا"),
            slug=a["slug"], cat=a["cat"], catFa=a["catFa"], color=cat["color"],
            level=a["level"], date=a["date"], dateFa=fa_num(a["date"]).replace("-", "/"),
            time=a["time"], timeFa=fa_num(a["time"]), tags="، ".join(a["tags"]),
            intro=esc(a["intro"]), topic=a["topic"],
            learn_items=learn_items, code=code_html(a["code"]), lang=a["lang"],
            steps_items=steps_items, tips_items=tips_items, faq_items=faq_items,
            conclusion=esc(CONCLUSION.format(topic=a["topic"], cat=a["catFa"])),
            prev_next=pn, related=rel_html,
        )
        with open(os.path.join(BASE, "articles", a["slug"] + ".html"), "w", encoding="utf-8") as f:
            f.write(html)

    # ---- صفحات دسته‌بندی ----
    for slug, cat in CATEGORIES.items():
        count = len(by_cat.get(slug, []))
        html = CAT_TPL.format(
            SITE=SITE, cat=slug, catFa=cat["fa"], icon=cat["icon"],
            catDesc=cat["desc"], count=fa_num(count),
        )
        with open(os.path.join(BASE, "categories", slug + ".html"), "w", encoding="utf-8") as f:
            f.write(html)

    # ---- sitemap.xml ----
    urls = [
        ("", "1.0", "weekly"), ("tutorials.html", "0.9", "daily"),
        ("categories.html", "0.9", "weekly"), ("about.html", "0.7", "monthly"),
        ("contact.html", "0.7", "monthly"), ("faq.html", "0.8", "monthly"),
    ]
    for slug in CATEGORIES:
        urls.append((f"categories/{slug}.html", "0.8", "weekly"))
    for a in articles:
        urls.append((f"articles/{a['slug']}.html", "0.7", "monthly"))

    lines = ['<?xml version="1.0" encoding="UTF-8"?>',
             '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for path, prio, freq in urls:
        lines.append(
            f"  <url><loc>{SITE}/{path}</loc><changefreq>{freq}</changefreq>"
            f"<priority>{prio}</priority></url>")
    lines.append("</urlset>")
    with open(os.path.join(BASE, "sitemap.xml"), "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    # ---- robots.txt ----
    with open(os.path.join(BASE, "robots.txt"), "w", encoding="utf-8") as f:
        f.write(f"""User-agent: *
Allow: /

Sitemap: {SITE}/sitemap.xml
""")

    print("✅ تولید آموزش‌ها، دسته‌بندی‌ها، sitemap و robots.txt کامل شد.")


if __name__ == "__main__":
    main()
