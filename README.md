# ویرایش گروهی معاملات

تغییر گروهی مسئول، شخص و شرکت معامله‌های انتخاب‌شده با انتخاب کاربر و جستجوی شخص و شرکت.

این پوشه یک پروژهٔ مستقل Cloudflare Workers است. کدهای مشترک در هر دو پروژه قرار گرفته‌اند و مقدار APP_KIND در wrangler.jsonc رفتار همین سرویس را تعیین می‌کند. این نسخه شامل مودال فشرده، بستن دستی مودال و انتخابگر تاریخ شمسی فعالیت است.

## آدرس‌ها

- سرویس: https://didar-bulk-deal-edit.mamozayyani.workers.dev
- Callback نصب: https://didar-bulk-deal-edit.mamozayyani.workers.dev/install/callback
- Custom Modal: https://didar-bulk-deal-edit.mamozayyani.workers.dev/didar/launch
- وضعیت سرویس: https://didar-bulk-deal-edit.mamozayyani.workers.dev/health

## اجرا و انتشار

نیازمندی: Node.js نسخهٔ ۲۲ یا بالاتر و دسترسی به حساب Cloudflare درج‌شده در wrangler.jsonc.

```sh
npm install
npm test
npm run build
npm run dev
npm run deploy
```

کلیدهای سرویس‌های منتشرشده همچنان در Cloudflare ذخیره‌اند. برای راه‌اندازی در حساب یا Worker جدید، مقادیر اختصاصی خود را با دستور npx wrangler secret put NAME تنظیم کنید:

- DIDAR_CLIENT_ID
- DIDAR_CLIENT_SECRET
- DIDAR_INSTALLATION_URL
- STORAGE_KEY: کلید قوی برای رمزنگاری داده‌های ذخیره‌شده.
- CONTACT_SEARCH_KEYS: یک رشتهٔ JSON که شناسهٔ بیزنس با حروف کوچک را به API Key همان بیزنس نگاشت می‌کند.

مقادیر واقعی کلیدها، توکن‌ها و اطلاعات ورود در این بسته قرار ندارند. برای توسعهٔ محلی، secretها را در فایل محلی .dev.vars تنظیم کنید و آن را منتشر نکنید.

## فایل‌ها

- src: منطق Worker و پردازش درخواست‌ها.
- public: فرم فارسی، استایل، تقویم شمسی و فونت.
- tests: آزمون‌های منطق، تقویم و اجرای محلی Worker با شبیه‌ساز. درخواست‌های CRM در این آزمون‌ها شبیه‌سازی می‌شوند.
- wrangler.jsonc: تنظیمات انتشار همین پروژه.
- source-code.xlsx: فهرست فایل‌ها و متن کامل همهٔ فایل‌های متنی. خط‌های بلند در شیت کد به چند قسمت تقسیم شده‌اند. قسمت‌ها را به ترتیب و بدون فاصلهٔ اضافه به هم وصل کنید. فونت باینری در فهرست آمده و فایل اصلی آن در public موجود است.
