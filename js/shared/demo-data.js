/**
 * demo-data.js：示範用的假資料（沒登入時畫面用的就是這份）
 *
 * 紀錄原則：一次儲存 = 一筆照護紀錄 = 一組 execTime + 一位 operator
 * 同一筆紀錄的多個欄位（例如生命徵象 BP/HR/BT/RR/SpO2）共用同一組 execTime / operator，
 * 不為個別欄位另外建立時間與護理師
 */
const CareMasterDB_todayStr = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
})();

// 示範資料：各時段照醫囑要給的藥（跟下面 medicationOrders 一致），用來產生範例給藥紀錄
const DEMO_MEDS_BY_HOUR = {
  "05": ["Tramadol 1/2#", "Transamin 1#", "Mgo 2#", "Morpride 1#", "Kascoal 1#", "Trajenta 1#"],
  "09": ["Forlax 1pk"],
  "11": ["Tramadol 1/2#", "Transamin 1#", "Mgo 2#", "Norvasc 1#", "Diovan 1#", "Actein 1#", "益生菌 1pk"],
  "17": ["Tramadol 1/2#", "Transamin 1#", "Mgo 2#", "Morpride 1#", "Kascoal 1#"],
  "23": ["Tramadol 1/2#", "Transamin 1#", "Morpride 1#", "Kascoal 1#", "Diovan 1#", "益生菌 1pk"]
};

const CareMasterDB = {
  // 病人資料（登入後由資料庫 patients 表載入，欄位一樣）
  //   careLevel 照護等級、nextVisitAt 下一次返診
  patient: {
    name: "奶奶", bed: "VIP-01", supervisor: "培雅", careLevel: "居家全日照護",
    nextVisitAt: (() => { const d = new Date(); d.setDate(d.getDate() + 8); d.setHours(14, 0, 0, 0); return d.toISOString(); })()
  },

  // 1-1. 【實際班別】每日 2 位護理師輪班（正式確認之排班規則）
  //      白班：08:00 ～ 20:00
  //      夜班：20:00 ～ 隔日 08:00
  //      沒有「大夜／白班／小夜」三班制
  workShifts: {
    day:   { id: "day",   label: "白班", start: "08:00", end: "20:00" },
    night: { id: "night", label: "夜班", start: "20:00", end: "08:00", crossDay: true }
  },

  staffList: ["陳雅婷", "林護理師", "陳護理師", "張護理師"],

  // 1-2. 【當日紀錄人員時段】不是班別，只是「當日紀錄的人員設定區段」
  //      照護紀錄以日期為單位（00:00～24:00），夜班會被日期切成兩段：
  //        00-08 → 前一日 20:00 開始的夜班「後半段」
  //        08-20 → 當日白班
  //        20-24 → 當日 20:00 開始的新夜班「前半段」
  //      因此 00-08 與 20-24 可能是不同護理師，必須各自獨立設定，不可強制同步為同一人
  //      三個時段同時存在，非互斥選項
  staffSlots: {
    "00-08": { id: "00-08", label: "00:00～08:00", belongsTo: "night", note: "前一日夜班後半段", nurse: "林護理師" },
    "08-20": { id: "08-20", label: "08:00～20:00", belongsTo: "day",   note: "當日白班",         nurse: "陳雅婷" },
    "20-24": { id: "20-24", label: "20:00～24:00", belongsTo: "night", note: "當日夜班前半段",   nurse: "陳護理師" }
  },

  // 4. 交班事項 (規格書第4項)
  // 三個紀錄時段（00-08／08-20／20-24）各自獨立交班，避免只有一段被記錄、其他兩段的交接內容遺失
  handover: {
    nurseNotes: {
      "00-08": "夜間翻身按時執行，血氧與心跳平穩，奶奶睡眠品質良好，僅 02:00 醒來喝水一次，接手白班同仁請留意早餐前空腹血糖",
      "08-20": "上午已完成洗頭與薦椎傷口換藥，奶奶今日精神佳下午 15:00 預計安排下床坐輪椅 30 分鐘，請接班同仁留意抽血 CBC 檢驗值與補水",
      "20-24": "晚間用藥已依時給予，情緒穩定，8 點後未再進食，請接手大夜同仁留意翻身時間與夜間排尿狀況"
    },
    // aiSummary：原本留空字串（意思是「實際內容由 nurse.html 的 generateHandoverSummary() 動態產生後回寫」），
    // 但這是靜態展示資料、頁面之間沒有共用後端狀態，peiya.html 單獨開啟時永遠讀不到那個動態產生的內容，
    // 畫面就會一直是空的改成先放一段示範文字，之後真的接上動態產生／後端時再取代這裡即可
    aiSummary: "今日照護總結：生命徵象量測 4 筆、血糖／胰島素 2 筆、飲食攝取（水／牛奶）6 筆、排泄紀錄 3 筆、照護處置（翻身／清潔／按摩）5 筆上午已完成洗頭與薦椎傷口換藥，奶奶精神狀況良好；下午安排下床坐輪椅活動 30 分鐘薦椎處、左足跟兩處傷口持續未癒合追蹤中，建議留意肉芽生長與滲液狀況；今日水分攝取穩定，暫無明顯脫水徵象"
  },

  // 5. 家務清單 (規格書第5項)
  houseworks: [
    { id: "h1", task: "輪椅坐墊擦拭與消毒", done: true },
    { id: "h2", task: "製氧機濾網清潔", done: false },
    { id: "h3", task: "奶奶臥室紫外線燈照射消毒 30 分鐘", done: false }
  ],

  // 6. 今日待辦 (規格書第6項 - 培雅指定臨時任務)
  todayTasks: [
    { id: "t1", title: "協助抽血檢查 CBC/DC", time: "14:00", note: "檢體請放置冰箱 2 號保鮮盒", done: true, isUrgent: true, assignedAt: "13:40", notified: false, date: CareMasterDB_todayStr },
    { id: "t2", title: "加強左腳水腫按摩與抬高", time: "16:00", note: "順時鐘由下往上塗乳液", done: false, isUrgent: false, assignedAt: "15:10", notified: false, date: CareMasterDB_todayStr }
  ],

  // 4-1. 培雅指定「測量／攝取數值」但指定日期不是今天：先放這裡排隊，
  //      等 nurse.html 開啟當天畫面時（date 等於系統當天）才會真的套用進 hourlyRecords
  //      { id, date, hour, type, typeLabel, value, assignedAt, applied }
  pendingHourAssignments: [],

  // 7. 購物清單 (規格書第7項)
  //    只保留原始資料：id／item／start／end／done
  //    剩餘天數、是否尚未開始／進行中／今天到期／已逾期，一律由 nurse.html 的
  //    getShoppingDateStatus() 依 start、end 與「當日日期」即時計算，不再寫死 daysLeft
  shoppingList: [
    { id: "s1", item: "3M 滅菌紗布 4x4 (5包)", start: "08/24", end: "08/26", done: false },
    { id: "s2", item: "速立康藥膏 (2條)", start: "08/22", end: "08/25", done: false },
    // doneAt：demo 用的「完成當下」固定時間戳（2026-08-24 10:30），不可在 render／purge 時重新取得 Date.now()，
    //         否則採購完成後保留 7 天的規則永遠不會到期
    { id: "s3", item: "D+配方營養品 (1箱)", start: "08/20", end: "08/24", done: true, doneAt: new Date("2026-08-24T10:30:00").getTime() }
  ],

  // 9. 固定處置與更換提醒 (規格書第9項 - 10項完整倒數)
  //    正式計算來源為 lastDate + cycleDays + 今天日期；
  //    以下的 nextDate／daysLeft 只是「上次計算後的快取值」，
  //    nurse.html 於頁面載入與每次渲染／提醒前都會呼叫 refreshDisposalDates() 重新計算，
  //    不以這裡的固定數字為準（PICC CD 3 天、PICC Cap 4 天的固定更換提醒必須保留）
  //    demoDaysLeft：demo 用的「目前應顯示剩餘天數」，refreshDisposalDates() 會依這個值＋今天日期
  //    即時反推 lastDate，讓逾期狀況不會因為打開 demo 的日期不同而越來越誇張（多數項目應正常，只留 1 項輕微逾期示意）
  // verb：這個項目到期時該做的動作（用於「剩 X 天需＿＿」等提醒文字）
  //       大多數項目是「更換」耗材／用品，但洗頭是「執行」的照護動作，不是更換東西，
  //       因此獨立給 "執行" 動詞，避免出現「洗頭…需更換」這種語意不通的句子
  disposals: [
    { id: "d1", name: "尿管", cycle: "每 1 週", cycleDays: 7, verb: "更換", demoDaysLeft: -1, lastDate: "2026-08-18", nextDate: "2026-08-25", daysLeft: -1, history: [{ changedAt: "2026-08-18 09:12", operator: "陳雅婷", note: "常規更換" }] },
    { id: "d2", name: "鼻胃管", cycle: "每 1.5 個月", cycleDays: 45, verb: "更換", demoDaysLeft: 20, lastDate: "2026-07-20", nextDate: "2026-09-03", daysLeft: 20, history: [{ changedAt: "2026-07-20 10:00", operator: "林護理師", note: "常規更換" }] },
    { id: "d3", name: "造口", cycle: "每 6 天", cycleDays: 6, verb: "更換", demoDaysLeft: 2, lastDate: "2026-08-20", nextDate: "2026-08-26", daysLeft: 2, history: [{ changedAt: "2026-08-20 14:30", operator: "陳護理師", note: "常規更換" }] },
    { id: "d4", name: "PICC", cycle: "每 1 年", cycleDays: 365, verb: "更換", demoDaysLeft: 70, lastDate: "2025-11-10", nextDate: "2026-11-10", daysLeft: 70, history: [{ changedAt: "2025-11-10 11:00", operator: "陳雅婷", note: "常規更換" }] },
    { id: "d5", name: "PICC CD", cycle: "每 3 天", cycleDays: 3, verb: "更換", demoDaysLeft: 2, lastDate: "2026-08-22", nextDate: "2026-08-25", daysLeft: 2, history: [{ changedAt: "2026-08-22 09:00", operator: "陳雅婷", note: "常規更換" }] },
    { id: "d6", name: "PICC Cap", cycle: "每 4 天", cycleDays: 4, verb: "更換", demoDaysLeft: 3, lastDate: "2026-08-21", nextDate: "2026-08-25", daysLeft: 3, history: [{ changedAt: "2026-08-21 09:00", operator: "林護理師", note: "常規更換" }] },
    { id: "d7", name: "洗頭", cycle: "每 3 天", cycleDays: 3, verb: "執行", demoDaysLeft: 1, lastDate: "2026-08-22", nextDate: "2026-08-25", daysLeft: 1, history: [{ changedAt: "2026-08-22 09:30", operator: "陳雅婷", note: "常規洗頭" }] },
    { id: "d8", name: "床單", cycle: "每 30 天", cycleDays: 30, verb: "更換", demoDaysLeft: 18, lastDate: "2026-08-01", nextDate: "2026-08-31", daysLeft: 18, history: [{ changedAt: "2026-08-01 10:00", operator: "陳護理師", note: "常規更換" }] },
    { id: "d9", name: "被子", cycle: "每 30 天", cycleDays: 30, verb: "更換", demoDaysLeft: 18, lastDate: "2026-08-01", nextDate: "2026-08-31", daysLeft: 18, history: [{ changedAt: "2026-08-01 10:05", operator: "陳護理師", note: "常規更換" }] },
    { id: "d10", name: "枕套", cycle: "每 30 天", cycleDays: 30, verb: "更換", demoDaysLeft: 18, lastDate: "2026-08-01", nextDate: "2026-08-31", daysLeft: 18, history: [{ changedAt: "2026-08-01 10:05", operator: "陳護理師", note: "常規更換" }] }
  ],

  // 12. 數據圖表歷史數據
  chartData: {
    hours: ["00:00", "05:00", "09:00", "11:00", "14:00", "17:00", "21:00"],
    bt: [36.4, 36.5, 36.6, 36.8, 36.7, 36.9, 36.6],
    pulse: [68, 70, 75, 78, 72, 80, 74],
    resp: [16, 18, 17, 19, 18, 20, 18],
    sugar: [105, 110, 125, 135, 120, 142, 118],
    spo2: [98, 98, 99, 98, 97, 98, 99],
    // BP 需完整保存收縮壓與舒張壓（顯示為 XXX/XX），兩條數列一一對應 hours
    // 05:00 與 11:00 與 hourlyRecords 的實際紀錄一致（118/75、120/78）；
    // 其餘時間點與既有 bpSystolic 同屬示意資料
    bpSystolic:  [115, 118, 122, 120, 125, 119, 121],
    bpDiastolic: [72,  75,  78,  78,  82,  76,  79],
    insulin: [0, 0, 0, 2, 0, 2, 0],

    // 過去 30 天的「每日代表值」，供數據圖表頁的「本週／本月」時間區間切換使用
    // 陣列順序為「最舊到最新」，最後一筆對應到「今天」；
    // 對應的日期標籤一律由 nurse.html 依「今天」即時往回推算（不寫死日期字串），
    // 避免像固定處置提醒那樣，隨著真實時間經過，寫死的日期跟「今天」越差越多天
    history30d: {
      bt:          [36.6, 36.5, 36.4, 36.3, 36.4, 36.5, 36.6, 36.5, 36.4, 36.3, 36.2, 36.2, 36.1, 36.1, 36.1, 36.2, 36.1, 36.1, 36.2, 36.1, 36.2, 36.3, 36.2, 36.1, 36.2, 36.2, 36.1, 36.1, 36.2, 36.2],
      pulse:       [76, 78, 79, 82, 81, 82, 84, 85, 88, 89, 91, 87, 85, 83, 80, 78, 74, 73, 74, 73, 72, 69, 67, 71, 72, 73, 70, 72, 69, 68],
      resp:        [19, 20, 20, 21, 22, 22, 22, 20, 20, 19, 18, 19, 21, 20, 21, 20, 21, 21, 21, 20, 20, 19, 20, 21, 20, 20, 21, 21, 20, 19],
      sugar:       [113, 116, 123, 121, 110, 108, 119, 120, 131, 140, 128, 134, 138, 139, 133, 137, 127, 126, 125, 136, 145, 139, 139, 131, 141, 150, 145, 149, 151, 143],
      spo2:        [98, 98, 99, 99, 98, 98, 97, 98, 98, 99, 99, 98, 99, 99, 99, 99, 98, 98, 99, 98, 98, 98, 98, 98, 98, 98, 98, 98, 98, 97],
      bpSystolic:  [126, 128, 127, 127, 123, 119, 117, 118, 115, 112, 107, 108, 105, 110, 114, 109, 106, 108, 105, 100, 105, 106, 106, 109, 113, 109, 104, 104, 103, 102],
      bpDiastolic: [79, 80, 84, 81, 80, 79, 82, 80, 77, 77, 76, 74, 72, 76, 75, 78, 79, 75, 79, 82, 85, 89, 92, 89, 89, 87, 86, 82, 81, 85],
      insulin:     [2, 2, 2, 2, 3, 2, 0, 0, 2, 0, 0, 3, 3, 0, 2, 0, 0, 3, 2, 3, 3, 0, 0, 3, 0, 0, 0, 3, 0, 0]
    }
  },

  // 13. 每月紀錄總表
  //     只保存原始資料：date／water／milk／ivf／u／s
  //     「引流」欄不在這裡保存：改由 nurse.html 的 getDrainTextForDate() 從當日實際的
  //     每小時引流紀錄（hourlyRecords[h].drainage）自動帶入，月表不需要另外填寫，
  //     且引流只顯示、不計入 Output（Output 仍為 U + S）
  //     calories／intake／output／total 一律由 nurse.html 的 calcMonthlyRow() 依公式計算：
  //       熱量 = 牛奶 c.c.（牛奶 1 c.c. = 1 卡）
  //       Intake = 水 + 牛奶 + IVF
  //       Output = U + S + 引流（引流量納入 Output，欄位仍獨立顯示詳細文字）
  //       Total  = Intake - Output
  //     「每日 CD／CAP 紀錄」已依最新需求整項刪除（cdCap 欄位移除）；
  //     這與 disposals 中的 PICC CD（3 天）／PICC Cap（4 天）固定更換提醒無關，那兩項必須保留
  //     共 30 天示意資料（最舊到最新，最後一筆＝今天），供醫師報表的「本週／本月」體液平衡表使用；
  //     不在這裡寫死 date 欄位，改由 nurse.html 的 reseedMonthlyTableDates() 依「今天」即時往回推算，
  //     避免像固定處置提醒那樣，寫死的日期隨真實時間經過跟「今天」越差越多天
  monthlyTable: [
    { water: 460, milk: 370, ivf: 960, u: 1110, s: 160 },
    { water: 430, milk: 360, ivf: 910, u: 1190, s: 150 },
    { water: 440, milk: 360, ivf: 970, u: 1250, s: 120 },
    { water: 410, milk: 330, ivf: 990, u: 1320, s: 130 },
    { water: 410, milk: 300, ivf: 1020, u: 1280, s: 100 },
    { water: 400, milk: 280, ivf: 1000, u: 1260, s: 80 },
    { water: 360, milk: 290, ivf: 1110, u: 1230, s: 80 },
    { water: 360, milk: 290, ivf: 1200, u: 1310, s: 80 },
    { water: 350, milk: 280, ivf: 1190, u: 1350, s: 80 },
    { water: 350, milk: 280, ivf: 1200, u: 1280, s: 80 },
    { water: 350, milk: 280, ivf: 1070, u: 1220, s: 80 },
    { water: 350, milk: 270, ivf: 1130, u: 1160, s: 80 },
    { water: 350, milk: 290, ivf: 1170, u: 1110, s: 80 },
    { water: 380, milk: 300, ivf: 1200, u: 1110, s: 80 },
    { water: 350, milk: 280, ivf: 1200, u: 1120, s: 80 },
    { water: 350, milk: 290, ivf: 1140, u: 1080, s: 110 },
    { water: 360, milk: 290, ivf: 1100, u: 980, s: 120 },
    { water: 400, milk: 320, ivf: 1150, u: 960, s: 90 },
    { water: 400, milk: 330, ivf: 1010, u: 930, s: 80 },
    { water: 390, milk: 320, ivf: 1000, u: 950, s: 80 },
    { water: 430, milk: 350, ivf: 900, u: 1040, s: 80 },
    { water: 400, milk: 320, ivf: 780, u: 1080, s: 80 },
    { water: 420, milk: 320, ivf: 650, u: 1080, s: 110 },
    { water: 410, milk: 340, ivf: 730, u: 1100, s: 150 },
    { water: 380, milk: 310, ivf: 620, u: 1140, s: 140 },
    { water: 350, milk: 310, ivf: 540, u: 1050, s: 140 },
    { water: 350, milk: 280, ivf: 510, u: 1130, s: 110 },
    { water: 380, milk: 290, ivf: 620, u: 1180, s: 80 },
    { water: 350, milk: 310, ivf: 500, u: 1260, s: 80 },
    { water: 360, milk: 310, ivf: 480, u: 1320, s: 80 }
  ],

  // 14-B. 培雅調整歷史（第 36 項）
  //       每一次培雅調整都往陣列後面累加，永遠不覆蓋前一次的調整；
  //       聊天訊息（chatMessages）只負責對話，正式的調整來源是這個陣列
  //       欄位：{ timestamp, date, targetTime, type, itemKey, content, previousValue, newValue, adjustedBy }

  // 15. 歷史照護紀錄（第 37 項）以 YYYY-MM-DD 為索引，方便未來直接改成後端查詢
  //     { "2026-08-31": [ { date, time, type, category, content, operator, source, itemKey } ] }
  //     source：nurse＝護理師實際紀錄／peiya＝培雅指定或調整（兩者必須可區分）
  //     Prototype 階段存在記憶體中，重新整理會回到初始狀態
  historyByDate: {},

  // 14. 聊天室假資料
  chatMessages: [
    { sender: "peiya", name: "培雅", time: "13:45", text: "姵綺，下午 14:00 請幫奶奶補水 100c.c.，並協助抽血檢查 CBC", read: true },
    { sender: "nurse", name: "陳雅婷", time: "13:50", text: "收到培雅，已設好 14:00 抽血與補水，檢體會放置冰箱 2 號保鮮盒", read: true }
  ],

  // 12項常規藥物清單
  medicationOrders: [
    { name: "Tramadol 1/2#", freq: "Q6h", hours: ["05", "11", "17", "23"] },
    { name: "Transamin 1#", freq: "Qid", hours: ["05", "11", "17", "23"] },
    { name: "Forlax 1pk", freq: "QD", hours: ["09"] },
    { name: "Mgo 2#", freq: "Tid", hours: ["05", "11", "17"] },
    { name: "Morpride 1#", freq: "Tid", hours: ["05", "17", "23"] },
    { name: "Kascoal 1#", freq: "Tid", hours: ["05", "17", "23"] },
    { name: "Norvasc 1#", freq: "QD", hours: ["11"] },
    { name: "Diovan 1#", freq: "Q12h", hours: ["11", "23"] },
    { name: "Actein 1#", freq: "QD", hours: ["11"] },
    { name: "益生菌 1pk", freq: "Q12h", hours: ["11", "23"] },
    { name: "Trajenta 1#", freq: "QDAC", hours: ["05"] },
    // weekdays 以 JS getDay() 為準：0=週日、1=週一 ... 6=週六，因此二/四/六 = [2, 4, 6]
    { name: "Iron 1bot", freq: "Q2.4.6W (每週二/四/六 21點)", hours: ["21"], weekdays: [2, 4, 6] }
  ],

  // 傷口清單與藥膏
  //  status      ：未癒合／已癒合
  //  createdDate ：傷口建立日期（YYYY-MM-DD）
  //  healedDate  ：標記為已癒合的日期；未癒合為 null
  //                已癒合的傷口「當天仍可查看，隔日起不再出現在目前傷口清單」，
  //                但資料一律保留不刪除，歷史紀錄才不會消失
  //  ointments   ：目前使用的藥膏（複選，陣列，可同時使用多種藥膏）
  //  history     ：歷次塗藥紀錄陣列 { date, time, ointments, operator }，每次換藥往前累加，不覆蓋
  wounds: [
    {
      id: "w1", location: "薦椎處", status: "未癒合",
      createdDate: "2026-08-24", healedDate: null, ointments: ["速立康"],
      history: [ { date: "2026-08-24", time: "09:30", ointments: ["速立康"], operator: "陳雅婷" } ]
    },
    {
      id: "w2", location: "左足跟", status: "未癒合",
      createdDate: "2026-08-24", healedDate: null, ointments: ["Neomycine"],
      history: [ { date: "2026-08-24", time: "09:35", ointments: ["Neomycine"], operator: "陳雅婷" } ]
    }
  ],
  availableOintments: ["Neomycine", "眼藥膏", "速立康", "強力施美", "黴菌藥", "類固醇", "灰指甲藥"],

  // 00:00 ~ 23:00 完整 24 小時資料槽
  hourlyRecords: {}
};

// 初始化 00:00 ~ 23:00 每小時數據（00:00 在最前面）
(function initHourlyData() {
  // 【水】培雅批註已確認固定時段與固定容量：
  //       05／11／14／17／23 → 每次 60 c.c.；09／21 → 每次 250 c.c.；其餘時段無常規（plan = null）
  // 【牛奶】培雅批註已確認固定時段：05／11／14／17／23；
  //         常規內容為 DM 40 c.c. + D+ 150 c.c.（isRegular = true 代表該時段為固定灌食時段）

  for (let i = 0; i < 24; i++) {
    const h = i.toString().padStart(2, "0");

    CareMasterDB.hourlyRecords[h] = {
      hour: h,
      isCompleted: ["00", "05", "09", "11"].includes(h),
      peiyaNotice: (h === "14") 
        ? "14:00 指定水分 100 c.c.；14:00 需執行抽血檢查 CBC/DC" 
        : (h === "11" ? "11:00 指定水分 80 c.c.；需驗飯前血糖並施打胰島素" : (h === "06" ? "06:00 晨間量測體溫，確認造口引流袋是否需排空" : null)),
      
      water: {
        // 固定時段常規水量（培雅批註）：05/11/14/17/23 = 60 c.c.；09/21 = 250 c.c.
        plan: (["05", "11", "14", "17", "23"].includes(h) ? 60 : (["09", "21"].includes(h) ? 250 : null)),
        peiyaAssigned: (h === "14") ? 100 : (h === "11" ? 80 : null),
        peiyaAssignedAt: (h === "14") ? "13:20" : (h === "11" ? "10:15" : null),
        // 以下為既有的「護理師實際紀錄」示範資料，不是常規設定
        actual: (h === "05" ? 60 : (h === "09" ? 250 : (h === "11" ? 80 : (h === "00" ? 0 : null)))),
        // 未消化：勾選後才記量與顏色；不納入 Intake／Output／Total（未提供計算規則）
        undigested: { checked: false, amount: "", color: "" },
        execTime: (h === "05" ? "05:08" : (h === "09" ? "09:05" : (h === "11" ? "11:08" : ""))),
        operator: (h === "05" ? "林護理師" : (["09", "11"].includes(h) ? "陳雅婷" : ""))
      },

      milk: {
        // 固定灌食時段（培雅批註）：05／11／14／17／23
        isRegular: ["05", "11", "14", "17", "23"].includes(h),
        planDM: 40,        // 已確認的常規內容：DM 牛奶 40 c.c.
        planLowRes: 150,   // 已確認的常規內容：D+牛奶 150 c.c.
        peiyaAssigned: null,
        peiyaAssignedAt: null,
        // actual：新的「牛奶實際量」單一欄位（c.c.）。舊資料只有 actualDM／actualLowRes 時，
        //         nurse.html 會 fallback 以兩者相加顯示，因此這裡的既有示範資料維持原樣不動
        actual: null,
        actualDM: (["05", "11"].includes(h)) ? 40 : null,
        actualLowRes: (["05", "11"].includes(h)) ? 150 : null,
        // 蛋白粉：勾選後才記匙數；不換算 c.c.／熱量／Intake（未提供換算規則）
        proteinPowder: { checked: false, scoops: null },
        execTime: (h === "05" ? "05:12" : (h === "11" ? "11:15" : "")),
        operator: (h === "05" ? "林護理師" : (h === "11" ? "陳雅婷" : ""))
      },

      // 藥物／INHL：一次儲存 = 一筆紀錄，勾選的藥物共用同一組 execTime / operator
      // peiyaAssigned／peiyaAssignedAt：培雅臨時調整的藥物／INHL 內容，
      // 與 CareMasterDB.medicationOrders 的常規醫囑分開保存，不覆蓋常規排程
      meds: {
        items: (DEMO_MEDS_BY_HOUR[h] && (h === "05" || h === "11")) ? DEMO_MEDS_BY_HOUR[h].slice() : [],
        note: "", peiyaAssigned: null, peiyaAssignedAt: null,
        execTime: (h === "05" ? "05:15" : (h === "11" ? "11:20" : "")),
        operator: (h === "05" ? "林護理師" : (h === "11" ? "陳雅婷" : ""))
      },

      // iv 的 peiyaAssigned 為培雅指定的點滴內容，護理師實際輸入仍存在 type／custom／ml
      // IV 公版已改為只有「其他（內容＋輸液量）」，不再預設任何 PICC 固定規格；
      // 若歷史資料中仍有舊的 "PICC 40ML"，護理師端仍可正常讀取與顯示
      iv: { type: "", custom: "", ml: "", peiyaAssigned: null, peiyaAssignedAt: null, execTime: "", operator: "" },
      glucose: {
        sugar: (h === "05" ? "110" : (h === "11" ? "135" : "")),
        insulin: (h === "11" ? "2U" : ""),
        execTime: (h === "05" ? "05:10" : (h === "11" ? "11:10" : "")),
        operator: (h === "05" ? "林護理師" : (h === "11" ? "陳雅婷" : ""))
      },
      urine: {
        amount: (h === "05" ? "200" : (h === "09" ? "250" : (h === "11" ? "200" : ""))),
        time: `${h}:00`,
        color: "淡黃",
        sediment: "無",
        custom: "",
        execTime: "",
        operator: ""
      },
      stool: {
        amount: (h === "09" ? "1次 / 120g" : ""),
        time: (h === "09" ? "09:10" : ""),
        // 性質選項（培雅批註）：稀／糊／軟／硬
        nature: (h === "09" ? "軟" : ""),
        // 排氣量選項（培雅批註）：一點／少／中／多
        gas: (h === "09" ? "一點" : ""),
        custom: "",
        // 這筆排便／排氣紀錄中是否同時進行腹部按摩；與獨立按摩卡的 rec.belly 完全分開，互不影響
        abdominalMassage: false,
        // 0914 會議：Anal 排便（勾選＋量）
        anal: { checked: false, amount: "" },
        execTime: "",
        operator: ""
      },
      // 引流：可辨識的實際 c.c. 納入 Output 計算（Output = U + S + 引流）
      drainage: {
        amount: (h === "08" ? "Anal 5" : ""),
        nature: "清澈淡紅",
        time: `${h}:00`,
        // 胃液引流與 PTCD：各自獨立勾選，勾選後才記顏色與量；量同樣納入 Output
        gastric: { checked: false, color: "", amount: "" },
        ptcd: { checked: false, color: "", amount: "" },
        execTime: "",
        operator: ""
      },
      turn: {
        position: (h === "00" ? "平" : (h === "05" ? "平" : (h === "09" ? "左" : (h === "11" ? "右" : (h === "14" ? "右" : "平"))))),
        time: `${h}:00`,
        execTime: "",
        operator: ""
      },
      // 身體清潔：一次勾選多項 = 一筆紀錄，共用同一組 execTime / operator
      clean: { items: (h === "09" ? ["洗臉", "Mouth care", "PP care"] : []), execTime: "", operator: "" },
      // 傷口換藥：一次儲存 = 一筆紀錄（詳細塗藥歷程仍記在 CareMasterDB.wounds）
      wounds: { items: [], execTime: "", operator: "" },
      // 精神活動：activityTime = 護理師填寫的「精神活動時間點」，
      //           time / execTime / operator 為系統的紀錄 metadata，兩者互不覆蓋
      mental: {
        activityTime: "",      // legacy：舊版的單一「活動時間點」，保留供舊資料顯示
        startTime: "",         // 新：活動開始時間
        endTime: "",           // 新：活動結束時間
        place: (["09", "14"].includes(h) ? "客廳" : "臥床"),
        // 淺眠／熟睡／哼哼聲已移到獨立的「睡眠」紀錄，精神活動不再包含睡眠內容
        activities: (h === "09" ? ["看電視", "聊天"] : (h === "14" ? ["看電視"] : [])),
        time: `${h}:00`,
        execTime: "",
        operator: ""
      },
      // 睡眠：獨立紀錄（起迄時間＋狀態複選），與精神活動分開
      sleep: (["00", "01", "02", "03", "04", "12", "22", "23"].includes(h) && Number(h) <= new Date().getHours()
        ? { startTime: `${h}:00`, endTime: `${h}:50`, states: [Number(h) % 3 ? "熟睡" : "淺眠"], other: "", execTime: `${h}:55`, operator: (Number(h) < 8 ? "林護理師" : (Number(h) < 20 ? "陳雅婷" : "陳護理師")) }
        : { startTime: "", endTime: "", states: [], other: "", execTime: "", operator: "" }),
      // 症狀：六項固定症狀＋該時段專屬的自訂症狀（custom 只屬於這個 hourlyRecords[h]，不是全域選項）
      symptoms: {
        cough: { checked: false, count: null },
        sneeze: { checked: false, count: null },
        pain: { checked: false, startTime: "", endTime: "" },
        hyperventilation: { checked: false, startTime: "", endTime: "" },
        nausea: { checked: false, count: null },
        vomit: { checked: false, count: null },
        custom: [],
        execTime: "",
        operator: ""
      },
      // 按摩與四肢水腫同屬一張卡、一次儲存，兩個物件共用同一組 execTime / operator
      // 按摩：有 execTime 就代表這個時段執行過按摩，沒有「是／否」欄位
      //       gas（排氣量）選項：無／一點／少／中／多
      // 0914 會議：一般按摩改為部位勾選（parts），不記排氣量；舊資料的 gas 保留相容
      belly: { parts: [], gas: "", execTime: "", operator: "" },
      // 處置按摩（培雅指定）：部位 手／腳／腹部，勾腹部才記錄排氣量 gas（無／一點／少／中／多）
      procMassage: { parts: [], gas: "", execTime: "", operator: "" },
      // 水腫：四個部位為複選，未勾選的部位一律為 null（不是「無」，也不預設 1+）；
      //       有勾選的部位程度只能是 1+／2+／3+／4+
      edema: { leftHand: null, rightHand: null, leftFoot: null, rightFoot: null, execTime: "", operator: "" },
      vitals: {
        bp: (h === "05" ? "118/75" : (h === "11" ? "120/78" : "")),
        hr: (h === "05" ? "70" : (h === "11" ? "72" : "")),
        bt: (h === "05" ? "36.5" : (h === "11" ? "36.6" : "")),
        rr: (h === "05" ? "18" : (h === "11" ? "18" : "")),
        spo2: (h === "05" ? "98%" : (h === "11" ? "98%" : "")),
        execTime: (h === "05" ? "05:05" : (h === "11" ? "11:05" : "")),
        operator: (h === "05" ? "林護理師" : (h === "11" ? "陳雅婷" : ""))
      },
      // 蒸氣／拍背／抽痰同屬胸腔治療一筆紀錄，共用同一組 execTime / operator
      chest: {
        steam: (h === "11" ? ["A+E+H/S", "拍背", "抽痰"] : []),
        suctionAmount: (h === "11" ? "少" : ""),
        suctionColor: (h === "11" ? "白" : ""),
        suctionDensity: (h === "11" ? "稀" : ""),
        note: "",
        execTime: (h === "11" ? "11:20" : ""),
        operator: (h === "11" ? "陳雅婷" : "")
      },
      note: (h === "11" ? "奶奶精神好，食慾佳" : ""),
      // 備註也是一筆紀錄
      noteMeta: { execTime: (h === "11" ? "11:25" : ""), operator: (h === "11" ? "陳雅婷" : "") }
    };
  }
})();

/* ==========================================================================
 * 16. 護理人員名單（排班用）＋ 新增人員
 *     每個人有「姓名」「在職狀態」（電話欄位保留在資料裡，畫面已不再使用）
 *     staffList（純姓名陣列）維持不變，供既有各處下拉選單相容使用；
 *     staffProfiles 只是 staffList 的在職狀態包裝，新增/移除人員時兩邊同步更新
 * ========================================================================== */
CareMasterDB.staffProfiles = [
  { id: "st1", name: "陳雅婷",   phone: "0912-000-001", active: true },
  { id: "st2", name: "林護理師", phone: "0912-000-002", active: true },
  { id: "st3", name: "陳護理師", phone: "0912-000-003", active: true },
  { id: "st4", name: "張護理師", phone: "", active: true }
];

// 新增護理人員：同步寫入 staffProfiles 與 staffList，供排班頁面呼叫
CareMasterDB.addStaffMember = function (name, phone) {
  name = (name || "").trim();
  if (!name) return null;
  if (CareMasterDB.staffProfiles.some(p => p.name === name)) return null;
  const id = "st" + Date.now();
  const profile = { id, name, phone: (phone || "").trim(), active: true };
  CareMasterDB.staffProfiles.push(profile);
  CareMasterDB.refreshStaffList();
  return profile;
};

// 移除護理人員（不刪除歷史紀錄裡的姓名，只是往後排班／指定人員時不再出現在名單中）
CareMasterDB.removeStaffMember = function (id) {
  const p = CareMasterDB.staffProfiles.find(x => x.id === id);
  if (!p) return null;
  CareMasterDB.staffProfiles = CareMasterDB.staffProfiles.filter(x => x.id !== id);
  CareMasterDB.refreshStaffList();
  return p;
};

// 下拉選單用的名單只放「在職」的人（新增、離職、復職、刪除後都要重算）
CareMasterDB.refreshStaffList = function () {
  CareMasterDB.staffList = (CareMasterDB.staffProfiles || []).filter(p => p.active).map(p => p.name);
};

// 某個名字現在的狀態：active 在職、inactive 離職、removed 已不在名單、"" 沒有名字
CareMasterDB.staffStatus = function (name) {
  name = String(name || "").trim();
  if (!name || name === "未排班") return "";
  const p = (CareMasterDB.staffProfiles || []).find(x => x.name === name);
  return p ? (p.active ? "active" : "inactive") : "removed";
};
// 排班下拉選單裡顯示的名字（離職、已刪除的加註）
CareMasterDB.staffLabel = function (name) {
  const st = CareMasterDB.staffStatus(name);
  return st === "inactive" ? `${name}（已離職）` : st === "removed" ? `${name}（已不在名單）` : name;
};

// 某人「還沒上完」的班：今天還沒結束的時段＋之後每一天
CareMasterDB.upcomingShiftsOf = function (name) {
  const ends = { "00-08": 8, "08-20": 20, "20-24": 24 };
  const now = new Date();
  const pad = n => String(n).padStart(2, "0");
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const out = [];
  Object.keys(CareMasterDB.scheduleByDate || {}).sort().forEach(d => {
    if (d < today) return;
    Object.keys(ends).forEach(k => {
      if (CareMasterDB.scheduleByDate[d][k] !== name) return;
      if (d === today && now.getHours() >= ends[k]) return;
      out.push({ date: d, key: k });
    });
  });
  return out;
};
// 把某人還沒上完的班都改成未排班（離職、刪除時用；過去的班保留姓名）
CareMasterDB.clearUpcomingShifts = function (name) {
  const list = CareMasterDB.upcomingShiftsOf(name);
  const now = new Date();
  const pad = n => String(n).padStart(2, "0");
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  list.forEach(({ date, key }) => {
    CareMasterDB.scheduleByDate[date][key] = "";
    if (date === today && CareMasterDB.staffSlots && CareMasterDB.staffSlots[key]) CareMasterDB.staffSlots[key].nurse = "未排班";
  });
  return list;
};

/* ==========================================================================
 * 17. 排班表（scheduleByDate）
 *     索引：YYYY-MM-DD → { "00-08": 姓名, "08-20": 姓名, "20-24": 姓名 }
 *     涵蓋「過去 10 天～未來 7 天」的示範排班，today 的三段會與 staffSlots 對齊，
 *     確保頂部「值班中」與排班頁面顯示的人員一致
 * ========================================================================== */
CareMasterDB.scheduleByDate = {};
(function seedSchedule() {
  const names = CareMasterDB.staffList;
  const today = new Date();
  // 日期字串；輪流排人
  const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const pick = (offset, slotIdx) => names[(Math.abs(offset) + slotIdx) % names.length];

  for (let offset = -10; offset <= 7; offset++) {
    const d = new Date(today);
    d.setDate(d.getDate() + offset);
    const key = fmt(d);
    if (offset === 0) {
      // 今天：直接對齊 staffSlots，避免同一天出現兩套不同的值班人員
      CareMasterDB.scheduleByDate[key] = {
        "00-08": CareMasterDB.staffSlots["00-08"].nurse,
        "08-20": CareMasterDB.staffSlots["08-20"].nurse,
        "20-24": CareMasterDB.staffSlots["20-24"].nurse
      };
    } else {
      CareMasterDB.scheduleByDate[key] = {
        "00-08": pick(offset, 0),
        "08-20": pick(offset, 1),
        "20-24": pick(offset, 2)
      };
    }
  }
})();

/* ==========================================================================
 * 18. AI 訓練資料庫（培雅專屬）
 *     培雅可在「AI 智慧照護」頁新增／刪除「觸發關鍵字 → 回覆內容」，
 *     AI 對話會優先比對這裡的訓練規則，找不到才回退到系統內建的規則式回答
 *     這代表「培雅訓練 AI」的實際操作介面（示範版：關鍵字比對，非真正模型微調）
 *
 *     每筆多了 category 欄位，分兩種：
 *       "case"    個案專屬：只適用奶奶這個案子（個人喜好、過敏禁忌、家屬交代事項）
 *       "general" 通用護理知識：不限個案都適用的照護原則／標準流程，
 *                 之後可以整批匯出這一類內容，直接拿去教育新進護理人員，不用再口頭講一遍
 * ========================================================================== */
CareMasterDB.aiTrainingRules = [
  {
    id: "ai1",
    trigger: "喜歡,興趣,聊天話題",
    response: "奶奶最喜歡下午在客廳看歌仔戲、聽老歌，跟她聊以前住在台南的往事她會特別有精神，是很好的互動切入點",
    category: "case",
    createdAt: "2026-08-20 09:10",
    createdBy: "培雅"
  },
  {
    id: "ai2",
    trigger: "過敏,禁忌",
    response: "奶奶對盤尼西林類藥物過敏，用藥前務必再次確認藥物成分；食物部分不忌口，但避免太燙的食物造成嗆咳",
    category: "case",
    createdAt: "2026-08-22 14:30",
    createdBy: "培雅"
  },
  {
    id: "ai3",
    trigger: "翻身,壓瘡,褥瘡",
    response: "翻身頻率原則上不超過 2 小時一次，採左右側臥與平躺輪替，避免同一骨突處（薦椎、髖部、足跟）長時間受壓；翻身時同步檢查皮膚有無泛紅或破損，及早發現壓瘡前兆",
    category: "general",
    createdAt: "2026-08-25 10:00",
    createdBy: "培雅"
  }
];

/* ==========================================================================
 * 19. 歷史照護紀錄種子資料（historyByDate）
 *     為「過去 180 天」（不含今天，今天一律由 hourlyRecords 即時同步）
 *     產生具備完整欄位（date/time/type/category/content/operator/source/itemKey）
 *     的示範歷史紀錄，讓培雅端的日曆／每日摘要／時間軸一開啟就能看到真實資料，
 *     不必等待護理師實際輸入使用日期字串作種子的可重現亂數，同一天結果一致
 * ========================================================================== */
(function seedHistoryByDate() {
  CareMasterDB.handoverByDate = {};
  // 固定種子的亂數，每次重新整理假資料都一樣
  function seededRandom(seedStr) {
    let seed = 0;
    for (let i = 0; i < seedStr.length; i++) seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
    return function () { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  }

  const names = CareMasterDB.staffList;
  const today = new Date();
  // 日期字串
  const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  for (let offset = -180; offset <= -1; offset++) {
    const d = new Date(today);
    d.setDate(d.getDate() + offset);
    const dateStr = fmt(d);
    const rng = seededRandom(dateStr);
    const staffOf = () => names[Math.floor(rng() * names.length)];
    const mm = () => String(5 + Math.floor(rng() * 50)).padStart(2, "0");
    const events = [];
    const hours = ["05", "06", "08", "09", "11", "12", "14", "15", "17", "18", "20", "21", "23"];

    hours.forEach((h) => {
      if (rng() > 0.35) {
        const waterVal = [60, 60, 80, 100, 150, 200, 250][Math.floor(rng() * 7)];
        events.push({ date: dateStr, time: `${h}:${mm()}`, type: "水", category: "飲食", content: `${waterVal} c.c.`, operator: staffOf(), source: "nurse", itemKey: "water" });
      }
      if (["05", "11", "14", "17", "23"].includes(h) && rng() > 0.25) {
        events.push({ date: dateStr, time: `${h}:${mm()}`, type: "牛奶", category: "飲食", content: `DM 40 c.c. ＋ D+ 150 c.c.`, operator: staffOf(), source: "nurse", itemKey: "milk" });
      }
      if (["05", "11"].includes(h)) {
        const sugar = Math.round(95 + rng() * 55);
        const insulin = rng() > 0.5 ? `${Math.floor(rng() * 3) + 1}U` : null;
        events.push({ date: dateStr, time: `${h}:${mm()}`, type: "血糖／胰島素", category: "血糖", content: `血糖 ${sugar} mg/dL｜胰島素 ${insulin || "—"}`, operator: staffOf(), source: "nurse", itemKey: "sugar" });
      }
      if (["05", "11"].includes(h)) {
        const bt = (36 + rng() * 1.3).toFixed(1);
        const hr = Math.round(65 + rng() * 20);
        const rr = Math.round(16 + rng() * 6);
        const spo2 = Math.round(95 + rng() * 4);
        const bp = `${Math.round(108 + rng() * 25)}/${Math.round(68 + rng() * 16)}`;
        events.push({ date: dateStr, time: `${h}:${mm()}`, type: "生命徵象", category: "生命體徵", content: `BP ${bp}、HR ${hr}、BT ${bt}°C、RR ${rr}、SpO₂ ${spo2}%`, operator: staffOf(), source: "nurse", itemKey: "vitals" });
      }
      if (h === "09" && rng() > 0.2) {
        const natures = ["軟", "稀", "糊", "硬"];
        events.push({ date: dateStr, time: "09:10", type: "排便", category: "排泄", content: `1次（性質 ${natures[Math.floor(rng() * natures.length)]}／排氣 少）`, operator: staffOf(), source: "nurse", itemKey: "stool" });
      }
      if (["09", "14", "20"].includes(h) && rng() > 0.3) {
        const urineVal = [150, 180, 200, 220, 250][Math.floor(rng() * 5)];
        const colors = ["淡黃", "黃", "深黃"];
        events.push({ date: dateStr, time: `${h}:${mm()}`, type: "排尿", category: "排泄", content: `${urineVal} c.c.（${colors[Math.floor(rng() * colors.length)]}／沉澱 無）`, operator: staffOf(), source: "nurse", itemKey: "urine" });
      }
      if (["09", "14", "20"].includes(h)) {
        const positions = ["左", "右", "坐", "平"];
        events.push({ date: dateStr, time: `${h}:00`, type: "翻身", category: "照護處置", content: positions[Math.floor(rng() * positions.length)], operator: staffOf(), source: "nurse", itemKey: "turn" });
      }
      if (h === "09") {
        events.push({ date: dateStr, time: "09:20", type: "身體清潔", category: "照護處置", content: "洗臉、Mouth care、PP care", operator: staffOf(), source: "nurse", itemKey: "clean" });
      }
      if (h === "11" && rng() > 0.4) {
        events.push({ date: dateStr, time: "11:20", type: "胸腔治療", category: "照護處置", content: "A+E+H/S、拍背、抽痰（少／白／稀）", operator: staffOf(), source: "nurse", itemKey: "chest" });
      }
      // 精神活動：白天多在客廳活動，午休與夜間則在臥床休息（熟睡／淺眠），
      // 供家屬看板統計「本週睡眠與活動次數」使用
      if (["09", "15", "20"].includes(h) && rng() > 0.15) {
        const lounge = ["看電視", "玩球", "寫字", "按摩", "聊天"];
        const picked = lounge[Math.floor(rng() * lounge.length)];
        events.push({ date: dateStr, time: `${h}:${mm()}`, type: "精神活動", category: "照護處置", content: `客廳：${picked}`, operator: staffOf(), source: "nurse", itemKey: "mental" });
      }
      if (["12", "23"].includes(h) && rng() > 0.1) {
        const sleepQuality = rng() > 0.35 ? "熟睡" : "淺眠";
        events.push({ date: dateStr, time: `${h}:${mm()}`, type: "睡眠", category: "照護處置", content: `臥床：${sleepQuality}`, operator: staffOf(), source: "nurse", itemKey: "sleep" });
      }
    });

    // 給藥（照醫囑時段，偶爾少給一項），讓歷史紀錄、退燒藥標記有範例資料
    Object.keys(DEMO_MEDS_BY_HOUR).forEach(h => {
      const items = DEMO_MEDS_BY_HOUR[h].filter(() => rng() > 0.08);
      if (items.length) events.push({ date: dateStr, time: `${h}:${mm()}`, type: "藥物／INHL", category: "藥物", content: `${items.join("、")}（共 ${items.length} 項）`, operator: staffOf(), source: "nurse", itemKey: "meds" });
    });

    // 傷口換藥（每天一筆）
    events.push({ date: dateStr, time: "09:30", type: "傷口／塗藥", category: "照護處置", content: "薦椎處塗藥（速立康）", operator: staffOf(), source: "nurse", itemKey: "wounds" });

    // 培雅指定任務（不定期，約三分之一天數會有）
    if (rng() > 0.6) {
      events.push({ date: dateStr, time: `${["10", "13", "15", "16"][Math.floor(rng() * 4)]}:00`, type: "臨時任務指定", category: "培雅指定任務", content: rng() > 0.5 ? "指定水分額外補充 100 c.c." : "指定測量體溫並回報", operator: "培雅", source: "peiya", itemKey: "task" });
    }

    // 備註（約一半天數會有）
    if (rng() > 0.5) {
      const notes = ["奶奶精神好，食慾佳", "今日午後稍有倦意，晚間已恢復", "家屬來訪，奶奶心情愉快", "傷口換藥順利，無異常滲液"];
      events.push({ date: dateStr, time: "11:25", type: "備註", category: "照護處置", content: notes[Math.floor(rng() * notes.length)], operator: staffOf(), source: "nurse", itemKey: "note" });
    }

    CareMasterDB.historyByDate[dateStr] = events;

    // 當天的交班紀錄（護理師交班留言 ＋ AI 交班總結），供歷史資料日曆的「當日摘要」顯示
    const nurseNotePool = [
      "上午精神狀況良好，午後於客廳活動並與家屬互動，情緒穩定，未見異常",
      "今日進食量與平日相當，排便正常，傷口換藥順利，接班同仁請留意夜間體溫變化",
      "下午稍有倦意，休息後恢復，血糖數值略偏高已依醫囑處理，請持續追蹤",
      "家屬來訪，奶奶心情愉快，配合度高；夜間請留意造口引流量與翻身時間",
      "整體平穩，唯水分攝取略低於平常，請接班同仁協助補充並觀察排尿狀況"
    ];
    const handoverSlots = ["00-08", "08-20", "20-24"];
    const handoverNurseNotes = {};
    handoverSlots.forEach(slot => {
      handoverNurseNotes[slot] = nurseNotePool[Math.floor(rng() * nurseNotePool.length)];
    });
    const dayEvents = CareMasterDB.historyByDate[dateStr];
    const cat = (c) => dayEvents.filter(e => e.category === c).length;
    const combinedNote = handoverSlots.map(slot => `【${slot}】${handoverNurseNotes[slot]}`).join("\n");
    CareMasterDB.handoverByDate[dateStr] = {
      nurseNotes: handoverNurseNotes,
      aiSummary: `${dateStr} 照護總結：今日共完成生命體徵 ${cat("生命體徵")} 筆、血糖 ${cat("血糖")} 筆、飲食 ${cat("飲食")} 筆、排泄 ${cat("排泄")} 筆、照護處置 ${cat("照護處置")} 筆\n\n${combinedNote}`
    };
  }
})();
/* ==========================================================================
   0914 會議：培雅（管理端）可自行設定的項目，同一台瀏覽器裡兩個頁面共用
   （Prototype 沒有後端，用 localStorage 暫代；換瀏覽器或清除資料會回到預設值）
     houseworks          照護指引（培雅新增／編輯，護理師端「照護指引」唯讀顯示）
     ivPresetOptions     IV 點滴選項（護理師端公版只有「其他」，其餘由培雅新增，例如白蛋白、抗生素）
     peiyaMedications    培雅設定的藥物與給藥時間 { name, freq, hours[], addedByPeiya:true }
     extraSymptomOptions 培雅新增的症狀項目 { key, label, type:"count"|"time" }
   ========================================================================== */
CareMasterDB.ivPresetOptions = ["白蛋白", "抗生素"];
CareMasterDB.peiyaMedications = [];
CareMasterDB.extraSymptomOptions = [];
CareMasterDB.milkNote = "灌食前先反抽，DM 用溫水化開";   // 培雅寫給護理師的牛奶備註
CareMasterDB.supervisorPhone = "0912-000-000";   // 培雅的電話（畫面已不再使用，保留資料）

const CareShared = {
  KEY: "homecare_shared_config_v1",
  FIELDS: ["houseworks", "ivPresetOptions", "peiyaMedications", "extraSymptomOptions", "supervisorPhone", "milkNote"],
  load() {
    try {
      const saved = JSON.parse(localStorage.getItem(this.KEY) || "{}");
      this.FIELDS.forEach(f => { if (saved[f] !== undefined) CareMasterDB[f] = saved[f]; });
    } catch (e) { /* 無法讀取就用預設值 */ }
    // 培雅設定的藥物併入醫囑清單（護理師端只顯示護理師自行新增與培雅設定的藥物）
    CareMasterDB.medicationOrders = CareMasterDB.medicationOrders
      .filter(m => !m.addedByPeiya)
      .concat((CareMasterDB.peiyaMedications || []).map(m => Object.assign({}, m, { addedByPeiya: true })));
  },
  save() {
    try {
      const out = {};
      this.FIELDS.forEach(f => { out[f] = CareMasterDB[f]; });
      out.savedAt = Date.now();
      localStorage.setItem(this.KEY, JSON.stringify(out));
    } catch (e) { /* 無法寫入（例如隱私模式）就只在本頁生效 */ }
    this.load();
  },
  savedAt() {
    try { return (JSON.parse(localStorage.getItem(this.KEY) || "{}").savedAt) || 0; } catch (e) { return 0; }
  }
};
CareShared.load();


/* ==========================================================================
 * 每日數值（CareMasterDB.daily）：圖表、表格、風險評估共用的唯一來源
 *   近 30 天用上面 history30d／monthlyTable 的示範數字；
 *   更早到半年前用同一組數字循環加一點變化，讓「3 個月」「半年」也看得到東西
 *   今天不放這裡：一律由 CareModel 從每小時紀錄即時算
 * ========================================================================== */
(function seedDaily() {
  const h = CareMasterDB.chartData.history30d, mt = CareMasterDB.monthlyTable;
  const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const n = h.bt.length;
  const daily = {};
  let earliest = null;
  for (let back = 1; back <= 180; back++) {
    const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - back);
    const idx = ((n - 1 - back) % n + n) % n;
    const cycle = back <= n - 1 ? 0 : 1;               // 0＝近 30 天（原數字），1＝更早（循環加變化）
    const wob = (v, amp, dp) => v == null ? null : (cycle === 0 ? v : Number((v + Math.sin(back * 1.7 + amp) * amp).toFixed(dp || 0)));
    const io = mt[idx] || {};
    daily[fmt(d)] = {
      bt: wob(h.bt[idx], 0.2, 1), pulse: wob(h.pulse[idx], 4), resp: wob(h.resp[idx], 1), spo2: Math.min(100, wob(h.spo2[idx], 1)),
      bpSystolic: wob(h.bpSystolic[idx], 6), bpDiastolic: wob(h.bpDiastolic[idx], 4), sugar: wob(h.sugar[idx], 10), insulin: h.insulin[idx],
      water: wob(io.water, 30), milk: wob(io.milk, 20), ivf: wob(io.ivf, 80), u: wob(io.u, 60), s: wob(io.s, 20), drain: null
    };
    earliest = fmt(d);
  }
  CareMasterDB.daily = daily;
  CareMasterDB.dailyFrom = earliest;
})();
