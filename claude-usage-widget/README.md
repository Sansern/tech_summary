# Claude Usage Widget สำหรับ iPhone

Widget บนหน้าจอ iPhone ที่ใช้ดูยอดใช้งาน Claude ได้ในพริบตา ทำด้วยแอป [Scriptable](https://apps.apple.com/app/scriptable/id1405459188) (ฟรี) ไม่ต้องใช้ Xcode หรือบัญชี Apple Developer

ข้อมูลที่แสดง:

- **ค่าใช้จ่ายของเดือนนี้** (month-to-date, หน่วย USD)
- **จำนวน tokens และ requests** ของเดือนนี้
- **กราฟแท่งค่าใช้จ่ายรายวันย้อนหลัง 14 วัน**
- **แถบงบประมาณ** (ถ้าตั้งไว้) เปลี่ยนเป็นสีส้มเมื่อใช้ถึง 80% และเป็นสีแดงเมื่อใช้เกินงบ
- **โมเดลที่ใช้เงินมากที่สุด** (เฉพาะ widget ขนาดใหญ่)

รองรับ widget ขนาด Small, Medium, Large และ widget บน Lock Screen (แบบวงกลม แบบสี่เหลี่ยม และแบบบรรทัดเดียว)

```
┌───────────────────────────────────────────┐
│ ✻ Claude                        Dec MTD   │
│ $186.42              Last 14 days         │
│ cost this month      ▂▅▃▇▄▂▆█▃▅▂▄▇▅       │
│ 48.3M                yesterday $12 · avg $9│
│ tokens · 12.5K req                        │
│ ███████████░░░  75% of $250               │
│ data to 16 Dec 13:00                      │
└───────────────────────────────────────────┘
```

## ข้อจำกัดที่ควรรู้ก่อนใช้

| ใช้ได้ | ใช้ไม่ได้ |
|---|---|
| องค์กรบน **Claude Console** (ใช้ API) ที่มี Admin API key | แพ็กเกจส่วนตัว **Claude Pro / Max** บน claude.ai เพราะ Anthropic ไม่มี API ทางการสำหรับดูโควตาของแพ็กเกจเหล่านี้ |
| องค์กร **Claude Enterprise** ที่มี key scope `read:analytics` | องค์กรบนแพ็กเกจ **claude.ai Team** เพราะไม่มี Admin API |
| | บัญชี Console แบบบุคคล ต้องตั้งค่าองค์กร (Organization) ก่อน จึงจะสร้าง Admin key ได้ |

- **ข้อมูลไม่ใช่แบบเรียลไทม์:** Anthropic อัปเดตข้อมูลภายในประมาณ 4 ชั่วโมง และอาจช้าได้ถึง 24 ชั่วโมง ท้าย widget จะแสดงว่าข้อมูลครอบคลุมถึงเวลาใด (`data to …`)
- **เวลาที่ใช้คำนวณเป็น UTC:** "เดือนนี้" และ "รายวัน" นับตามเวลา UTC (07:00 น. ตามเวลาไทย)
- **ตัวเลขค่าใช้จ่าย** คิดหลังหักส่วนลดแล้ว แต่ยังไม่หักเครดิต สำหรับยอดเรียกเก็บจริง ให้ดูจากใบแจ้งหนี้

## วิธีติดตั้ง (ประมาณ 3 นาที)

1. **สร้าง Admin API key**
   - Claude Console: ไปที่หน้า **Admin keys** (`platform.claude.com/keys/admin-keys`) → Create (ต้องเป็นบทบาท admin ขององค์กร) จะได้ key ที่ขึ้นต้นด้วย `sk-ant-admin…`
   - Claude Enterprise: ให้ primary owner เปิดใช้ Analytics API แล้วสร้าง key ที่มี scope `read:analytics` ใน claude.ai
   - แนะนำให้สร้าง key แยกไว้ใช้กับ widget นี้โดยเฉพาะ และตั้งวันหมดอายุไว้ด้วย
2. **ติดตั้งแอป Scriptable** จาก App Store
3. **นำโค้ดเข้าแอป:** เปิด Scriptable → กด `+` → วางโค้ดทั้งหมดจากไฟล์ [`claude-usage-widget.js`](./claude-usage-widget.js) → ตั้งชื่อสคริปต์ เช่น `Claude Usage`
4. **ใส่ key:** กดรันสคริปต์หนึ่งครั้ง → เลือก **Add API key** → วาง key → Save (key จะถูกเก็บใน iOS Keychain ไม่ได้อยู่ในตัวโค้ด)
   - เลือก **Preview medium** เพื่อดูตัวอย่างข้อมูลจริง หรือเลือก **Preview with demo data** เพื่อดูหน้าตาโดยไม่ต้องใช้ key
5. **เพิ่ม widget:** กดค้างที่ Home Screen → `+` → เลือก **Scriptable** → เลือกขนาด → กดค้างที่ widget → **Edit Widget**
   - **Script:** `Claude Usage`
   - **When Interacting:** Open URL (เมื่อแตะ widget จะเปิดหน้า Usage ใน Console)
   - **Parameter:** (ไม่บังคับ) ดูหัวข้อถัดไป

## ตั้งค่าผ่านช่อง Parameter

ใส่ค่าได้หลายค่า โดยคั่นด้วย `;`

| ค่า | ความหมาย |
|---|---|
| `budget=200` | งบประมาณต่อเดือน (USD) จะแสดงแถบเปอร์เซ็นต์ที่ใช้ไป |
| `demo` | แสดงข้อมูลตัวอย่าง ไม่ต้องเรียก API |

ตัวอย่าง: `budget=500`

ถ้าต้องการปรับค่าอื่น ให้แก้ object `CONFIG` ที่ส่วนบนของไฟล์ ได้แก่ ความถี่ในการรีเฟรช (`refreshMinutes`) จำนวนวันในกราฟ (`chartDays`) และสีหลัก (`accent`)

## หลักการทำงาน

สคริปต์เรียก **Usage and Cost Analytics API** (beta) ของ Anthropic 3 ครั้งพร้อมกัน:

| Request | ใช้ทำอะไร |
|---|---|
| `GET /v1/organizations/analytics/cost?group_by[]=model` (ตั้งแต่ต้นเดือนถึงปัจจุบัน) | ยอดเงินรวมของเดือนและยอดแยกตามโมเดล |
| `GET /v1/organizations/analytics/cost?time_bucket_width=1d` (14 วันล่าสุด) | กราฟรายวัน |
| `GET /v1/organizations/analytics/usage` (ตั้งแต่ต้นเดือนถึงปัจจุบัน) | จำนวน tokens และ requests |

Header ที่ส่ง: `x-api-key`, `anthropic-version: 2026-10-21`, `anthropic-beta: analytics-usage-cost-2026-08-24`

- รองรับการแบ่งหน้าผลลัพธ์ (`next_page`) และเริ่มดึงใหม่เมื่อได้ HTTP 410 (cursor หมดอายุ)
- ค่า `amount` ที่ API ส่งมาเป็นหน่วย **เซนต์** (เช่น `"41280.000000"` = $412.80) สคริปต์แปลงเป็นดอลลาร์ให้แล้ว
- เก็บผลลัพธ์ล่าสุดไว้ใน cache ถ้าดึงข้อมูลไม่สำเร็จ (เช่น ไม่มีเน็ต) จะแสดงข้อมูลเก่าพร้อมป้าย `⚠︎ offline`
- iOS เป็นผู้กำหนดเวลารีเฟรช widget จริง สคริปต์ขอให้รีเฟรชทุก 60 นาที ซึ่งเพียงพอแล้ว เพราะข้อมูลฝั่ง API อัปเดตช้ากว่านั้นอยู่แล้ว

## แก้ปัญหา

| อาการ | สาเหตุ / วิธีแก้ |
|---|---|
| `invalid x-api-key` / `authentication_error` | ใช้ key ผิดประเภท ต้องเป็น Admin key (`sk-ant-admin…`) ไม่ใช่ API key ปกติ (`sk-ant-api…`) |
| `permission` / ต้องการ `read:analytics` | key ของ Enterprise ยังไม่มี scope `read:analytics` |
| ยอดเป็น $0 หรือมีข้อความ `no data yet` | ข้อมูลยังมาไม่ถึง (อาจใช้เวลา 4–24 ชั่วโมง) หรือเพิ่งขึ้นเดือนใหม่ |
| ต้องการเปลี่ยนหรือลบ key | รันสคริปต์ในแอป แล้วเลือก Replace API key หรือ Remove API key |

## ความปลอดภัย

- Admin key มีสิทธิ์จัดการทั้งองค์กร (เช่น สมาชิกและ API keys) **อย่าแชร์สคริปต์ที่มี key ฝังอยู่** สคริปต์นี้เก็บ key ไว้ใน Keychain ของเครื่องเท่านั้น
- ควรตั้งวันหมดอายุของ key และหมุนเวียนเปลี่ยน key เป็นระยะ ถ้าเครื่องหายให้เพิกถอน key ใน Console ทันที
