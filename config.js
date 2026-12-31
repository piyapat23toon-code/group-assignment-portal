/**
 * =============================================================================
 * Frontend Configuration — แก้ไข URL และลิงก์อ้างอิงทั้งหมดได้ที่ไฟล์นี้
 * =============================================================================
 */
export const APP_CONFIG = {
  // 1. วาง Google Apps Script Web App URL ที่ได้จากการ Deploy ที่นี่
  //    ตัวอย่าง: 'https://script.google.com/macros/s/AKfycbxxxxxxxxxxxxxxxx/exec'
  //    หากปล่อยว่างไว้ ระบบจะเปิดโหมดตัวอย่าง (Demo Mode) ให้ทดสอบหน้าตาก่อนเชื่อมต่อจริง
  SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbwvrqB4aWQRyi-GVNAZbVwElacoO7g5vDI1xpk9eKKZMN8baMRK1uCQ0L6h01lF1eM48w/exec',

  // 2. ข้อมูลหัวเว็บ
  PORTAL_TITLE: 'ระบบส่งไฟล์งานกลุ่ม',
  PORTAL_SUBTITLE: 'Taste & Tell · อัปโหลดตรงเข้า Google Drive',
  ROOT_DRIVE_URL: 'https://drive.google.com/drive/folders/1EuGAPduDzCVqTq6EzSQCZGbaLl6nvm_3',

  // 2.1 กล่องข้อความแจ้งเตือนกำหนดส่งและสวัสดีปีใหม่ (แสดงด้านบนทุกหน้า)
  DEADLINE_BANNER: {
    enabled: true,
    deadlineText: 'ส่งได้จนถึงวันที่ 1 มกราคม 2570 เวลา 20.00 น.',
    greetingText: 'สวัสดีปีใหม่ 2570 ขอให้ทุกคนมีความสุข ความเจริญ'
  },

  // 3. ลิงก์อ้างอิงที่แสดงด้านบนหน้าส่งงานรายบุคคล (แก้ไข URL หรือเพิ่ม/ลบรายการได้ตามต้องการ)
  REFERENCE_LINKS: [
    {
      key: 'script',
      label: 'บทพูดนำเสนอ (Script)',
      description: 'สคริปต์และลำดับการพูดสำหรับถ่ายคลิปข้อ 2 (ใช้ร่วมกันทุกคน)',
      url: 'https://drive.google.com/file/d/1zm-ZbQjWkFQkpoPSr7nguTQAqmMUzUX6/view?usp=sharing',
      icon: 'file-text'
    },
    {
      key: 'menu',
      label: 'รายการเมนูอาหาร',
      description: 'ข้อมูลรายการอาหารประกอบการสัมภาษณ์และตัดต่อ (ใช้ร่วมกันทุกคน)',
      url: 'https://drive.google.com/file/d/1FBnOudw4gd6FE-g39x_jxclT25vf59Ok/view?usp=sharing',
      icon: 'utensils'
    },
    {
      key: 'drive',
      label: 'โฟลเดอร์ Google Drive กลุ่ม',
      description: 'เปิดดูโฟลเดอร์งานรวมทั้งหมดบน Google Drive',
      url: 'https://drive.google.com/drive/folders/1EuGAPduDzCVqTq6EzSQCZGbaLl6nvm_3',
      icon: 'folder-open'
    }
  ],

  // 4. ขนาด Chunk สำหรับ Resumable Upload (ต้องเป็นพหุคูณของ 256 KB เท่านั้น)
  //    8 MB = 8 * 1024 * 1024 = 8,388,608 bytes (เหมาะกับไฟล์วิดีโอ 50MB - 500MB+ บนมือถือ)
  UPLOAD_CHUNK_SIZE_BYTES: 8 * 1024 * 1024,

  // 5. รายละเอียดงานทั้ง 5 ข้อ (key และ folderName ต้องตรงกับ backend/Code.gs)
  TASKS: [
    {
      key: 'task_1_1',
      code: '1.1',
      title: 'ภาพถ่ายคู่ตอนสัมภาษณ์',
      shortTitle: 'ภาพคู่ (3 รูป)',
      folderName: 'ภาพ-ที่ถ่ายคู่ตอนสัมภาษณ์',
      renameSlug: 'ภาพคู่สัมภาษณ์',
      requiredCount: 3,
      unitLabel: 'รูป',
      multiple: true,
      icon: 'image',
      accept: 'image/*,.heic,.heif',
      allowedMimePrefixes: ['image/'],
      allowedExtensions: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'gif'],
      fileTypeLabel: 'รองรับไฟล์รูปภาพ (.jpg, .png, .webp, .heic)',
      description: 'อัปโหลดรูปภาพที่ถ่ายคู่ขณะสัมภาษณ์ให้ครบ 3 รูป สามารถเลือกอัปโหลดพร้อมกันทีเดียวหลายรูปได้',
      notice: null,
      specialFeature: null
    },
    {
      key: 'task_1_2',
      code: '1.2',
      title: 'คลิปขณะสัมภาษณ์ 3 คน',
      shortTitle: 'คลิปสัมภาษณ์ (3 คลิป)',
      folderName: 'คลิป-ขณะสัมภาษณ์ 3 คน',
      renameSlug: 'คลิปขณะสัมภาษณ์',
      requiredCount: 3,
      unitLabel: 'คลิป',
      multiple: true,
      icon: 'video',
      accept: 'video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.3gp',
      allowedMimePrefixes: ['video/'],
      allowedExtensions: ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', '3gp'],
      fileTypeLabel: 'รองรับไฟล์วิดีโอ (.mp4, .mov, .webm) ขนาดใหญ่ 500MB+',
      description: 'อัปโหลดคลิปวิดีโอขณะสัมภาษณ์ให้ครบ 3 คลิป (สัมภาษณ์ 1 คน ต่อ 1 คลิป) สามารถเลือกอัปโหลดพร้อมกันหรือทีละคลิปได้',
      notice: 'ไฟล์วิดีโอขนาดใหญ่จะอัปโหลดแบบแบ่งส่วน (Chunked Upload) กรุณาเปิดหน้าจอไว้จนกว่าจะครบ 100%',
      specialFeature: null
    },
    {
      key: 'task_2',
      code: '2',
      title: 'คลิปสำหรับตัดต่อตามบทพูด',
      shortTitle: 'คลิปตามบท',
      folderName: 'คลิป-สำหรับตัดต่อตามบทพูด',
      renameSlug: 'คลิปนำเสนอตามบท',
      requiredCount: 1,
      unitLabel: 'คลิป',
      multiple: false,
      icon: 'clapperboard',
      accept: 'video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.3gp',
      allowedMimePrefixes: ['video/'],
      allowedExtensions: ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', '3gp'],
      fileTypeLabel: 'รองรับไฟล์วิดีโอ (.mp4, .mov, .webm) ขนาดใหญ่ 500MB+',
      description: 'อัปโหลดคลิปตัวเองนำเสนอตามบทพูดที่ได้รับมอบหมาย สำหรับนำไปตัดต่อรวมเป็นวิดีโอกลุ่ม',
      notice: 'ข้อกำหนดสำคัญ: สวมชุดที่มีตรามหาวิทยาลัยหรือชุดสุภาพ และตั้งกล้องให้เห็นครึ่งตัวบน (Half-body) ชัดเจน',
      specialFeature: null
    },
    {
      key: 'task_3',
      code: '3',
      title: 'เขียนประโยคจากการสัมภาษณ์',
      shortTitle: 'บทสัมภาษณ์',
      folderName: 'เขียน-ประโยคจากการสัมพาษณ์',
      renameSlug: 'ประโยคสัมภาษณ์',
      requiredCount: 1,
      unitLabel: 'ไฟล์',
      multiple: true,
      icon: 'file-pen-line',
      accept: '.pdf,.doc,.docx,.txt,.rtf,.odt,image/*,.heic,.heif',
      allowedMimePrefixes: ['image/', 'application/pdf', 'text/plain', 'application/msword', 'application/vnd.openxmlformats-officedocument'],
      allowedExtensions: ['pdf', 'doc', 'docx', 'txt', 'rtf', 'odt', 'jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'],
      fileTypeLabel: 'รองรับไฟล์ PDF, Word (.docx), รูปภาพ หรือข้อความ (.txt)',
      description: 'ส่งสรุปประโยคจากการสัมภาษณ์ เลือกอัปโหลดเป็นไฟล์เอกสาร/รูปถ่าย หรือพิมพ์ข้อความส่งตรงผ่านหน้าเว็บได้ทันที',
      notice: null,
      specialFeature: 'text'
    },
    {
      key: 'task_4',
      code: '4',
      title: 'คลิปเสียงแนะนำตัว',
      shortTitle: 'เสียงแนะนำตัว',
      folderName: 'คลิปเสียง-แนะนำตัว',
      renameSlug: 'เสียงแนะนำตัว',
      requiredCount: 1,
      unitLabel: 'ไฟล์',
      multiple: false,
      icon: 'mic',
      accept: 'audio/*,.mp3,.m4a,.wav,.ogg,.webm,.aac,.flac',
      allowedMimePrefixes: ['audio/'],
      allowedExtensions: ['mp3', 'm4a', 'wav', 'ogg', 'webm', 'aac', 'flac', 'mp4'],
      fileTypeLabel: 'รองรับไฟล์เสียง (.mp3, .m4a, .wav, .ogg) หรืออัดเสียงผ่านเว็บ',
      description: 'อัปโหลดไฟล์เสียงแนะนำตัว หรือกดอัดเสียงผ่านไมโครโฟนบนหน้าเว็บเพื่อฟังทวนและส่งได้ทันที',
      notice: 'สคริปต์ที่ต้องพูด: "I am [ชื่อ นามสกุล]" (ใช้ชื่อ-นามสกุลจริง ไม่ใช่ชื่อเล่น) — แนะนำให้อัดในที่เงียบและเว้นจังหวะก่อน-หลังพูดเล็กน้อย',
      specialFeature: 'audio-recorder'
    }
  ]
};
