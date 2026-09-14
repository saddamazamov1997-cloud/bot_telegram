# Bilimdon — Telegram intellektual test platformasi

Xoja Buxoriy uchun tayyorlangan, Telegram bot ichida ishlaydigan kunlik test (quiz) mini-platformasi.

## Funksiyalar

- **Kunlik test** — admin har kuni yangi test joylaydi, foydalanuvchilar yechadi, natija darhol ko'rinadi
- **Reyting** — kunlik, haftalik va oylik bo'limlar
- **Streak, daraja va nishonlar** — ketma-ket kunlar (🔥), XP asosidagi daraja, va yutuqlar (100% natija, 7 kunlik seriya va h.k.)
- **Rasmli savollar** — admin har bir savolga ixtiyoriy rasm URL qo'sha oladi
- **Bellashuv (1 ga 1)** — foydalanuvchi 5 ta tasodifiy savolga javob beradi, havolani do'stiga yuboradi, do'sti javob bergach ikkalasiga ham natija (g'olib/mag'lub/durrang) yuboriladi
- **Kunlik eslatma** — hali test topshirmagan foydalanuvchilarga bot avtomatik xabar yuboradi (soat 08:00, Toshkent vaqti — `.env`dagi `REMINDER_TIME` orqali o'zgartirish mumkin)
- **Haftaning yulduzi** — har dushanba soat 09:00'da bot o'tgan haftaning TOP-3 natijasini Telegram kanalingizga avtomatik e'lon qiladi
- **Oylik sertifikat** — har oyning 1-kunida o'tgan oyning g'olibiga chiroyli, logo bilan bezatilgan PDF sertifikat shaxsiy xabar orqali yuboriladi
- **Admin e'loni** — admin panelda yozgan matn barcha foydalanuvchilarga bot xabari sifatida boradi va ilova ichida banner sifatida ham ko'rinadi
- **Sozlamalar bo'limi** — "Telegram kanalimiz" va "Admin bilan bog'lanish" tugmalari
- **Bino fotosurati** — asosiy sahifada Xoja Buxoriy binosi fon rasm sifatida, brend ranglari bilan uyg'unlashtirilgan
- **Javoblar xavfsizligi** — har bir foydalanuvchiga savol variantlari boshqa tartibda ko'rsatiladi (pastda batafsil)
- **Ism-familiya** — foydalanuvchi ilk marta kirganda to'liq ismini kiritadi (keyin Sozlamalardan o'zgartirsa bo'ladi); bu ism admin natijalarida Telegram ma'lumotlari bilan birga ko'rinadi — bir xil ism boshqa-boshqa Telegram hisoblarida chiqsa, shubhali holatni payqash osonlashadi
- **Har savolga vaqt chegarasi** — admin test yaratganda soniya belgilashi mumkin (masalan 20s); vaqt tugasa savol avtomatik keyingisiga o'tadi
- **Testni o'chirish** — admin "Testlar tarixi"da har bir testni bitta tugma bilan butunlay o'chira oladi (natijalari bilan birga)
- **Admin panel** — Mini App ichida, faqat sizning Telegram ID'ingiz uchun: test yaratish, testlar tarixi, har bir foydalanuvchining natijasi, umumiy reyting, e'lon yuborish

Hammasi **bitta** Node.js loyihasi ichida: bot + API + Mini App fronti. Bitta Railway xizmatiga deploy qilinadi.

## Javoblar xavfsizligi haqida — muhim tushuntirish

Ikkita alohida narsa bor edi, ikkalasi ham hal qilingan:

1. **To'g'ri javob kod orqali "ko'rinmaydi"** — bu boshidanoq shunday edi: `correctIndex` (qaysi variant to'g'ri ekani) hech qachon foydalanuvchi telefoniga/brauzeriga yuborilmaydi, faqat serverning o'zida saqlanadi.
2. **"Bitta odam 2-3 profildan sinab ko'rib, keyin asosiy profilda to'g'ri javob berishi"** — buni endi ancha qiyinlashtirdik: har bir foydalanuvchiga variantlar (A/B/C/D) **boshqa tartibda** chiqadi. Ya'ni "3-variant to'g'ri" degan ma'lumot boshqa profilga umuman foydasiz, chunki o'sha profilning 3-variantida boshqa javob turadi.

**Ochiq aytish kerak: bu 100% to'liq yechim emas** — agar odam ikkita telefonni yonma-yon qo'yib, ikkalasida ham javob variantlarining MATNINI solishtirsa, baribir topa oladi. Hech qanday onlayn test tizimi buni 100% yopa olmaydi — faqat qiyinlashtirish mumkin. Xohlasangiz, keyingi bosqichda yana ikkita chora bor: har savolga qat'iy vaqt chegarasi (masalan 20 soniya), va/yoki bot orqali telefon raqamini tasdiqlash (ikkinchi "soxta" akkaunt uchun ikkinchi SIM-karta kerak bo'lib qoladi).

## Railway'ga qo'shimcha Variables

Yangi funksiyalar uchun Railway'dagi Variables bo'limiga yana uchta o'zgaruvchi qo'shishingiz kerak (ixtiyoriy — qo'shmasangiz ham loyiha ishlayveradi, faqat shu funksiyalar o'chiq turadi):

| Nomi | Qiymati | Nima uchun |
|---|---|---|
| `CHANNEL_URL` | `https://t.me/xojabuxoriy` | Sozlamalar bo'limidagi "Telegram kanalimiz" tugmasi |
| `CHANNEL_ID` | `@xojabuxoriy` | Haftaning yulduzi va oylik g'olib shu kanalga post qilinadi — botni shu kanalga **admin** qilib qo'shishingiz kerak, aks holda yubora olmaydi |
| `ADMIN_CONTACT` | `https://t.me/SIZNING_USERNAME` | "Admin bilan bog'lanish" tugmasi — bu yerga bot username'ini emas, o'zingizning shaxsiy Telegram username'ingizni yozing |

---

## MUHIM: Aqlchi'ga tegmaslik uchun

Bu — **butunlay yangi, mustaqil loyiha**. Aqlchi'ning kodiga, Railway xizmatiga yoki botiga hech qanday aloqasi yo'q. Buni alohida saqlash uchun:

1. GitHub'da **yangi, alohida repository** yarating (masalan `bilimdon-test-platformasi`) — Aqlchi'ning reposiga hech narsa qo'shmang.
2. Railway'da **yangi, alohida project** yarating ("New Project" — Aqlchi turgan project ichiga emas).
3. Bu loyiha uchun **yangi bot** (@BotFather orqali) — sizda allaqachon bor: token pastda ko'rsatilgan joyga qo'yiladi.

Shu uchtasi alohida bo'lsa, bu loyihada nima qilsangiz ham Aqlchi'ga hech qanday ta'sir qilmaydi.

---

## Railway'ga deploy qilish

### 1-qadam: Kodni GitHub'ga yuklash
Bu papkani (node_modules'siz) yangi GitHub repository'ga yuklang.

### 2-qadam: Railway'da yangi loyiha
[railway.app](https://railway.app) → **New Project → Deploy from GitHub repo** → yangi repongizni tanlang.

### 3-qadam: Domen yaratish
Deploy tugagach: **Settings → Networking → Generate Domain**. Sizga `https://....up.railway.app` manzili beriladi — buni nusxalab oling.

### 4-qadam: Muhit o'zgaruvchilarini kiritish
Railway loyihangizda **Variables** bo'limiga o'ting va quyidagilarni qo'shing (bularni GitHub'ga hech qachon yuklamang — faqat Railway'ning Variables panelida saqlanadi):

| Nomi | Qiymati |
|---|---|
| `BOT_TOKEN` | @BotFather'dan olgan tokeningiz |
| `ADMIN_IDS` | Sizning Telegram ID'ingiz |
| `MINIAPP_URL` | 3-qadamda olingan Railway domeningiz |
| `REMINDER_TIME` | (ixtiyoriy) masalan `08:00` — bo'sh qoldirsa ham shu bo'ladi |

> Eslatma: `BOT_TOKEN`ni menga shu suhbatda yuborgansiz — bu odatiy holat emas, botlar uchun token parol kabi maxfiy hisoblanadi. Uni faqat shu Railway Variables paneliga kiriting, hech qanday faylga yozib GitHub'ga yuklamang. Agar u kelajakda tasodifan ochiq joyga (masalan public repo) tushib qolsa, @BotFather'ga `/mybots` → botingiz → **API Token → Revoke current token** orqali bir zumda yangisini olsangiz bo'ladi — bu bepul va oson.

### 5-qadam: Qayta deploy va sinov
Variables saqlangach Railway avtomatik qayta ishga tushiradi. Keyin Telegram'da botingizga `/start` bosing.

### 6-qadam (tavsiya etiladi): Menu tugmasi
@BotFather → `/mybots` → botingiz → **Bot Settings → Menu Button** → Railway domeningizni kiriting, shunda foydalanuvchilar doim "Testni boshlash" tugmasini pastda ko'radi.

---

## Loyiha tuzilishi

```
quiz-platform/
├── server.js          # Express API + Telegram bot + kunlik eslatma (cron)
├── db.json            # Ma'lumotlar (testlar, natijalar, foydalanuvchilar, bellashuvlar)
├── package.json
├── .env.example
└── public/
    ├── index.html
    ├── style.css
    ├── app.js
    └── assets/logo.png
```

## Texnik izohlar

- **Xavfsizlik:** Har bir so'rov Telegram'ning `initData` imzosi orqali (HMAC-SHA256) tekshiriladi — hech kim boshqa foydalanuvchi nomidan javob topshira olmaydi.
- **Bitta urinish:** Har bir foydalanuvchi bir kunlik testni faqat bir marta topshiradi (reyting adolatli bo'lishi uchun).
- **Bellashuv real-vaqtli emas:** Ikkala tomon bir vaqtda onlayn bo'lishi shart emas — chaqiruvchi avval javob beradi, keyin do'sti istalgan vaqtda ochib javob beradi. Bu WebSocket serversiz, sodda va barqaror ishlashi uchun shunday qilingan.
- **Ma'lumotlar bazasi:** `db.json` fayl orqali (Aqlchi'dagidek). Foydalanuvchilar ko'payib, ma'lumot yo'qolishidan xavotir bo'lsa, keyingi bosqichda buni MongoDB Atlas (bepul)ga ko'chirish mumkin — kerak bo'lsa shuni ham qilib beraman.
- **Rasmli savollar:** Hozircha rasm faylini yuklash emas, balki tayyor rasm havolasi (URL) qo'yiladi — masalan boshqa saytdan yoki Telegram'ga yuklab, havolasini olib qo'yish kerak.

## Nima sinovdan o'tkazildi

Ushbu loyihani tayyorlashda quyidagilarni alohida sinovdan o'tkazdim: Telegram imzo tekshiruvi (HMAC), streak (ketma-ket kunlar) hisoblash, hafta/oy aniqlash mantig'i, va ball hisoblash — barchasi to'g'ri ishladi. Botning o'zi va Railway serveri faqat haqiqiy deploy qilingandan keyin, Telegram bilan real ulanib sinaladi — shuning uchun birinchi marta ishga tushirganda kichik xatolik chiqsa, screenshot tashlang, darhol tuzatamiz.
