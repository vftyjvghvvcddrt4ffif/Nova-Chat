# Nova — راه‌اندازی روی Railway

1. پوشه را روی GitHub بگذار → Railway: New Project → Deploy from GitHub.
2. یک Volume بساز و به مسیر `/data` وصل کن.
3. در Variables بگذار:

| متغیر | توضیح |
|---|---|
| `DB_PATH` | `/data/nova.db` (بک‌آپ‌ها و فایل‌ها هم کنارش در `/data` ذخیره می‌شوند) |
| `OWNER_USER` / `OWNER_PASSWORD` | ورود مالک (نباید با iuei / h199 شروع شود) |
| `SECRET_KEY` | یک متن طولانی تصادفی |
| `GOOGLE_CLIENT_ID` | ورود با گوگل (پیشنهادی) |
| `KAVENEGAR_API_KEY`, `KAVENEGAR_TEMPLATE` | پیامک شماره‌های ایرانی (قالب Verify با {token}) |
| `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM` | پیامک شماره‌های خارج |
| `GIPHY_API_KEY` | GIF |

4. Settings → Networking → Generate Domain. آدرس `/health` باید `ok` بدهد.


**آپدیت و خروج همه:** با هر دیپلوی جدید در Railway، همه‌ی کاربران (از جمله خودت) از سایت خارج می‌شوند و باید دوباره وارد شوند. اگر روی سرور دیگری اجرا می‌کنی، متغیر `APP_VERSION` را با هر آپدیت عوض کن.

**ورود با تلگرام (بدون پیامک):** در تلگرام با @BotFather یک ربات بساز (`/newbot`)، سپس در Railway دو متغیر بگذار: `TELEGRAM_BOT_TOKEN` (توکن ربات) و `TELEGRAM_BOT_USERNAME` (نام ربات بدون @). کاربر در سایت «ورود با تلگرام» را می‌زند، در ربات Start و «ارسال شماره‌ی من» را می‌زند و وارد می‌شود. شماره و آی‌دی عددی تلگرام او را خود تلگرام تایید می‌کند.
