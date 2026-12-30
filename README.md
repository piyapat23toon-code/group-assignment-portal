# ระบบส่งไฟล์งานกลุ่ม (Group Assignment Submission Portal)

เว็บแอปพลิเคชันสำหรับส่งไฟล์งานกลุ่มบนมือถือและคอมพิวเตอร์ อัปโหลดไฟล์รูปภาพ วิดีโอขนาดใหญ่ (50MB–500MB+), เสียง และเอกสาร PDF/ข้อความ ตรงเข้า Google Drive แยกตามโฟลเดอร์งานและรายชื่อสมาชิกแบบอัตโนมัติ **โดยที่สมาชิกไม่ต้องล็อกอินบัญชี Google**

---

## โครงสร้างไฟล์โปรเจกต์

```text
.
├── index.html               # หน้าเว็บหลัก (Deploy ขึ้น GitHub Pages / Cloudflare Pages ได้ทันที)
├── config.js                # ไฟล์ตั้งค่ากลาง Frontend (Web App URL, ลิงก์อ้างอิง, เงื่อนไขงานทั้ง 5 ข้อ)
├── css/
│   └── styles.css           # สไตล์ชีตโทน Minimal Workspace (Mobile-First)
├── js/
│   ├── api.js               # ตัวเชื่อมต่อ Google Apps Script API (+ Demo Mode เมื่อยังไม่ใส่ URL)
│   ├── uploader.js          # Google Drive Resumable Chunked Uploader (8MB/chunk + Progress Bar + Retry)
│   ├── recorder.js          # ระบบอัดเสียงผ่านเบราว์เซอร์ (Web Audio + MediaRecorder API)
│   └── app.js               # ลอจิกหลักทั้ง 3 หน้า (เลือกสมาชิก, ส่งงานรายบุคคล, แดชบอร์ด Matrix)
├── backend/
│   ├── Code.gs              # โค้ด Backend สำหรับนำไปวางใน Google Apps Script
│   └── appsscript.json      # Manifest ตัวอย่าง (เปิด Drive API v3 และ OAuth Scopes)
└── README.md                # คู่มือการตั้งค่าและ Deploy ทีละขั้นตอน
```

---

## โครงสร้างโฟลเดอร์ Google Drive ที่รองรับ

- **Root Folder ID:** `1EuGAPduDzCVqTq6EzSQCZGbaLl6nvm_3`
- ภายใน Root Folder มีโฟลเดอร์งานหลัก 5 โฟลเดอร์ (สามารถแก้ไขตัวสะกดได้ที่ตัวแปร `CONFIG.TASKS` ใน `backend/Code.gs`):
  1. `ภาพ-ที่ถ่ายคู่ตอนสัมภาษณ์` (ข้อ 1.1: รูปภาพคู่ 3 รูป)
  2. `คลิป-ขณะสัมภาษณ์ 3 คน` (ข้อ 1.2: คลิปวิดีโอขณะสัมภาษณ์)
  3. `คลิป-สำหรับตัดต่อตามบทพูด` (ข้อ 2: คลิปนำเสนอ ใส่ชุดตรามหาลัย/สุภาพ เห็นครึ่งตัวบน)
  4. `เขียน-ประโยคจากการสัมภาษณ์` (ข้อ 3: อัปโหลดไฟล์เอกสาร/รูป หรือพิมพ์ข้อความส่งตรงเป็น `.pdf` / `.txt`)
  5. `คลิปเสียง-แนะนำตัว` (ข้อ 4: อัปโหลดไฟล์เสียง หรืออัดเสียง `"I am + ชื่อ สกุล"` ผ่านเว็บ)
- ภายในแต่ละโฟลเดอร์งานหลัก ให้สร้าง **โฟลเดอร์ย่อยชื่อสมาชิก** (ชื่อตรงกันในทุกข้อ เช่น `Toon`, `Mint`, `Beam`) ระบบจะอ่านรายชื่อและซิงก์ไฟล์จริงจาก Drive แบบ Dynamic

---

## คู่มือการตั้งค่าและ Deploy ทีละขั้นตอน

### ขั้นตอนที่ 1: สร้างและตั้งค่า Google Apps Script (Backend)

1. ล็อกอินบัญชี Google ที่เป็นเจ้าของ (หรือมีสิทธิ์ Editor) ของโฟลเดอร์ Google Drive กลุ่ม
2. เข้าไปที่ [https://script.new](https://script.new) เพื่อสร้างโปรเจกต์ Google Apps Script ใหม่ ตั้งชื่อโปรเจกต์ เช่น `Group Submission API`
3. ลบโค้ดเริ่มต้นในไฟล์ `Code.gs` ออกทั้งหมด แล้วคัดลอกโค้ดทั้งหมดจากไฟล์ [`backend/Code.gs`](./backend/Code.gs) มาวางแทนที่ จากนั้นกด **บันทึก (Ctrl + S)**

### ขั้นตอนที่ 2: เปิดใช้งาน Google Drive API v3 (สำคัญมาก)

1. ที่แถบเมนูด้านซ้ายของหน้า Google Apps Script ให้คลิกปุ่ม **`+` ข้างคำว่า Services (บริการ)**
2. เลือก **`Drive API`**
3. ตั้งค่า **Version เป็น `v3`** และ **Identifier เป็น `Drive`** (ค่าเริ่มต้น)
4. คลิกปุ่ม **Add (เพิ่ม)**

*(ทางเลือกเพิ่มเติม)* หากต้องการตรวจสอบ OAuth Scopes ให้ไปที่เมนู **Project Settings (การตั้งค่าโปรเจกต์)** → ติ๊กถูก **"Show `appsscript.json` manifest file in editor"** แล้วตรวจสอบให้ตรงกับไฟล์ [`backend/appsscript.json`](./backend/appsscript.json)

### ขั้นตอนที่ 3: ทดสอบสิทธิ์การเข้าถึงโฟลเดอร์ก่อน Deploy

1. ในหน้า Editor ของ `Code.gs` ที่แถบด้านบน ให้เลือกฟังก์ชัน **`getHealthCheck`** จากเมนู Dropdown แล้วกดปุ่ม **Run (เรียกใช้)**
2. ระบบจะขึ้นหน้าต่างขอสิทธิ์ (**Authorization required**):
   - คลิก **Review permissions** → เลือกบัญชี Google ของคุณ
   - หากขึ้นหน้า *"Google hasn't verified this app"* ให้กด **Advanced (ขั้นสูง)** → **Go to Group Submission API (unsafe)** → กด **Allow (อนุญาต)**
3. เมื่อรันเสร็จโดยไม่มี Error สีแดง แสดงว่า Apps Script เชื่อมต่อโฟลเดอร์ Google Drive ได้เรียบร้อย

### ขั้นตอนที่ 4: Deploy เป็น Web App ให้สมาชิกเข้าใช้งานโดยไม่ต้องล็อกอิน

1. คลิกปุ่มสีน้ำเงิน **Deploy (ทำให้ใช้งานได้)** ที่มุมขวาบน → เลือก **New deployment (การทำให้ใช้งานได้รายการใหม่)**
2. คลิกไอคอนฟันเฟืองข้าง *Select type* → เลือก **Web app (เว็บแอป)**
3. ตั้งค่าดังนี้:
   - **Description:** `v1`
   - **Execute as (ดำเนินการในฐานะ):** เลือก **`Me (ฉัน)`** *(สำคัญมาก เพื่อให้ระบบอัปโหลดไฟล์แทนเจ้าของโฟลเดอร์ได้)*
   - **Who has access (ผู้ที่มีสิทธิ์เข้าถึง):** เลือก **`Anyone (ทุกคน)`** *(เพื่อให้เพื่อนในกลุ่มส่งงานได้โดยไม่ต้องล็อกอิน Google)*
4. กด **Deploy (ทำให้ใช้งานได้)**
5. คัดลอก **Web app URL** ที่ลงท้ายด้วย `/exec` เก็บไว้ (ตัวอย่าง: `https://script.google.com/macros/s/AKfycb.../exec`)

> **หมายเหตุเมื่อแก้ไขโค้ด `Code.gs` ในอนาคต:**
> ทุกครั้งที่แก้โค้ดใน `Code.gs` ต้องกด **Deploy → Manage deployments → กดรูปดินสอ (Edit) → เลือก Version เป็น New version → กด Deploy** เพื่อให้ URL เดิมอัปเดตเป็นโค้ดใหม่

---

### ขั้นตอนที่ 5: เชื่อมต่อ Frontend (`config.js`)

เปิดไฟล์ [`config.js`](./config.js) แล้วแก้ไข 2 จุดนี้:

1. **วาง Web App URL** ที่ได้จากขั้นตอนที่ 4 ลงใน `SCRIPT_URL`:
   ```js
   SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbxxxxxxxxxxxx/exec',
   ```
2. **ใส่ลิงก์อ้างอิง** ของกลุ่ม (ลิงก์บทพูดและลิงก์เมนูอาหาร) ใน `REFERENCE_LINKS`:
   ```js
   REFERENCE_LINKS: [
     {
       label: 'บทพูดนำเสนอ (Script)',
       description: 'สคริปต์และลำดับการพูดสำหรับถ่ายคลิปข้อ 2',
       url: 'https://docs.google.com/document/d/ลิงก์บทพูดจริง',
       icon: 'file-text'
     },
     ...
   ]
   ```

---

### ขั้นตอนที่ 6: Deploy หน้าเว็บขึ้น GitHub Pages หรือ Cloudflare Pages

โปรเจกต์นี้เป็น Static HTML/CSS/JS แบบไม่ต้อง Build จึง Deploy ได้ทันที:

#### วิธีที่ A: GitHub Pages (ฟรี และเร็วที่สุด)
1. สร้าง Repository ใหม่บน GitHub (ตั้งเป็น Public) แล้วอัปโหลดไฟล์ทั้งหมดในโปรเจกต์ขึ้นไป (ยกเว้นโฟลเดอร์ `backend/` จะอัปขึ้นด้วยหรือไม่ก็ได้ ไม่มีผลต่อความปลอดภัยเพราะไม่มี Token อยู่ในไฟล์)
2. ไปที่ **Settings → Pages**
3. ในหัวข้อ **Build and deployment → Branch** เลือก `main` และโฟลเดอร์ `/ (root)` แล้วกด **Save**
4. รอประมาณ 1–2 นาที จะได้ลิงก์ `https://<username>.github.io/<repo-name>/` พร้อมส่งให้เพื่อนในกลุ่มใช้งานบนมือถือได้ทันที (รองรับ HTTPS สำหรับอัดเสียงผ่านไมโครโฟนด้วย)

#### วิธีที่ B: Cloudflare Pages
1. เข้า [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages → Create → Pages**
2. เชื่อมต่อ GitHub Repo (Build command: ปล่อยว่าง, Build output directory: `/`) หรือใช้ **Direct Upload** ลากโฟลเดอร์โปรเจกต์วางได้เลย
3. ได้ลิงก์ `https://<project>.pages.dev` แบบ HTTPS ทันที

---

## กลไกการทำงานของ Resumable Upload (รองรับไฟล์วิดีโอ 50MB–500MB+)

- ระบบ **ไม่ได้** ส่งไฟล์ผ่าน Apps Script `doPost` แบบ Base64 (ซึ่งติดลิมิต ~50MB และกิน RAM มือถือ)
- เมื่อสมาชิกเลือกไฟล์ Frontend จะส่งเฉพาะ Metadata (`memberName`, `taskKey`, `originalName`, `mimeType`, `fileSize`, `origin`) ไปยัง `Code.gs`
- `Code.gs` ตรวจสอบว่าโฟลเดอร์เป้าหมายอยู่ภายใต้ `ROOT_FOLDER_ID` จริง, คำนวณชื่อไฟล์ใหม่อัตโนมัติ (`[ชื่อสมาชิก]_[ประเภทงาน]_[ลำดับ].[นามสกุล]`), แล้วเรียก Google Drive API v3 เพื่อสร้าง **Resumable Upload Session URL** พร้อมแนบ Header `Origin` ของหน้าเว็บ
- Frontend จะแบ่งไฟล์เป็นก้อนขนาด **8 MB** (พหุคูณของ 256 KB ตามข้อกำหนด Google Drive API) แล้วอัปโหลดตรงเข้า Google Drive ทีละส่วนผ่าน `XMLHttpRequest` โดย **ไม่ต้องส่ง OAuth Token มายังเบราว์เซอร์** พร้อมแสดง Progress Bar (%) แบบเรียลไทม์ และรองรับการ Retry / Resume อัตโนมัติหากสัญญาณมือถือสะดุด

---

## การแก้ปัญหาที่พบบ่อย (Troubleshooting)

| อาการที่พบ | สาเหตุและวิธีแก้ไข |
| --- | --- |
| หน้าเว็บขึ้นแถบ *"โหมดตัวอย่าง (Demo Mode)"* | ยังไม่ได้วาง Web App URL ใน `config.js` (`SCRIPT_URL`) |
| อัปโหลดวิดีโอขึ้น Error CORS เมื่อเปิดไฟล์ในเครื่อง | ห้ามดับเบิลคลิกเปิด `index.html` แบบ `file://` ให้ Deploy ขึ้น GitHub Pages / Cloudflare Pages หรือรัน Local Server เช่น `npx serve .` |
| มือถือไม่อนุญาตให้กดอัดเสียงข้อ 4 | เบราว์เซอร์บังคับให้ใช้ไมโครโฟนผ่าน **HTTPS** เท่านั้น (ใช้ได้ทันทีเมื่อ Deploy บน GitHub Pages / Cloudflare Pages) |
| ไม่พบโฟลเดอร์งานบางข้อ | ตรวจสอบชื่อโฟลเดอร์ใน Google Drive ว่าสะกดตรงกับ `CONFIG.TASKS` ใน `backend/Code.gs` (รวมช่องว่างและเครื่องหมายขีด) |
| อัปโหลดแล้วเพื่อนไม่เห็นไฟล์ใหม่ทันที | กดปุ่ม **ซิงก์ข้อมูล** มุมขวาบน เพื่อดึงสถานะล่าสุดจาก Google Drive |
