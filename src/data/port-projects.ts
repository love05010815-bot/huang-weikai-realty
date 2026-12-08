/**
 * 🏢 台中港市鎮中心市地重劃區 —— 建案總覽資料層
 *
 * 這一支是 `/map` 的「建案」圖層資料。土地地塊資料在 `port-district.ts`，兩者分開。
 *
 * ⚠️ 先讀這段再改東西 ⚠️
 *
 * 1. **建商、區域、完工年、狀態這四欄，全部來自系統擁有者提供的建案總表**
 *    （2026-08-21）。他是在地房仲，這份比任何房產網站都完整——我自己查只查到 28 案，
 *    他的表有 39 案，多出 11 案是我完全沒查到的。
 *    **這四欄要改，先問他，不要用網路資料覆蓋。**
 *
 * 2. 戶數、坪數、樓層、基地面積、坐落路段來自公開資料（見 `sources`），
 *    他沒有逐筆確認過，可能有誤差。
 *
 * 3. `builder` 沒把握就留空，不要用建案名去猜。踩過的例子：
 *      ・「聯虹鉑玥」看起來像聯悅，實際是**聯虹建設**，是不同公司。
 *      ・「中港雲頂」我從截圖誤讀成「聖賢建設」，正確是**聖璽建設**。
 *
 * 4. **不放價格**（拍板決定）。開價寫在自己網站上等於發布廣告，會過期、要一直維護，
 *    還有不實廣告風險。客戶想知道行情就讓他預約。
 *
 * 5. `street` 是主要坐落道路，地圖靠它定位。**沒把握就留空** ——
 *    標錯位置比不標更糟，那是 `/map` 上次被雪藏的原因。
 *
 * 6. 異體字：各處對「聯悅／聯悦」「豐／丰」寫法不一。顯示用標準字，
 *    `aliases` 只用在建案自己的別名（例：遠雄之星9＝遠雄幸福成）。
 */

/** 重劃區基本資料。數字來自臺中市政府地政局與房感的整理，四至為官方公告文字。 */
export const DISTRICT = {
  name: "臺中港特定區（市鎮中心）市地重劃區",
  alias: "台中港市鎮中心",
  nickname: "梧棲市政重劃區",
  areaHa: 114.79,
  completedYear: "民國 98 年底",
  /** 官方公告四至，原文照錄 */
  bounds: "北以民族路三段為界、東以港埠路三段為界、南以大仁路二段銜接八德路一段及大智路二段為界、西則以臨港路五段為界",
  districts: ["臺中市梧棲區", "臺中市清水區"],
  /** 官方段別。重劃是一個案子橫跨兩個行政區，不是兩個重劃區 */
  sections: {
    梧棲區: ["梧棲段", "頂寮段", "下寮段"],
    清水區: ["槺榔段"],
  },
  note:
    "「市政重劃區」是在地俗稱，來自梧棲區公所、戶政所、衛生所將遷入本區。" +
    "在地也常把它拆成「梧棲重劃區」與「清水重劃區」兩半來講，但那是同一個重劃案跨兩個行政區，不是兩個重劃區。",
} as const;

/* ─────────────── 型別 ─────────────── */

/**
 * 銷售階段。系統擁有者的表裡還有「成屋／新成屋」「預售／交屋期」這種跨階段寫法，
 * 那些原文放在 `statusNote`，這裡只取主要階段供篩選用。
 */
export type ProjectStatus = "presale" | "newly" | "completed" | "unknown";

export const STATUS_LABEL: Record<ProjectStatus, string> = {
  presale: "預售中",
  newly: "新成屋",
  completed: "成屋",
  /**
   * 2026-09-02 新增。系統擁有者給「新光田特區歷年建案母名單」時**只給了案名**，
   * 107 案的銷售階段一個都沒有 —— 而這個欄位沒有「不知道」可選，
   * 隨便填一個等於在每一張卡片、每一顆圖釘上宣告那 107 案的銷售階段。
   *
   * ⚠️ **這是「還沒查到」不是一個真的銷售階段。** 拿到真階段就改掉，不要留著。
   */
  unknown: "待確認",
};

/**
 * 位置。原本只有重劃區那三個值，2026-08-27 系統擁有者要把 `/map` 的篩選改成
 * 「整個海線生活圈」，所以把沙鹿那四個商圈也加進來。
 *
 * 2026-08-27 陸續補進商圈的建案：沙鹿車站 28 案、鹿寮萬家福 64 案，全部由系統擁有者整理。
 * 2026-09-01 再補北勢靜宜 80 案（同樣是他整理的）。
 * 2026-09-02 再補新光田特區 107 案（他給的「歷年建案母名單」，只有案名）。
 * 2026-09-05 再補梧棲市區 166 案、清水市區 1 案。
 * 2026-09-07 那 7 案從重劃區改掛梧棲市區，分五批補梧棲市區 12 案、
 *            移除仁愛羅馬金融名廈與仁愛羅馬 2 案、青樸院2 改掛清水市區（全站 519）。
 * 🏁 **2026-09-07 座標補完：519 案全部有位置，「未標位置」0 案。**
 *    當天他分六批點回 177 根圖釘（早上還有 167 案沒位置）。
 * **八顆篩選臉全部有建案了，沒有 0 案的區。**
 * ⚠️ 之後再加新的 `ProjectArea` 值，記得同時加進 `LeafletMap.tsx` 的 `PIN_GROUPS`（那是 array
 *    不是 `Record<ProjectArea,…>`，TypeScript 不會替你抓漏，漏了那一區的圖釘會在初始畫面疊成一坨）；
 * 要補的時候把該案的 `area` 設成對應的值即可，篩選臉與統計都會自己跟上。
 *
 * 原本有個「市鎮中心」值，2026-08-27 系統擁有者拍板不要這一塊，掛著它的 3 案
 * （佳泰琢閱、協勝港心、長虹天籟）**由他指定全部歸梧棲**，該值已整個拿掉。
 * ⚠️ 2026-09-04 他把**佳泰琢閱改成清水**（同批還有聯悅馥 梧棲 → 清水）——
 *    上面那句「三案全部歸梧棲」對佳泰琢閱已經不成立；
 *    **協勝港心與長虹天籟他同日確認仍是梧棲重劃區，不要跟著改。**
 */
export type ProjectArea =
  | "梧棲"
  | "清水"
  | "梧棲市區"
  | "清水市區"
  | "鹿寮萬家福"
  | "沙鹿車站"
  | "北勢靜宜"
  | "新光田"
  /* 2026-09-19 一次進來的龍井四個值。他當天給了 106 案（車站 57、中央路 27、田中 17、龍井區 2）。
     ⚠️ 「龍井」是**沒有色塊的那一個** —— 另外三個各對到一塊他手繪的商圈，
        「龍井」是「在龍井區、但不在那三塊裡面」的收容區，所以 ZONE_BY_AREA 給它 null。
     🔴 加這四個值時一起改的有：AREA_LABEL、AREA_FILTERS、port-zones.ts 的 ZONE_BY_AREA、
        LeafletMap.tsx 的 PIN_GROUPS。漏任何一個 TypeScript 都抓不到（PIN_GROUPS 是 array）。 */
  | "龍井"
  | "龍井車站"
  | "龍井田中"
  | "龍井中央路";

/** 建案詳情面板「位置」那一列用的字。跟篩選臉的字**刻意分開**（見 AREA_FILTER_LABEL） */
export const AREA_LABEL: Record<ProjectArea, string> = {
  梧棲: "梧棲區",
  清水: "清水區",
  梧棲市區: "梧棲市區",
  清水市區: "清水市區",
  鹿寮萬家福: "鹿寮萬家福商圈",
  沙鹿車站: "沙鹿車站商圈",
  北勢靜宜: "北勢靜宜商圈",
  新光田: "新光田特區",
  龍井: "龍井區",
  龍井車站: "龍井車站商圈",
  龍井田中: "龍井田中商圈",
  龍井中央路: "龍井中央路商圈",
};

/**
 * `/map` 篩選臉上的字與順序。**這裡列到的才會變成一顆臉**，
 * 所以「市鎮中心」不在裡面 —— 它還是合法的 area 值，只是不給篩。
 *
 * 名字跟 `port-zones.ts` 的色塊對齊（梧棲清水市鎮重劃區拆成梧棲／清水兩半來篩，
 * 因為那是同一個重劃案跨兩個行政區，客戶習慣拆開講）。
 */
export const AREA_FILTERS: ReadonlyArray<{ value: ProjectArea; label: string }> = [
  // 重劃區兩半（同一個重劃案跨兩個行政區，客戶習慣拆開講）
  { value: "梧棲", label: "梧棲重劃區" },
  { value: "清水", label: "清水重劃區" },
  // 兩個舊市區
  { value: "梧棲市區", label: "梧棲市區" },
  { value: "清水市區", label: "清水市區" },
  // 沙鹿那四個。「鹿寮萬家福」是 2026-08-27 系統擁有者把原本分開的
  // 鹿寮商圈與萬家福商圈併成一塊（兩塊上下相鄰、寬度幾乎一樣）。
  //
  // 「北勢靜宜」的篩選臉是 2026-08-27 補的（它在 port-zones.ts 早就有色塊，
  //    卻一直沒有篩選臉，是五塊色塊裡唯一篩不到的）。**2026-09-01 系統擁有者給了 80 案，
  //    不再是 0 案** —— 但那 80 案還沒有座標，點下去有清單、地圖上沒有圖釘。
  { value: "鹿寮萬家福", label: "鹿寮萬家福商圈" },
  { value: "沙鹿車站", label: "沙鹿車站商圈" },
  { value: "北勢靜宜", label: "北勢靜宜商圈" },
  { value: "新光田", label: "新光田特區" },
  // 龍井那三塊商圈是 2026-09-08 他手繪、2026-09-19 才有建案的。
  // ⚠️ **「龍井區」這顆是收容區**（不在三塊商圈裡的龍井建案），所以它沒有色塊 ——
  //    點下去清單有東西、地圖不會飛過去（zoneForArea 回 undefined）。這是刻意的，不是漏接。
  { value: "龍井車站", label: "龍井車站商圈" },
  { value: "龍井中央路", label: "龍井中央路商圈" },
  { value: "龍井田中", label: "龍井田中商圈" },
  { value: "龍井", label: "龍井區" },
];

export type Project = {
  id: string;
  /** 建案名。原文照錄，不要改字 */
  name: string;
  /** 別名／舊名，例如「遠雄之星9」。會顯示在卡片上 */
  alias?: string;
  /** 其他寫法，只用來比對物件、不顯示 */
  aliases?: string[];
  /** 建商。來自系統擁有者的總表 */
  builder: string;
  /** 位置。來自系統擁有者的總表 */
  area: ProjectArea;
  /** 銷售階段。來自系統擁有者的總表 */
  status: ProjectStatus;
  /** 總表上的原始狀態文字，跨階段時保留（例：「預售／交屋期」） */
  statusNote?: string;
  /** 完工年。來自系統擁有者的總表，可能是「2023」「約2025」「興建中」 */
  completion: string;
  /** 總戶數。來自公開資料，未經逐筆確認 */
  units?: number;
  /** 主要坐落道路。地圖靠它定位，沒把握留空 */
  street?: string;
  /** 完整坐落描述 */
  streets?: string;
  /** 房型與坪數 */
  layout?: string;
  /** 樓層規劃 */
  floors?: string;
  /** 基地面積（坪） */
  siteAreaPing?: number;
  /**
   * 公設比，原文照建商公開資料寫，例如「約 32%」「31～34%」。
   *
   * ⚠️ **沒有確切數字就留空，不要抓一個大概填進去。** 公設比是客戶拿來算
   *    實際使用坪數的依據，寫錯就是廣告不實。同一個建案不同戶型也會有落差，
   *    所以用字串存區間，不是單一數字。
   */
  publicRatio?: string;
  /** 資料出處，對應 SOURCES 的 key */
  sources: string[];
  /** 自己的備註，會顯示在詳情 */
  note?: string;
};

/** 資料出處。畫面會把這些列成參考來源 */
/* ─────────────── 周邊生活機能 ─────────────── */

/**
 * 周邊生活機能。**一個區共用一份，不是每案一份** ——
 * 同一區的建案彼此走路或三分鐘車程可到的超市、醫療、公園幾乎是同一批。
 * 做成每案一份的話，會變成幾十份九成相同的清單，改一間店要改幾十個地方，一定會漏。
 *
 * 真的有某案特別近或特別遠，寫在那一案的 `note` 裡，不要為此拆成每案一份。
 *
 * ⚠️ **2026-08-27 起這份改成「依 area 查表」，不再是全站共用一份。**
 *    原因：那份清單（清水第二市場、頂漁寮公園、梧棲童綜合醫院）是重劃區的機能，
 *    沙鹿車站商圈那 28 案離那裡好幾公里。全站共用的話，等於對每一個沙鹿建案
 *    宣稱它的生活圈是清水的市場與公園 —— 就是下面那條「廣告不實」自己在講的事，
 *    而且**不會報錯、畫面看起來還很正常**。
 *
 * ⚠️ **沒有實際查證過的不要寫。** 這是給客戶看的生活機能：寫到已經收掉的店、
 *    或把距離講得比實際近，都是廣告不實。系統擁有者是海線在地房仲，
 *    這份以他提供的為準，不要拿網路搜尋結果填進來。
 *    **沒有資料的區就讓它空著** —— 空的整段不顯示，比填錯好。
 *
 * `items` 是空陣列的分類，畫面上整個不顯示（不會出現「醫療：」後面空白）。
 */
export type AmenityGroup = {
  /** 分類標題，例如「超市賣場」 */
  label: string;
  /** 這一類有哪些。留空 = 還沒填，畫面不顯示這一類 */
  items: string[];
};

/** 重劃區（梧棲＋清水兩半）的機能。瑋凱 2026-08-27 提供 */
export const DISTRICT_AMENITIES: AmenityGroup[] = [
  { label: "超市賣場", items: ["全聯清水四維東店", "三井outlet", "清水第二市場"] },
  { label: "醫療", items: ["梧棲童綜合醫院"] },
  { label: "公園藝文", items: ["頂漁寮公園"] },
  // 瑋凱 2026-08-27 給資料時這一類沒提，先留空（留空整類不顯示）
  { label: "熱門商圈", items: [] },
];

/**
 * 鹿寮萬家福商圈的機能。瑋凱 2026-08-27 提供。
 *
 * ⚠️ **醫療是「童綜合醫院沙鹿院區」，不是重劃區那份的「梧棲童綜合醫院」** ——
 *    同一家醫院的不同院區，差好幾公里。這就是機能要分區存、不能全站共用一份的原因。
 *
 * ⚠️ 他給的分類名是「生活機能」，這裡歸到既有的「超市賣場」（內容都是量販／超市／市場），
 *    分類標題維持全站一致。**熱門商圈他沒提，留空**（留空整類不顯示）。
 */
export const LULIAO_AMENITIES: AmenityGroup[] = [
  {
    label: "超市賣場",
    items: [
      "萬家福量販沙鹿店",
      "全聯沙鹿中山店",
      "楓康超市沙鹿店",
      "DAISO 大創沙鹿店",
      "沙鹿公有零售市場",
    ],
  },
  { label: "醫療", items: ["童綜合醫院沙鹿院區"] },
  { label: "公園藝文", items: ["鹿鳴公園"] },
  { label: "熱門商圈", items: [] },
];

/**
 * 沙鹿火車站商圈的機能。瑋凱 2026-08-27 提供。
 *
 * ⚠️ **他給這份時沒說是哪一區**，是量出來的：他寫的醫療是「光田綜合醫院沙鹿院區」，
 *    而本檔頭記錄的光田沙鹿總院座標 24.23551,120.55807 **落在沙鹿車站商圈色塊內、
 *    不在鹿寮萬家福色塊內**（沙鹿車站 24.23713,120.55737 也一樣）。
 *    對照鹿寮那份：醫療是「童綜合醫院沙鹿院區」、超市有「萬家福量販沙鹿店」，
 *    而家樂福沙鹿店（在地稱萬家福）24.24261,120.56562 落在鹿寮色塊內。兩份分得很乾淨。
 *
 * ⚠️ **兩份都有的店（全聯沙鹿中山店、楓康、大創、沙鹿公有零售市場）不是重複填錯** ——
 *    兩塊商圈相鄰，這幾家就在交界一帶，兩邊走得到是合理的。
 *    差別在各自的代表性設施：鹿寮是萬家福量販＋童綜合沙鹿院區＋鹿鳴公園，
 *    沙鹿車站是光田沙鹿院區＋沙鹿公園＋深波圖書館。
 */
export const SHALU_STATION_AMENITIES: AmenityGroup[] = [
  {
    label: "超市賣場",
    items: [
      "全聯沙鹿中山店",
      "楓康超市沙鹿店",
      "DAISO 大創沙鹿店",
      "沙鹿公有零售市場",
    ],
  },
  { label: "醫療", items: ["光田綜合醫院沙鹿院區"] },
  { label: "公園藝文", items: ["沙鹿公園", "沙鹿圖書館深波分館"] },
];

/**
 * 北勢靜宜商圈的機能。瑋凱 2026-09-02 提供。
 *
 * ⚠️ **他給這份時標題寫的是「新光田區」，這裡卻掛在北勢靜宜 —— 他 2026-09-02 已確認
 *    「這份是北勢靜宜商圈」，本區無誤。** 當初是量出來的：他列的 11 項拿去跟
 *    `port-zones.ts` 的色塊做點在多邊形內測試 —— 靜宜大學 24.22720/120.58067、
 *    弘光科技大學 24.21730/120.58262、六福公園 24.21602/120.57921、青山公園
 *    24.22545/120.56734、南勢溪公園 24.21638/120.56348、兩家全聯 24.21761/120.57079
 *    與 24.22462/120.57701，**10 項都落在北勢靜宜色塊內**。
 *    🔵 **記這條的用意：他講區域名時用的是在地口語，跟這個檔的 `ProjectArea` 不一定對得上。**
 *    收到「某某區的機能」先量一次落點，不要照標題歸檔。
 *
 * ⚠️ **醫療只有一項，而且那一項不在本色塊內** —— 光田綜合醫院向上院區
 *    24.20649/120.56289 落在南邊的新光田色塊，直線約 2 公里。
 *    **保留是他指定的：那是這一帶最近的院區，而且他 2026-09-02 確認「已經開了」**
 *    （OSM 當時還標成 `construction`，是 OSM 落後，不是他寫錯 —— 以他為準）。
 *    ⚠️ **沙鹿院區在更北的沙鹿車站色塊，不要自作主張補進來** —— 兩個院區差好幾公里，
 *    這正是機能要分區存的原因。
 *
 * ⚠️ 分類名維持全站一致：他的「生活機能」歸「超市賣場」（跟鹿寮那份同樣處理），
 *    他的「公園與藝文」歸「公園藝文」。**「靜宜夜市」他放在生活機能，這裡移到「熱門商圈」**
 *    —— 夜市不是超市，而且熱門商圈這一類全站空到現在，這是第一筆。
 *
 * ⚠️ 「弘光大學」寫成官方全名「弘光科技大學」（OSM 實測到的名稱也是這個）。
 */
export const BEISHI_PROVIDENCE_AMENITIES: AmenityGroup[] = [
  {
    label: "超市賣場",
    items: [
      "全聯沙鹿北勢店",
      "全聯沙鹿屏西店",
      "小北百貨北勢東店",
      "瑞友生鮮百貨沙鹿店",
    ],
  },
  { label: "醫療", items: ["光田綜合醫院向上院區"] },
  {
    label: "公園藝文",
    items: ["六福公園", "青山公園", "南勢溪公園", "靜宜大學", "弘光科技大學"],
  },
  { label: "熱門商圈", items: ["靜宜夜市"] },
];

/**
 * area → 那一區的機能。**沒列到的區＝還沒有資料，整段不顯示。**
 *
 * ⚠️ **新光田與兩個市區的機能空著 —— 但那三區現在都有建案了**（新光田 125、梧棲市區 175、清水市區 1），
 *    所以那 **301 案**的詳情面板都不會有「周邊機能」區塊。這個數字會跟著他補案子長大，
 *    要寫在畫面或話術上就用 `projectStats()` 算，不要抄這裡。
 * ⚠️ **新光田 2026-09-02 起有 107 案了，卻還是沒有機能** —— 那 107 案的詳情面板
 *    不會有「周邊機能」區塊。**不要拿北勢靜宜那份借過去**：那份量過是北勢靜宜的
 *    （靜宜大學、弘光、六福公園都在北勢靜宜色塊內），借過去就是對 107 案講錯生活圈。
 *    ⚠️ 2026-09-02 起**北勢靜宜有機能了**（`BEISHI_PROVIDENCE_AMENITIES`，他親自給的）。
 *    **不要拿別區的借過去湊**：
 *     *    `DISTRICT_AMENITIES` 是重劃區的（清水第二市場、頂漁寮公園、梧棲童綜合醫院），
 *    `LULIAO_AMENITIES` 是鹿寮的（沙鹿的量販與沙鹿院區）—— 兩份差好幾公里。
 *
 *    ⚠️ **沙鹿車站商圈跟鹿寮萬家福都在沙鹿區，但機能是兩份、內容刻意不同 —— 不要合併。**
 *    2026-08-27 系統擁有者分兩次給，代表性設施完全不一樣：
 *    鹿寮＝萬家福量販＋**童**綜合醫院沙鹿院區＋鹿鳴公園；
 *    沙鹿車站＝**光田**綜合醫院沙鹿院區＋沙鹿公園＋深波圖書館。
 *    （兩份都有全聯沙鹿中山店等幾家，那是交界一帶的店，不是填重複。）
 */
const AMENITIES_BY_AREA: Partial<Record<ProjectArea, AmenityGroup[]>> = {
  梧棲: DISTRICT_AMENITIES,
  清水: DISTRICT_AMENITIES,
  鹿寮萬家福: LULIAO_AMENITIES,
  沙鹿車站: SHALU_STATION_AMENITIES,
  北勢靜宜: BEISHI_PROVIDENCE_AMENITIES,
};

/** 那一區有填東西的分類才回傳 —— 全空（或整個區沒資料）就回空陣列，畫面整段不顯示 */
export function filledAmenities(area: ProjectArea): AmenityGroup[] {
  return (AMENITIES_BY_AREA[area] ?? []).filter((g) => g.items.length > 0);
}

/* ─────────────── 屋齡 ─────────────── */

/**
 * 從 `completion` 算屋齡。**不另外存屋齡欄位** —— 存了每年就要全部改一次，
 * 一定會有人忘記，然後網站上就掛著去年的屋齡。改成每次顯示時現算。
 *
 * `completion` 的寫法很雜（39 案實際出現過的）：
 *   「2017」單一年、「約 2025」概數、「約 2016～17」區間、「興建中」沒有年份。
 *
 * 區間的處理：兩個年份都算，回傳「約 9～10 年」。**刻意不取比較晚的那年**，
 * 取晚的會讓屋齡看起來比較新，那是往對自己有利的方向取巧。
 */
export function houseAge(completion: string, now = new Date()): string | null {
  const thisYear = now.getFullYear();

  // 「2016～17」的 17 要補成 2017，直接當 17 年會變成西元 17 年
  const m = completion.match(/(\d{4})\s*[～~\-–]\s*(\d{2,4})/);
  const years: number[] = [];
  if (m) {
    const from = Number(m[1]);
    const rawTo = m[2];
    const to = rawTo.length === 4 ? Number(rawTo) : Math.floor(from / 100) * 100 + Number(rawTo);
    years.push(from, to);
  } else {
    const one = completion.match(/(\d{4})/);
    if (one) years.push(Number(one[1]));
  }

  // 「興建中」這種沒有年份的，不要硬算
  if (years.length === 0) return null;

  const approx = completion.includes("約");
  const ages = years.map((y) => thisYear - y);

  // 完工年還沒到 —— 講「屋齡 -1 年」很怪，直接說還沒完工
  if (ages.every((a) => a < 0)) return null;

  const lo = Math.min(...ages);
  const hi = Math.max(...ages);
  const prefix = approx ? "約 " : "";

  // 今年才完工的算 0 年，寫「屋齡 0 年」不像話
  // 「未滿」本身就是概數了，前面再加「約」會變成「約未滿 1 年」，不通順
  if (hi === 0) return "未滿 1 年";
  if (lo === hi) return `${prefix}${hi} 年`;
  // 區間但低標是 0（例：約 2026～27，今年 2026）
  if (lo <= 0) return `未滿 ${hi + 1} 年`;
  return `${prefix}${lo}～${hi} 年`;
}

export const SOURCES: Record<string, { label: string; url: string }> = {
  owner: {
    label: "黃瑋凱｜台中海線在地建案總表",
    url: "https://weikaihouse.com/",
  },
  housefeel: {
    label: "HouseFeel 房感｜台中港市鎮中心買房指南",
    url: "https://www.housefeel.com.tw/article/台中港市鎮中心-台中港市鎮重劃區-台中港/",
  },
  mrjoewang: {
    label: "喬王的投資理財筆記｜台中港市鎮重劃區懶人包",
    url: "https://mrjoewang.com/taichung-port-consolidation-area/",
  },
  farglory: {
    label: "遠雄房地產｜建案熱區巡禮：台中港市鎮重劃區",
    url: "https://www.farglory-realty.com.tw/life-proposal/area-txg-port_function_20240103/",
  },
  leju: { label: "樂居", url: "https://www.leju.com.tw/" },
  h591: { label: "591 新建案", url: "https://newhouse.591.com.tw/" },
  knowhouse: { label: "Knowhouse 預售屋", url: "https://knowhouse.tw/" },
  land: {
    label: "臺中市政府地政局｜臺中港特定區(市鎮中心)市地重劃",
    url: "https://www.land.taichung.gov.tw/",
  },
};

/* ─────────────── 建案 ─────────────── */

/**
 * 順序照系統擁有者的總表（依建商分組再依他給的批次往下接），畫面自己會排序，
 * 不用動這裡的順序。**案數不要寫死在這裡** —— 用 `projectStats().total`。
 *
 * `sources` 一定含 `owner`——建商／區域／完工／狀態都是他給的。
 * 另外掛的來源（housefeel、leju…）是戶數與坪數樓層那些欄位的出處。
 */
export const PROJECTS: Project[] = [
  // ───── 安美建設 ─────
  { id: "anmei-xue", name: "安美學", builder: "安美建設", area: "梧棲市區", status: "completed", completion: "2023", units: 168, sources: ["owner"] },

  // ───── 佳泰建設 ─────
  {
    id: "jiatai-zhuoyue", name: "佳泰琢閱", builder: "佳泰建設", area: "清水",
    status: "presale", completion: "興建中", units: 467, sources: ["owner", "housefeel"],
  },

  // ───── 佳福建設 ─────
  // aliases「柏斯市」：他在成交紀錄填的是不帶建商的寫法，2026-12-08 他確認就是這一案（/deals 卡片才連得到地圖）
  { id: "jiafu-bosishi", name: "佳福柏斯市", aliases: ["柏斯市"], builder: "佳福建設", area: "梧棲市區", status: "completed", completion: "2024", units: 301, sources: ["owner"] },

  // ───── 佳鋐建設（寶佳機構） ─────
  { id: "jiahong-lewan", name: "佳鋐樂灣", builder: "佳鋐建設", area: "梧棲市區", status: "completed", completion: "2018", units: 144, sources: ["owner"] },
  { id: "jiahong-qingwan", name: "佳鋐晴灣", builder: "佳鋐建設", area: "清水", status: "completed", completion: "2020", units: 194, sources: ["owner"] },
  { id: "jiahong-leyi", name: "佳鋐樂邑", builder: "佳鋐建設", area: "梧棲市區", status: "completed", completion: "2023", units: 115, sources: ["owner"] },
  {
    id: "jiahong-xinyi", name: "佳鋐新邑", builder: "佳鋐建設", area: "梧棲市區",
    status: "completed", completion: "2024", units: 243,
    street: "大仁路二段", streets: "大仁路二段 291 巷 50 號",
    layout: "2～4 房，約 27～45 坪", floors: "地上 15 層／地下 4 層", siteAreaPing: 979,
    note: "佳鋐建設屬寶佳機構。公設比約 32.6%，坡道平面車位 248 個。",
    sources: ["owner", "leju"],
  },

  // ───── 佳瓚建設 ─────
  { id: "jiazan-dahe", name: "佳瓚大賀", builder: "佳瓚建設", area: "梧棲市區", status: "completed", completion: "2024", units: 234, sources: ["owner"] },

  // ───── 協和建設 ─────
  { id: "xiehe-fengjing", name: "協和丰景", builder: "協和建設", area: "清水", status: "completed", completion: "2024", units: 230, sources: ["owner"] },
  {
    id: "xiehe-fengfu", name: "協和豐馥", builder: "協和建設", area: "清水",
    status: "completed", completion: "2024", units: 246, sources: ["owner", "housefeel"],
  },

  // ───── 協勝建設 ─────
  {
    id: "xiesheng-gangxin", name: "協勝港心", builder: "協勝建設", area: "梧棲",
    status: "presale", completion: "興建中", units: 231, sources: ["owner", "housefeel"],
  },

  // ───── 春虹建設 ─────
  {
    id: "chunhong-mingri", name: "明日享享", aliases: ["春虹明日享享"], builder: "春虹建設",
    area: "清水", status: "presale", statusNote: "預售／交屋期", completion: "約 2026",
    units: 225, sources: ["owner", "housefeel", "mrjoewang"],
  },

  // ───── 長虹建設 ─────
  {
    id: "changhong-tianqing", name: "長虹天擎", builder: "長虹建設", area: "梧棲",
    status: "completed", completion: "約 2023", units: 607, sources: ["owner", "housefeel", "mrjoewang"],
  },
  {
    id: "changhong-tianyun", name: "長虹天韻", builder: "長虹建設", area: "清水",
    status: "newly", statusNote: "成屋／新成屋", completion: "約 2024", units: 370,
    sources: ["owner", "housefeel", "mrjoewang"],
  },
  {
    id: "changhong-tianlai", name: "長虹天籟", builder: "長虹建設", area: "梧棲",
    status: "presale", completion: "興建中", units: 373, sources: ["owner", "mrjoewang"],
  },

  // ───── 益翔建設 ─────
  {
    id: "yixiang-youleshi", name: "益翔有樂仕", builder: "益翔建設", area: "梧棲",
    status: "completed", completion: "約 2024～25", units: 288, sources: ["owner", "housefeel", "mrjoewang"],
  },
  {
    id: "yixiang-youyishi", name: "益翔有藝仕", builder: "益翔建設", area: "梧棲",
    status: "presale", statusNote: "預售／新成屋", completion: "約 2026", units: 157,
    sources: ["owner", "housefeel", "mrjoewang"],
  },

  // ───── 勝美建設 ─────
  {
    id: "shengmei-xinhengbin", name: "勝美新橫濱", builder: "勝美建設", area: "清水",
    status: "completed", completion: "2018", units: 228,
    // 瑋凱 2026-08-27：這種「某一案特別近」的機能寫在各案 note，
    // 不要往整區共用的 DISTRICT_AMENITIES 加 —— 加了等於對 39 案都宣稱樓下有全家
    note: "大樓下方就有全家超商",
    sources: ["owner", "housefeel"],
  },

  // ───── 勝興建設 ─────
  {
    id: "shengxing-fengjing", name: "勝興豐境", builder: "勝興建設", area: "梧棲",
    status: "completed", completion: "約 2025", units: 459, sources: ["owner", "housefeel"],
  },

  // ───── 和築建設 ─────
  {
    id: "hezhu-jingtianxia", name: "和築鯨天下", builder: "和築建設", area: "清水",
    status: "completed", completion: "2020", units: 193, sources: ["owner", "housefeel"],
  },
  {
    id: "hezhu-haohaowo", name: "和築好好窩", builder: "和築建設", area: "梧棲",
    status: "completed", completion: "2023", units: 375, sources: ["owner", "housefeel", "mrjoewang"],
  },

  // ───── 聚佳建設 ─────
  { id: "jujia-xinshidai", name: "聚佳欣世代", builder: "聚佳建設", area: "梧棲市區", status: "completed", completion: "2023", units: 173, sources: ["owner"] },

  // ───── 聖璽建設 ─────
  {
    id: "zhonggang-yunding1", name: "中港雲頂1", builder: "聖璽建設", area: "梧棲",
    status: "completed", completion: "約 2016～17", units: 114, sources: ["owner", "housefeel"],
  },
  {
    id: "zhonggang-yunding3", name: "中港雲頂3", builder: "聖璽建設", area: "梧棲",
    status: "completed", completion: "2022", units: 315, sources: ["owner", "housefeel"],
  },

  // ───── 聯虹建設 ─────
  {
    id: "lianhong-boyue", name: "聯虹鉑玥", builder: "聯虹建設", area: "梧棲",
    status: "presale", completion: "興建中", units: 521,
    street: "四維東路", streets: "四維東路",
    note: "聯虹建設與聯悅建設是不同公司，別混。",
    sources: ["owner", "housefeel", "knowhouse", "leju"],
  },

  // ───── 聯悅建設 ─────
  {
    id: "lianyue-ju", name: "聯悅聚", aliases: ["聯悦聚"], builder: "聯悅建設", area: "清水",
    status: "completed", completion: "2021", units: 389, sources: ["owner", "housefeel"],
  },
  { id: "lianyue-fu", name: "聯悅馥", aliases: ["聯悦馥"], builder: "聯悅建設", area: "清水", status: "completed", completion: "2024", units: 494, sources: ["owner"] },

  /* ── 梧棲追加（2026-09-04，系統擁有者：「梧棲重劃區補和樂龍融」）──
     ⚠️ 「和樂龍融」是他打的完整案名，**沒有拆成建商「和樂」＋案名「龍融」** ——
        檔頭第 3 條：不准用建案名猜建商。
     ✅ **2026-10-15 他補「和樂龍融/中龍鋼鐵/8年」**：建商中龍鋼鐵跟原存的一致，
        屋齡 8 年（約 2018）比原本概估的約 2019 多一年，已更新成約 2018。 */
  { id: "hele-longrong", name: "和樂龍融", builder: "中龍鋼鐵", area: "梧棲", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "lianyue-zhen", name: "聯悅臻", aliases: ["聯悦臻"], builder: "聯悅建設", area: "梧棲", status: "newly", completion: "約 2025", units: 883, sources: ["owner"] },
  {
    id: "lianyue-xin", name: "聯悅馨", aliases: ["聯悦馨"], builder: "聯悅建設", area: "梧棲",
    status: "presale", completion: "約 2026～27", units: 765,
    street: "八德路一段", streets: "八德路一段、大仁路二段",
    note: "位於重劃區雙主幹道，三面臨路。",
    sources: ["owner", "housefeel", "mrjoewang", "leju"],
  },

  // ───── 櫻花建設 ─────
  {
    id: "sakura-shizhenzhiying", name: "櫻花市鎮之櫻", alias: "市鎮之櫻", builder: "櫻花建設",
    area: "清水", status: "newly", statusNote: "成屋／新成屋", completion: "約 2025", units: 461,
    street: "港新三路", streets: "港新三路、港埠路三段",
    layout: "2～4 房，約 25～49 坪",
    sources: ["owner", "leju", "h591"],
  },

  // ───── 遠雄建設 ─────
  {
    id: "farglory-star1", name: "遠雄之星1", builder: "遠雄建設", area: "清水",
    status: "completed", completion: "2017", units: 292, sources: ["owner", "housefeel"],
  },
  {
    id: "farglory-star2", name: "遠雄之星2", builder: "遠雄建設", area: "清水",
    status: "completed", completion: "2017", units: 140,
    street: "港新五路", streets: "港新五路 × 港都二路",
    layout: "2～4 房，約 28～44 坪", floors: "地上 15 層／地下 3 層", siteAreaPing: 677,
    sources: ["owner", "h591"],
  },
  {
    id: "farglory-star3", name: "遠雄之星3", builder: "遠雄建設", area: "清水",
    status: "completed", completion: "2018", units: 276,
    street: "港新三路", streets: "港新三路 × 四維東路",
    layout: "2～4 房，約 29～51 坪", floors: "地上 15 層／地下 3 層", siteAreaPing: 1468,
    note: "另有 10 間店面。",
    sources: ["owner", "h591"],
  },
  {
    id: "farglory-star5", name: "遠雄之星5", builder: "遠雄建設", area: "清水",
    status: "completed", completion: "2019", units: 184, sources: ["owner", "housefeel"],
  },
  {
    id: "farglory-star6", name: "遠雄之星6", builder: "遠雄建設", area: "清水",
    status: "completed", completion: "2020", units: 642,
    street: "港都路", streets: "港都路 151 號",
    sources: ["owner", "leju"],
  },
  {
    id: "farglory-star7", name: "遠雄之星7", builder: "遠雄建設", area: "清水",
    status: "completed", completion: "2022", units: 344, sources: ["owner", "housefeel"],
  },
  {
    id: "farglory-star8", name: "遠雄之星8", builder: "遠雄建設", area: "清水",
    status: "completed", completion: "2023", units: 721,
    street: "大勇路", streets: "大勇路",
    sources: ["owner", "housefeel"],
  },
  {
    id: "farglory-xingfucheng", name: "遠雄幸福成", alias: "遠雄之星9", builder: "遠雄建設",
    area: "梧棲", status: "newly", completion: "約 2025", units: 2495,
    street: "八德一路", streets: "八德一路 × 八德東路 × 八德二路",
    layout: "2～4 房，約 23～45 坪", floors: "地上 28 層／地下 3 層", siteAreaPing: 6783,
    note: "本區規模最大的建案。住家約 2,454 戶、店面約 41 戶，平面車位約 2,130 個。",
    sources: ["owner", "housefeel", "leju", "h591", "farglory"],
  },
  {
    id: "farglory-xingcheng", name: "遠雄星呈", builder: "遠雄建設", area: "清水",
    status: "presale", completion: "約 2027", units: 663, sources: ["owner", "housefeel", "farglory"],
  },

  /* ═══════════════════════════════════════════════════════════════════════
     沙鹿車站商圈 28 案（2026-08-27 系統擁有者提供的整理）

     ⚠️ **這批一筆座標都沒有。** 圖釘要等系統擁有者用 `/map?fix=1` 逐案點。
        在那之前它們只出現在建案清單與篩選臉，地圖上沒有圖釘 ——
        `COORDS` 查不到就不畫，不會報錯，所以不要以為是壞了。

     ⚠️ 其中 8 案的坐落地點是**梧棲區**（佳瑞京湛、精銳錦、佳格聚晴山、富宇富嶼、
        德光一築、德光二城、悠助意境、沅臻城市），但 2026-08-27 系統擁有者指定
        「全部算沙鹿車站商圈」，所以 area 一律 `沙鹿車站`。
        ⚠️ 這裡原本寫「日後標上座標時，這 8 顆圖釘會落在沙鹿色塊外面，那是預期畫面」——
        **2026-08-27 這 8 案全部標完，8 個全部落在沙鹿色塊裡面，那個預測整個不成立**
        （沙鹿色塊當天由系統擁有者重畫成 41 點，範圍跟舊的 4 點方框差很多）。
        所以**不要再拿「行政區寫梧棲＝會落在沙鹿色塊外」去判斷任何事**。

     ⚠️ 屋齡是把系統擁有者給的「約 N 年」換算成 completion 年份寫進來的
        （`houseAge()` 會再算回去，2026 年時兩邊對得上）。
        **明年屋齡自己 +1 是正常的，不要回頭改這裡的年份。**

     ⚠️ 三個很容易打錯的建商（**案名有「德光」不代表建商是德光建設**，本檔已中兩次）：
        ・**佳鏵建設（佳鏵大心、佳鏵樹璽）不是佳鋐建設**（本檔已有佳鋐樂邑／樂灣／新邑／晴灣／科藝）
        ・**德光會的建商是德邑建設**，不是德光建設
        ・**德光星綻的建商是凱俊建設**，不是德光建設（2026-08-27 新增）
        真的是德光建設的只有：德光聚、德光一築、德光二城、德光耀。
     ═══════════════════════════════════════════════════════════════════════ */

  // ───── 富宇建設 ─────
  {
    id: "fuyu-guangyu", name: "富宇光嶼", builder: "富宇建設", area: "沙鹿車站",
    status: "presale", completion: "2028", units: 146,
    street: "新站一路", streets: "沙鹿區 新站一路 × 新站二路",
    layout: "2 房，約 22～28 坪", floors: "地上 15 層", siteAreaPing: 829,
    sources: ["owner"],
  },
  {
    id: "fuyu-zhencang", name: "富宇臻藏", builder: "富宇建設", area: "沙鹿車站",
    status: "presale", completion: "2027", units: 98,
    street: "和平街", streets: "沙鹿區 和平街／居仁段",
    layout: "2 房 23～28 坪、3 房 34～35 坪", floors: "地上 12 層／地下 4 層", siteAreaPing: 688,
    sources: ["owner"],
  },
  {
    id: "fuyu-fuyu", name: "富宇富嶼", builder: "富宇建設", area: "沙鹿車站",
    status: "presale", completion: "2029", units: 180,
    street: "興農路", streets: "梧棲區 興農路／興農段",
    layout: "3 房約 37～38 坪、3+1 房／4 房約 42 坪", floors: "地上 19 層／地下 4 層", siteAreaPing: 1023,
    sources: ["owner"],
  },

  // ───── 合總建設 ─────
  // 系列案「小時代」1、2、3、5 —— **沒有 4**，跟遠雄之星沒有遠4 一樣，不是漏了。
  {
    id: "hezong-xiaoshidai1", name: "合總小時代1", builder: "合總建設", area: "沙鹿車站",
    status: "completed", completion: "約 2020～21", units: 82,
    street: "斗潭路", streets: "沙鹿區 斗潭路 155 巷",
    layout: "2 房 25／28 坪、3 房 35 坪", floors: "地上 12 層／地下 2 層", siteAreaPing: 751,
    sources: ["owner"],
  },
  {
    id: "hezong-xiaoshidai2", name: "合總小時代2", builder: "合總建設", area: "沙鹿車站",
    status: "completed", completion: "約 2022", units: 126,
    street: "斗潭路", streets: "沙鹿區 斗潭路／文光國小一帶",
    layout: "2 房約 22.7～26.8 坪、3 房約 36.9～37.1 坪", floors: "地上 11 層／地下 2 層", siteAreaPing: 1296,
    sources: ["owner"],
  },
  {
    id: "hezong-xiaoshidai3", name: "合總小時代3", builder: "合總建設", area: "沙鹿車站",
    status: "completed", completion: "約 2023", units: 129,
    street: "斗潭路", streets: "沙鹿區 斗潭路 211 巷一帶",
    layout: "2 房 23～26 坪、3 房約 36 坪", floors: "地上 14 層／地下 2 層", siteAreaPing: 1369,
    sources: ["owner"],
  },
  {
    id: "hezong-xiaoshidai5", name: "合總小時代5", builder: "合總建設", area: "沙鹿車站",
    status: "completed", completion: "約 2023～24", units: 56,
    street: "斗潭路", streets: "沙鹿區 斗潭路 275 巷一帶",
    layout: "2～3 房為主", floors: "地上 12 層／地下 2 層", siteAreaPing: 552,
    sources: ["owner"],
  },

  // ───── 德光建設 ─────
  {
    id: "deguang-ju", name: "德光聚", builder: "德光建設", area: "沙鹿車站",
    status: "newly", statusNote: "新成屋／2026 年交屋", completion: "2026", units: 136,
    street: "永寧路", streets: "沙鹿區 永寧路／新站區",
    layout: "2 房約 26 坪、3 房 32～34 坪", floors: "地上 15 層／地下 2 層", siteAreaPing: 893,
    sources: ["owner"],
  },
  {
    id: "deguang-yizhu", name: "德光一築", builder: "德光建設", area: "沙鹿車站",
    status: "completed", completion: "約 2023", units: 66,
    street: "中華路一段", streets: "梧棲區 中華路一段 826 巷",
    layout: "2 房約 24～26 坪、3 房約 33.8 坪", floors: "地上 12 層／地下 2 層", siteAreaPing: 493,
    sources: ["owner"],
  },
  {
    id: "deguang-ercheng", name: "德光二城", builder: "德光建設", area: "沙鹿車站",
    status: "completed", completion: "約 2024", units: 122,
    street: "中華路一段", streets: "梧棲區 中華路一段 828 號",
    layout: "2 房約 25 坪、3 房約 31～35 坪", floors: "約地上 15 層", siteAreaPing: 861,
    sources: ["owner"],
  },

  // ───── 德邑建設 ─────
  // ⚠️ 案名有「德光」，建商卻是**德邑建設**，不是上面那家德光建設。
  {
    id: "deguang-hui", name: "德光會", builder: "德邑建設", area: "沙鹿車站",
    status: "completed", completion: "約 2025", units: 78,
    street: "永寧路", streets: "沙鹿區 永寧路一帶",
    layout: "2～3 房，約 26 坪起", floors: "地上 14 層／地下 2 層", siteAreaPing: 638,
    sources: ["owner"],
  },

  // ───── 勝麗建設 ─────
  {
    id: "shengli-jiaoxiangqu", name: "勝麗交響曲", builder: "勝麗建設", area: "沙鹿車站",
    status: "completed", completion: "約 2025", units: 366,
    street: "新站一路", streets: "沙鹿區 新站一路／永寧路一段",
    layout: "2 房 25～29 坪、3 房 31～40 坪、4 房約 45 坪",
    floors: "地上 14～15 層／地下 3 層", siteAreaPing: 2028,
    sources: ["owner"],
  },

  // ───── 勝興建設 ─────
  {
    id: "shengxing-xingzhan", name: "勝興興站", builder: "勝興建設", area: "沙鹿車站",
    status: "completed", completion: "約 2025", units: 230,
    street: "永寧路一段", streets: "沙鹿區 永寧路一段",
    layout: "2 房 27～28 坪、3 房 36～40 坪、4 房約 48 坪",
    floors: "地上 15 層／地下 4 層", siteAreaPing: 1174,
    sources: ["owner"],
  },

  // ───── 大華建設 ─────
  {
    id: "dahua-luming", name: "大華鹿鳴", builder: "大華建設", area: "沙鹿車站",
    status: "completed", completion: "約 2025", units: 86,
    street: "新站三路", streets: "沙鹿區 新站三路",
    layout: "3 房約 38 坪、4 房約 44～45 坪", floors: "地上 15 層／地下 3 層", siteAreaPing: 606,
    sources: ["owner"],
  },

  // ───── 佳瑞建設 ─────
  {
    id: "jiarui-jingzhan", name: "佳瑞京湛", builder: "佳瑞建設", area: "沙鹿車站",
    status: "completed", completion: "約 2024～25", units: 129,
    street: "青年路", streets: "梧棲區 青年路／沙鹿西站重劃區",
    layout: "2 房 24～28 坪、3 房 36～37 坪", floors: "地上 15 層", siteAreaPing: 829,
    sources: ["owner"],
  },

  // ───── 和築建設 ─────
  {
    id: "hezhu-t1", name: "和築T1", builder: "和築建設", area: "沙鹿車站",
    status: "completed", completion: "約 2024", units: 178,
    street: "興安路", streets: "沙鹿區 興安路 60 巷一帶",
    layout: "2 房 23～25 坪、3 房 32～36 坪", floors: "地上 13 層／地下 2 層", siteAreaPing: 1382,
    sources: ["owner"],
  },

  // ───── 世朋建設 ─────
  {
    id: "kaiyue-w", name: "凱悅W", builder: "世朋建設", area: "沙鹿車站",
    status: "completed", completion: "約 2024", units: 68,
    street: "中正街", streets: "沙鹿區 中正街／沙鹿站前",
    layout: "1+1 房約 17.6 坪、2 房約 19～22 坪", floors: "地上 11 層／地下 1 層", siteAreaPing: 193,
    sources: ["owner"],
  },

  // ───── 長霖建設 ─────
  {
    id: "zhanqian-qingshidai", name: "站前青世代", builder: "長霖建設", area: "沙鹿車站",
    status: "completed", completion: "約 2020", units: 26,
    street: "興益路", streets: "沙鹿區 興益路 61 巷",
    layout: "2 房約 31 坪、3 房約 35 坪", floors: "地上 7 層／地下 1 層", siteAreaPing: 289,
    // 總表原本寫「待確認」，2026-08-27 系統擁有者查到並指定為長霖建設。
    sources: ["owner"],
  },

  // ───── 鴻豫建設 ─────
  {
    id: "hongyu-jing", name: "鴻豫境", builder: "鴻豫建設", area: "沙鹿車站",
    status: "presale", statusNote: "預售／興建中", completion: "興建中", units: 132,
    street: "天仁北街", streets: "沙鹿區 天仁北街近沙田路",
    layout: "2 房約 25 坪、3 房約 35 坪", floors: "地上 12 層／地下 2 層", siteAreaPing: 979,
    sources: ["owner"],
  },

  // ───── 佳鏵建設 ─────
  // ⚠️ **佳鏵不是佳鋐。** 本檔另有佳鋐建設（樂邑／樂灣／新邑／晴灣／科藝），兩家不同。
  {
    id: "jiahua-daxin", name: "佳鏵大心", builder: "佳鏵建設", area: "沙鹿車站",
    status: "completed", completion: "約 2023～24", units: 122,
    street: "斗潭路", streets: "沙鹿區 斗潭路 341 巷",
    layout: "2 房約 27 坪、3 房約 37 坪", floors: "地上 10 層／地下 2 層", siteAreaPing: 1047,
    sources: ["owner"],
  },
  {
    id: "jiahua-shuxi", name: "佳鏵樹璽", builder: "佳鏵建設", area: "沙鹿車站",
    status: "completed", completion: "約 2023",
    sources: ["owner"],
  },

  // ───── 佳鋐建設（沙鹿）─────
  {
    id: "jiahong-keyi", name: "佳鋐科藝", builder: "佳鋐建設", area: "沙鹿車站",
    status: "completed", completion: "約 2021～22", units: 176,
    street: "中山路", streets: "沙鹿區 中山路 119 號一帶",
    layout: "2～3 房為主", floors: "地上 7 層／地下 2 層", siteAreaPing: 1757,
    note: "總戶數為概數（總表寫「約 176 戶」）。",
    sources: ["owner"],
  },

  // ───── 侑峰體系 ─────
  {
    id: "youfeng-xinshenghuo", name: "侑峰鑫生活", builder: "侑峰體系", area: "沙鹿車站",
    status: "completed", completion: "約 2025", units: 59,
    street: "台灣大道七段", streets: "沙鹿區 台灣大道七段 737 號",
    layout: "2 房約 24 坪、2+1 房約 29 坪、3 房 34～44 坪",
    floors: "地上 11 層／地下 3 層", siteAreaPing: 359,
    sources: ["owner"],
  },

  // ───── 開普建設 ─────
  {
    id: "qingchunxueyuan-shalu", name: "青春學苑－沙鹿分館", builder: "開普建設", area: "沙鹿車站",
    status: "completed", completion: "約 2020～21", units: 191,
    street: "興安路", streets: "沙鹿區 興安路 64-3 號",
    layout: "1 房／套房，約 4 坪起", floors: "地上 5 層／地下 1 層", siteAreaPing: 297,
    sources: ["owner"],
  },

  // ───── 久築建設 ─────
  {
    id: "kuailetiane-huasha", name: "快樂天鵝華廈區", builder: "久築建設", area: "沙鹿車站",
    status: "completed", completion: "約 2021", units: 156,
    street: "中山路", streets: "沙鹿區 中山路 76 巷一帶",
    layout: "2 房 22／23 坪、3 房 32／33 坪", floors: "華廈，地上 7 層／地下 1 層", siteAreaPing: 1594,
    note: "總戶數為概數（總表寫「約 156 戶」）。",
    sources: ["owner"],
  },

  // ───── 悅築建設 ─────
  {
    id: "jingrui-jin", name: "精銳錦", builder: "悅築建設", area: "沙鹿車站",
    status: "completed", completion: "約 2024～25", units: 141,
    street: "文明街", streets: "梧棲區 文明街一帶",
    layout: "3 房約 37～38 坪", floors: "地上 13 層／地下 2 層", siteAreaPing: 1378,
    sources: ["owner"],
  },

  // ───── 詠唐建設 ─────
  {
    id: "jiage-juqingshan", name: "佳格聚晴山", builder: "詠唐建設", area: "沙鹿車站",
    status: "completed", completion: "約 2022", units: 75,
    street: "永寧路", streets: "梧棲區 永寧路 67 巷一帶",
    layout: "2 房約 20.7～26 坪、3 房約 31 坪", floors: "地上 7 層／地下 1 層", siteAreaPing: 590,
    sources: ["owner"],
  },

  // ───── 悠助建設 ─────
  {
    id: "youzhu-yijing", name: "悠助意境", builder: "悠助建設", area: "沙鹿車站",
    status: "newly", statusNote: "新成屋／2026 年", completion: "2026", units: 7,
    street: "興農路", streets: "梧棲區 興農路 165 巷",
    layout: "透天，建坪約 64.7～65.9 坪、地坪約 22.5～25.3 坪", floors: "透天 4 層", siteAreaPing: 172,
    note: "這一案是透天，不是大樓 —— 目前全站唯一一案，坪數欄講的是建坪與地坪。",
    sources: ["owner"],
  },

  // ───── 百騏建設 ─────
  {
    id: "yuanzhen-chengshi", name: "沅臻城市", builder: "百騏建設", area: "沙鹿車站",
    status: "completed", completion: "約 2023", units: 54,
    street: "興農路", streets: "梧棲區 興農路 285 巷",
    layout: "2 房 27 坪、3 房 39 坪", floors: "地上 14 層／地下 2 層", siteAreaPing: 520,
    sources: ["owner"],
  },

  /* ═══════════════════════════════════════════════════════════════════════
     鹿寮萬家福商圈 —— 2026-08-27 系統擁有者提供的整理（他稱「鹿寮家樂福生活圈」）。
     64 案，全部 sources: ["owner"]，跟沙鹿車站那 28 案同一個來源。

     ⚠️ 他的表上很多欄位寫「待確認」，這裡的處理原則是**寧可留空也不填大概**：
       ・**建商 2026-09-01 全部補齊了**（系統擁有者一次給完 18 案）。原本寫「待確認」的
         那 18 案現在都有真的建商名，`builder` 這欄全站已無「待確認」。
         ⚠️ 其中「心海苑／漾世代」他寫「富旺國際」，**這裡統一成檔案裡既有的
         「富旺國際開發」**（同一家，兩種寫法會讓清單把它拆成兩組建商）。
       ・戶數／樓高／基地面積待確認的，整個欄位省略，不要填 0 或猜。
       ・**公設比一律沒有**（他的表沒給），不要為了畫面好看去補。

     ⚠️ `completion` 存的是**完工年**，不是屋齡 —— 他表上寫「約 3 年」「約 31～32 年」
        那種，這裡換算成年份（2026 － N）再存，例如「約 2023」「約 1994～95」。
        屋齡是 `houseAge()` 每次渲染時現算的，所以明年不會變成舊資料。
        沒有年份可推的（成屋／新成屋／興建中）就存那個狀態字，屋齡那列不顯示。

     ⚠️ 這批**一筆座標都沒有**，地圖上不會有圖釘，清單裡會標「未標位置」。
        要標請系統擁有者用 /map?fix=1 逐案點。
     ═══════════════════════════════════════════════════════════════════════ */
  {
    id: "kaiyue-jingxi", name: "凱悅京璽", builder: "凱悅建設體系", area: "鹿寮萬家福",
    status: "completed", completion: "成屋", units: 46,
    street: "中華路二段", streets: "沙鹿區 中華路二段 428 號／432 巷一帶",
    layout: "大樓＋透天產品", floors: "地上 4 層／地下 1 層", siteAreaPing: 690,
    sources: ["owner"],
  },
  {
    id: "yupin-yuan-2", name: "御品院2", builder: "沂昌建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋", units: 12,
    street: "民族路", streets: "沙鹿區 民族路 20 巷一帶",
    layout: "地坪 28～35 坪／建坪 60～67 坪", floors: "地上 4 層", siteAreaPing: 134,
    sources: ["owner"],
  },
  {
    id: "fuwang-xinhaicheng", name: "富旺心海城", builder: "富旺國際開發", area: "鹿寮萬家福",
    status: "completed", completion: "約 2023", units: 179,
    street: "民族路", streets: "沙鹿區 民族路 50 號一帶",
    layout: "2～3 房為主", floors: "地上 10 層／地下 2 層", siteAreaPing: 1015,
    sources: ["owner"],
  },
  {
    id: "jiahong-dajing", name: "佳鋐大境", builder: "佳鋐建設", area: "鹿寮萬家福",
    status: "newly", completion: "新成屋",
    street: "中華路二段", streets: "沙鹿區 中華路二段 210 號一帶",
    layout: "2～3 房為主",
    note: "鹿寮延伸生活圈",
    sources: ["owner"],
  },
  {
    id: "zhifu-haole", name: "致富好樂", builder: "德光建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "taiju-yaomei-2", name: "太聚曜美2", builder: "太聚建設", area: "鹿寮萬家福",
    status: "newly", completion: "新成屋",
    statusNote: "成屋／新案", streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "deguang-yao", name: "德光耀", builder: "德光建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    statusNote: "近年建案", street: "光明街", streets: "沙鹿區 光明街 220 號一帶",
    sources: ["owner"],
  },
  {
    id: "yangguang-city", name: "暘光City", builder: "德光建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "ancheng-zhumei", name: "安城築美", builder: "安城建設體系", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "jiage-xinyue", name: "佳格心悅", builder: "佳格建設體系", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "fude-xingyao", name: "富德星耀", builder: "富德建設", area: "鹿寮萬家福",
    status: "presale", completion: "興建中",
    statusNote: "預售／興建", street: "星輝路", streets: "沙鹿區 星輝路 30 巷一帶",
    sources: ["owner"],
  },
  {
    id: "dibao-32", name: "帝堡32", builder: "帝堡建設體系", area: "鹿寮萬家福",
    status: "presale", completion: "2026", units: 84,
    statusNote: "預售／興建", street: "民族路", streets: "沙鹿區 民族路一帶",
    floors: "地上 9 層", siteAreaPing: 263,
    sources: ["owner"],
  },
  {
    id: "yongyifa-mimi", name: "永益發覓蜜", builder: "永益發建設體系", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "yihong-yile", name: "逸竑逸樂", builder: "逸竑建設體系", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "ancheng-shi", name: "安城市", builder: "安城建設體系", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "zhaodeng-ying", name: "兆登櫻", builder: "兆登建設體系", area: "鹿寮萬家福",
    status: "presale", completion: "2026",
    statusNote: "預售，預計 2026 年下半年", street: "星輝路", streets: "沙鹿區 星輝路 110 巷一帶",
    sources: ["owner"],
  },
  {
    id: "dibao-15", name: "帝堡15", builder: "帝堡建設體系", area: "鹿寮萬家福",
    status: "completed", completion: "成屋", units: 57,
    street: "中山路", streets: "沙鹿區 中山路 669 巷 15 號",
    floors: "地上 12 層", siteAreaPing: 518,
    sources: ["owner"],
  },
  {
    id: "fuyu-haide-gongyuan", name: "富宇海德公園", builder: "富宇建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋", units: 152,
    street: "中山路", streets: "沙鹿區 中山路 665 號之 1 一帶",
    floors: "地上 14 層", siteAreaPing: 1036,
    sources: ["owner"],
  },
  {
    id: "fuyu-fanersai", name: "富宇凡爾賽", builder: "富宇建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "fuyu-fenghui", name: "富宇豐卉", builder: "富宇建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋", units: 38,
    street: "中山路", streets: "沙鹿區 中山路 651 巷一帶",
    floors: "地上 10 層", siteAreaPing: 371,
    sources: ["owner"],
  },
  {
    id: "dibao-18", name: "帝堡18", builder: "帝堡建設體系", area: "鹿寮萬家福",
    status: "completed", completion: "成屋", units: 80,
    street: "星海路", streets: "沙鹿區 星海路 15 巷 39 號一帶",
    floors: "地上 12 層", siteAreaPing: 514,
    sources: ["owner"],
  },
  {
    id: "qingkong-shu", name: "晴空墅", builder: "德邑建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    statusNote: "透天成屋", streets: "沙鹿區 鹿寮家樂福生活圈",
    layout: "透天產品",
    sources: ["owner"],
  },
  {
    id: "xing-qingkong", name: "星晴空", builder: "德邑建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "shengyang-qingkong-3", name: "聖揚晴空3", builder: "聖揚建設體系", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "fuli-5", name: "馥麗5", builder: "逸鑫建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "kunlianfu-zhifu", name: "坤聯富智富+", builder: "坤聯富建設", area: "鹿寮萬家福",
    status: "presale", completion: "2030",
    statusNote: "預售，預計 2030 年", street: "星河路", streets: "沙鹿區 星河路一帶",
    sources: ["owner"],
  },
  {
    id: "kaiyue-moma", name: "凱悅MOMA透天／華廈區", builder: "凱悅建設體系", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    street: "星河路", streets: "沙鹿區 星河路一帶",
    layout: "華廈＋透天產品",
    sources: ["owner"],
  },
  {
    id: "dazhuang-qianyinyuan", name: "大樁謙隱園", builder: "大樁建設體系", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "fuyu-zhongshanhui", name: "富宇中山匯", builder: "富宇建設", area: "鹿寮萬家福",
    status: "presale", completion: "2028",
    statusNote: "預售，預計 2028 年", street: "中山路", streets: "沙鹿區 中山路／長春路一帶",
    sources: ["owner"],
  },
  {
    id: "kaiyue-jingzhan", name: "凱悅京綻－大樓區", builder: "凱悅建設體系", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "kaiyue-aimyshi", name: "凱悅愛My市", builder: "凱悅建設體系", area: "鹿寮萬家福",
    status: "newly", completion: "新成屋",
    street: "星河路", streets: "沙鹿區 星河路 59 號一帶",
    sources: ["owner"],
  },
  {
    id: "fuyu-shidai-huayuan", name: "富宇時代花園", builder: "富宇建設", area: "鹿寮萬家福",
    status: "presale", completion: "2026", units: 202,
    statusNote: "預售／興建", street: "星河路", streets: "沙鹿區 星河路／福德路 186 巷",
    layout: "2～3 房為主",
    sources: ["owner"],
  },
  {
    id: "fuyu-shidai-zhiqiu", name: "富宇時代之丘", builder: "富宇建設", area: "鹿寮萬家福",
    status: "presale", completion: "2027", units: 111,
    statusNote: "預售，預計 2027 年", street: "福德路", streets: "沙鹿區 福德路 186 巷／松蔭巷",
    layout: "2～3 房為主",
    sources: ["owner"],
  },
  {
    id: "fuyu-shidai-yusuo", name: "富宇時代御所", builder: "富宇建設", area: "鹿寮萬家福",
    status: "presale", completion: "2027", units: 59,
    statusNote: "預售，預計 2027 年", street: "福德路", streets: "沙鹿區 福德路 186 巷一帶",
    layout: "2～3 房為主",
    sources: ["owner"],
  },
  {
    id: "dadaocheng-liyu", name: "大稻埕禮御", builder: "大稻埕建設體系", area: "鹿寮萬家福",
    status: "presale", completion: "2027",
    statusNote: "預售，預計 2027 年", streets: "沙鹿區 成衣段／鹿寮核心",
    sources: ["owner"],
  },
  {
    id: "lintai-qinshan", name: "林泰親善", builder: "林泰建設體系", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "cunmao-langjing", name: "村懋朗境", builder: "村懋建設體系", area: "鹿寮萬家福",
    status: "newly", completion: "新成屋",
    statusNote: "成屋／新案", streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "fuwang-xinhaizhan", name: "富旺心海綻", builder: "富旺國際開發", area: "鹿寮萬家福",
    status: "presale", completion: "2028",
    statusNote: "預售，預計 2028 年", street: "民族路", streets: "沙鹿區 星美二街／民族路一帶",
    layout: "2～3 房為主",
    sources: ["owner"],
  },
  {
    id: "cunmao-puyue", name: "村懋璞悅", builder: "村懋建設體系", area: "鹿寮萬家福",
    status: "newly", completion: "新成屋",
    statusNote: "成屋／新案", streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "jiazan-dazan", name: "佳瓚大讚", builder: "佳瓚建設", area: "鹿寮萬家福",
    status: "presale", completion: "2027",
    statusNote: "預售，預計 2027 年", street: "中山路", streets: "沙鹿區 中山路 495 巷一帶",
    sources: ["owner"],
  },
  {
    id: "danlian-a", name: "丹聯大樓／丹聯A區", builder: "丹龍建設", area: "鹿寮萬家福",
    status: "completed", completion: "約 1994～95", units: 126,
    street: "中山路", streets: "沙鹿區 中山路 533 號一帶",
    floors: "地上 16 層",
    sources: ["owner"],
  },
  {
    id: "huawei-zhijian", name: "華偉知見", builder: "華偉建設體系", area: "鹿寮萬家福",
    status: "presale", completion: "2028",
    statusNote: "預售，預計 2028 年", street: "中山路", streets: "沙鹿區 中山路永安巷一帶",
    sources: ["owner"],
  },
  {
    id: "shiji-fuyuguo", name: "世紀富裕國", builder: "裕國冷凍冷藏企業", area: "鹿寮萬家福",
    status: "completed", completion: "約 2007", units: 75,
    street: "福鹿街", streets: "沙鹿區 福鹿街 56 號一帶",
    sources: ["owner"],
  },
  {
    id: "shiji-fuyuguo-2", name: "世紀富裕國2", builder: "裕國冷凍冷藏企業", area: "鹿寮萬家福",
    status: "completed", completion: "約 2008", units: 70,
    street: "光榮街", streets: "沙鹿區 光榮街 79 號一帶",
    sources: ["owner"],
  },
  {
    id: "fuyueju-3", name: "富躍居3", builder: "躍鴻建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "huangjia-zuoan", name: "皇家左岸", builder: "中港皇家建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "huangjia-jiguang", name: "皇家極光", builder: "中港皇家建設", area: "鹿寮萬家福",
    status: "newly", completion: "新成屋",
    street: "光華路", streets: "沙鹿區 光華路 391 巷 55 號一帶",
    sources: ["owner"],
  },
  {
    id: "kaiyue-shishang", name: "凱悅時尚", builder: "凱悅建設體系", area: "鹿寮萬家福",
    status: "completed", completion: "約 2014", units: 17,
    street: "福田北街", streets: "沙鹿區 福田北街 400 號一帶",
    floors: "地上 5 層",
    sources: ["owner"],
  },
  {
    id: "huangjia-huangpin-2", name: "皇家皇品2", builder: "中港皇家建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋", units: 13,
    street: "福田北街", streets: "沙鹿區 福田北街 487 號一帶",
    layout: "透天住宅", siteAreaPing: 765,
    sources: ["owner"],
  },
  {
    id: "jiali-lijing", name: "嘉麗儷景", builder: "嘉麗建設", area: "鹿寮萬家福",
    status: "newly", completion: "新成屋",
    street: "光華路", streets: "沙鹿區 光華路 536 號一帶",
    sources: ["owner"],
  },
  {
    id: "luming-yusuo", name: "鹿鳴寓所", builder: "佳唐建設", area: "鹿寮萬家福",
    status: "newly", completion: "新成屋",
    street: "賢孝街", streets: "沙鹿區 賢孝街 28 號一帶",
    sources: ["owner"],
  },
  {
    id: "jiutang-huayang-tiane", name: "久樘花漾天鵝", builder: "久樘開發", area: "鹿寮萬家福",
    status: "newly", completion: "新成屋",
    street: "三民路", streets: "沙鹿區 三民路 107 號一帶",
    layout: "2～3 房為主",
    note: "鹿寮延伸生活圈",
    sources: ["owner"],
  },
  {
    id: "fuyu-yunji", name: "富宇云集", builder: "富宇建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮延伸生活圈",
    note: "鹿寮延伸生活圈",
    sources: ["owner"],
  },
  {
    id: "maoyang-tianyue", name: "茂洋天玥", builder: "茂洋建設體系", area: "鹿寮萬家福",
    status: "completed", completion: "約 2024",
    street: "台灣大道七段", streets: "沙鹿區 台灣大道七段 822 號一帶",
    layout: "2～3 房為主",
    note: "鹿寮延伸生活圈",
    sources: ["owner"],
  },
  {
    id: "taiju-yaomei", name: "太聚曜美", builder: "太聚建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "yuanqian-newyang", name: "元謙NEW漾", builder: "元謙建設體系", area: "鹿寮萬家福",
    status: "completed", completion: "成屋", units: 49,
    street: "長春路", streets: "沙鹿區 長春路 202 巷一帶",
    siteAreaPing: 1486,
    note: "鹿寮／北勢交界",
    sources: ["owner"],
  },
  {
    id: "weixiao-zhumei", name: "微笑築美", builder: "國泉建設", area: "鹿寮萬家福",
    status: "completed", completion: "約 2024",
    statusNote: "透天", street: "長春路", streets: "沙鹿區 長春路 202 巷一帶",
    layout: "透天產品",
    note: "鹿寮延伸生活圈",
    sources: ["owner"],
  },
  {
    id: "qingpu-yuan", name: "青樸院", builder: "新富筑建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮延伸生活圈",
    note: "鹿寮延伸生活圈",
    sources: ["owner"],
  },
  {
    id: "weixiao-daweilai-3", name: "微笑大未來3", builder: "豐耀建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋", units: 37,
    street: "民族路一段", streets: "沙鹿區 民族路一段 2 巷 102 號",
    sources: ["owner"],
  },
  {
    id: "xinhaiyuan-yangshidai", name: "心海苑／漾世代", builder: "富旺國際開發", area: "鹿寮萬家福",
    status: "completed", completion: "約 2020", units: 43,
    street: "中山路", streets: "沙鹿區 中山路中峰巷 145 號一帶",
    sources: ["owner"],
  },
  {
    id: "lufeng-jing", name: "鹿峰靜", builder: "麗豐建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    sources: ["owner"],
  },
  {
    id: "dibao-31", name: "帝堡31", builder: "帝堡建設體系", area: "鹿寮萬家福",
    status: "newly", completion: "新成屋",
    street: "中山路", streets: "沙鹿區 中山路 626 號一帶",
    sources: ["owner"],
  },
  {
    id: "luze-liyu", name: "鹿澤禮寓", builder: "鹿澤國際開發", area: "鹿寮萬家福",
    status: "newly", completion: "新成屋",
    street: "福田北街", streets: "沙鹿區 福田北街 120 號一帶",
    note: "鹿寮延伸生活圈",
    sources: ["owner"],
  },
  {
    id: "fuguiyuan-huasha", name: "富貴園華廈區", builder: "鼎雅建設", area: "鹿寮萬家福",
    status: "completed", completion: "成屋",
    streets: "沙鹿區 鹿寮家樂福生活圈",
    layout: "華廈產品",
    sources: ["owner"],
  },

  /* ── 鹿寮萬家福補件（2026-08-27 系統擁有者另外給的兩案）──

     ⚠️ 他同一則還說要補「帝堡18」，但**那案早就在上面那批 64 案裡**（成屋、80 戶、
        星海路 15 巷 39 號、地上 12 層、約 514 坪，座標也標了），所以沒有重複建。

     ⚠️ 「小時代6」**照他寫的原文命名**，沒有補成「合總小時代6」。
        本檔已有的合總小時代 1／2／3／5 都叫「合總小時代N」而且 area 是**沙鹿車站**。
        **2026-08-27 系統擁有者拍板：那四案維持沙鹿車站，不跟著小時代6 搬到鹿寮。**
        所以同一個系列會跨兩個商圈，這是他指定的，不要「順手統一」。
        另外掛了 aliases「合總小時代6」，搜尋兩種寫法都找得到（aliases 不顯示）。 */
  {
    id: "hezong-xiaoshidai6", name: "小時代6", builder: "合總建設", area: "鹿寮萬家福",
    aliases: ["合總小時代6"],
    status: "completed", completion: "成屋", units: 67,
    street: "錦華街", streets: "沙鹿區 錦華街 81 巷 6 號",
    layout: "大樓", floors: "地上 10 層／地下 2 層", siteAreaPing: 774,
    sources: ["owner"],
  },
  {
    id: "kaijun-deguangxingzhan", name: "德光星綻", builder: "凱俊建設", area: "鹿寮萬家福",
    status: "presale", statusNote: "預售，預計 2028 年 1 月完工", completion: "2028", units: 66,
    street: "中山路", streets: "沙鹿區 中山路金星 2 巷／福鹿街",
    layout: "大樓", floors: "地上 12 層／地下 2 層", siteAreaPing: 452,
    sources: ["owner"],
  },
  /* ─────────── 北勢靜宜商圈 80 案（2026-09-01 系統擁有者提供）───────────
     這一區在 `port-zones.ts` 早就有色塊、在 AREA_FILTERS 早就有篩選臉，
     但從 2026-08-27 起一直是 0 案 —— 點下去有色塊沒建案。這批補進來之後不再是了。

     ⚠️ **這 80 案目前全部沒有座標**（`port-coords.ts` 裡一筆都沒有），
        所以地圖上不會出現圖釘，清單裡會標「未標位置」。要標位置得等他逐案給門牌。

     ⚠️ **建商寫法對齊了既有寫法，不是照他原文抄** —— 上次「富旺國際 vs 富旺國際開發」
        的教訓：同一家兩種寫法會讓建案清單把它拆成兩組建商（清單照 `builder` 字串分組）。
        這次對齊了四家：安城建設→**安城建設體系**、麗豐建設體系→**麗豐建設**、
        永益發建設→**永益發建設體系**、德邑建設體系→**德邑建設**。
        另外他自己那份裡「宏亞建設(#07)」與「宏亞建設體系(#78)」打架，**統一用宏亞建設**。

     ⚠️ `completion: "預售中"` 是這批新增的狀態字，給「預售／新案」用 ——
        跟「興建中」刻意分開：**興建＝他明講在蓋了，新案＝只知道在賣、有沒有動工不知道**。
        畫面對非年份的值原本就會直接顯示，不用改元件。

     ⚠️ 建商「待確認」29 案是**他自己標的**，不是我漏填。 */
  {
    id: "ancheng-zhimei", name: "安城至美", builder: "安城建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋", units: 20,
    street: "福至路", streets: "沙鹿區 福至路 80 巷 86 號",
    layout: "透天，建坪約 55 坪、地坪約 23.1～29.6 坪", floors: "地上 3～4 層", siteAreaPing: 540,
    sources: ["owner"],
  },
  {
    id: "zhengli-puyue-dunfeng", name: "璞悅敦峰", builder: "鉦立建設", area: "北勢靜宜",
    status: "completed", completion: "成屋", units: 25,
    street: "福至路", streets: "沙鹿區 福至路 258 號",
    layout: "透天", floors: "地上 4 層", siteAreaPing: 686,
    sources: ["owner"],
  },
  {
    id: "fuyu-yang", name: "富宇漾", builder: "富宇建設", area: "北勢靜宜",
    status: "presale", statusNote: "預售／興建中", completion: "興建中", units: 258,
    street: "福成路", streets: "沙鹿區 福成路／鎮南路永福巷一帶",
    layout: "2 房約 22／25 坪、3 房約 34 坪", floors: "地上 7 層／地下 2 層", siteAreaPing: 2534,
    sources: ["owner"],
  },
  {
    id: "haohao-yuanguan", name: "好好園館", builder: "有本", area: "北勢靜宜",
    status: "completed", completion: "成屋", units: 73,
    street: "福成路", streets: "沙鹿區 福成路 255 巷 8 號",
    floors: "地上 6 層", siteAreaPing: 744,
    sources: ["owner"],
  },
  {
    id: "yongren-fuzhi-2", name: "永仁福至2", builder: "永仁建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋", units: 11,
    street: "福至路", streets: "沙鹿區 福至路 86 號一帶",
    layout: "連棟透天", floors: "地上 3 層", siteAreaPing: 335,
    sources: ["owner"],
  },
  {
    id: "viva-xibanya", name: "VIVA西班牙", builder: "佳唐建設", area: "北勢靜宜",
    status: "completed", completion: "成屋", units: 41,
    street: "福至路", streets: "沙鹿區 福至路 150 巷一帶",
    layout: "透天", siteAreaPing: 1600,
    sources: ["owner"],
  },
  {
    id: "hongya-zhencheng", name: "昇揚臻澄華廈", builder: "宏亞建設", area: "北勢靜宜",
    status: "newly", statusNote: "新成屋／3 年屋", completion: "約 2023", units: 37,
    street: "福成路", streets: "沙鹿區 福成路 130 巷 46 弄 10 號",
    floors: "地上 8 層／地下 1 層", siteAreaPing: 591,
    sources: ["owner"],
  },
  {
    id: "honggu-limei", name: "宏固里美", builder: "宏固建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋", units: 26,
    street: "南斗路", streets: "沙鹿區 南斗路、南斗路 379 巷",
    layout: "連棟透天", floors: "地上 3 層", siteAreaPing: 554,
    sources: ["owner"],
  },
  {
    id: "qinghong-xinyuan", name: "清浤芯園", builder: "清浤建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋", units: 14,
    street: "自由路", streets: "沙鹿區 自由路 210 號",
    layout: "透天", floors: "地上 3／4 層", siteAreaPing: 484,
    sources: ["owner"],
  },
  {
    id: "ancheng-wangyue", name: "安城望玥", builder: "安城建設體系", area: "北勢靜宜",
    status: "newly", statusNote: "新成屋／1 年", completion: "約 2025", units: 5,
    street: "南斗路", streets: "沙鹿區 南斗路 70 巷 59 號",
    layout: "連棟透天", floors: "地上 4 層", siteAreaPing: 149,
    sources: ["owner"],
  },
  {
    id: "jiaji-ziyou-shidai", name: "傢基自由時代華廈", builder: "傢基建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋", units: 12,
    street: "自由路", streets: "沙鹿區 自由路 146 巷一帶",
    floors: "地上 5 層", siteAreaPing: 256,
    sources: ["owner"],
  },
  {
    id: "huiguo-lujing", name: "惠國麓境", builder: "惠國建設體系", area: "北勢靜宜",
    status: "presale", statusNote: "預售／新案", completion: "預售中",
    sources: ["owner"],
  },
  {
    id: "rian-cheng-2", name: "日安埕2", builder: "佳璽建設", area: "北勢靜宜",
    status: "completed", completion: "約 2015",
    sources: ["owner"],
  },
  {
    id: "jiachuan-yushu-5", name: "家川御墅5", builder: "家川建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    layout: "透天",
    sources: ["owner"],
  },
  {
    id: "fusheng-meide", name: "富盛美德", builder: "富盛建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "zhuyin-chuncui", name: "住寅純萃", builder: "住寅建設體系", area: "北勢靜宜",
    status: "presale", statusNote: "預售／新案", completion: "預售中",
    sources: ["owner"],
  },
  {
    id: "dingyi-fuzhu", name: "鼎一賦築", builder: "鼎一建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    street: "平等七街", streets: "沙鹿區 平等七街一帶",
    sources: ["owner"],
  },
  {
    id: "guoyang-ju", name: "過洋居", builder: "築優建設", area: "北勢靜宜",
    status: "newly", completion: "約 2025",
    layout: "透天",
    sources: ["owner"],
  },
  {
    id: "facai-shu", name: "發財墅", builder: "福豐營造", area: "北勢靜宜",
    status: "completed", completion: "約 2017",
    layout: "透天",
    sources: ["owner"],
  },
  {
    id: "lifeng-yipin", name: "麗豐藝品", builder: "麗豐建設", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "yongyifa-chujian", name: "永益發初見", builder: "永益發建設體系", area: "北勢靜宜",
    status: "newly", statusNote: "新成屋／近年案", completion: "新成屋",
    street: "六路十四街", streets: "沙鹿區 六路十四街一帶",
    sources: ["owner"],
  },
  {
    id: "jingyi-chunjing", name: "敬益淳境", builder: "敬益建設體系", area: "北勢靜宜",
    status: "presale", statusNote: "預售／新案", completion: "預售中",
    sources: ["owner"],
  },
  {
    id: "hezhen-di", name: "和臻邸", builder: "龍寶建設", area: "北勢靜宜",
    status: "presale", statusNote: "預售／新案", completion: "預售中",
    sources: ["owner"],
  },
  {
    id: "fulin-bw", name: "富霖B&W", builder: "富霖建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "lubaoshi", name: "綠寶石", builder: "德邑建設", area: "北勢靜宜",
    status: "completed", completion: "約 2009",
    sources: ["owner"],
  },
  {
    id: "yourui-xishu", name: "佑睿囍墅", builder: "佑睿建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    layout: "透天",
    sources: ["owner"],
  },
  {
    id: "yongjin-qinghe", name: "永晉青禾", alias: "好樣來來", builder: "永晉建設", area: "北勢靜宜",
    status: "newly", completion: "約 2024", units: 20,
    street: "六路一街", streets: "沙鹿區 六路一街 9 號一帶",
    sources: ["owner"],
  },
  {
    id: "zhongke-yusifang", name: "中科豫四方", builder: "金日美建設", area: "北勢靜宜",
    status: "completed", completion: "約 2015",
    sources: ["owner"],
  },
  {
    id: "shuheyuan-2c", name: "樹合院2期C", builder: "睿元建設", area: "北勢靜宜",
    status: "completed", completion: "約 2019",
    layout: "透天",
    sources: ["owner"],
  },
  {
    id: "jizhen-huangxi", name: "吉鎮皇璽", builder: "吉鎮建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "xinsheng-ruobai", name: "昕晟若白", builder: "昕晟建設體系", area: "北勢靜宜",
    status: "completed", statusNote: "成屋／近年案", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "yang-tiane", name: "漾天鵝", builder: "久漾建設", area: "北勢靜宜",
    status: "completed", completion: "約 2020",
    sources: ["owner"],
  },
  {
    id: "shanshui-fengjin", name: "山水豐晉", builder: "君鼎建設", area: "北勢靜宜",
    status: "newly", completion: "約 2025",
    sources: ["owner"],
  },
  {
    id: "renwen-yangzhen", name: "人文養真", builder: "天崴建設", area: "北勢靜宜",
    status: "completed", completion: "約 2021",
    sources: ["owner"],
  },
  {
    id: "wushi-yizhang", name: "悟實壹章", builder: "悟實建築開發", area: "北勢靜宜",
    status: "completed", completion: "約 2022",
    sources: ["owner"],
  },
  {
    id: "wushi-erzhang", name: "悟實貳章", builder: "悟實建築開發", area: "北勢靜宜",
    status: "completed", completion: "約 2023",
    sources: ["owner"],
  },
  {
    id: "baoyu-liyue", name: "寶宇麗悅", builder: "寶宇建設", area: "北勢靜宜",
    status: "completed", statusNote: "成屋／近年案", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "fuyu-yazhu", name: "富宇雅築", builder: "富宇建設", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "fubao-zhifu-lianmeng", name: "福寶致富聯盟", builder: "福寶建設體系", area: "北勢靜宜",
    status: "presale", statusNote: "預售／新案", completion: "預售中",
    sources: ["owner"],
  },
  {
    id: "zhifu-dadao", name: "致富大道", builder: "僑邑建設", area: "北勢靜宜",
    status: "completed", completion: "約 2018",
    sources: ["owner"],
  },
  {
    id: "fuyu-dijing", name: "富宇帝景", builder: "富宇建設", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    street: "北勢東路", streets: "沙鹿區 北勢東路 281 號一帶",
    sources: ["owner"],
  },
  {
    id: "fuyu-jing", name: "富宇境", builder: "富宇建設", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    street: "平等路", streets: "沙鹿區 平等路 152 巷一帶",
    sources: ["owner"],
  },
  {
    id: "futeng-youtianju", name: "富騰有田居", builder: "富騰建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "panyu-yunju", name: "磐鈺雲居", builder: "磐鈺建設", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    street: "北中五街", streets: "沙鹿區 北中五街一帶",
    sources: ["owner"],
  },
  {
    id: "baoyu-lishe", name: "寶宇麗舍", builder: "寶宇建設", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "wulu-yingshan", name: "吾廬映山", builder: "臻品建設", area: "北勢靜宜",
    status: "completed", completion: "約 2015",
    sources: ["owner"],
  },
  {
    id: "dasheng-sendi", name: "大昇森邸", builder: "大昇建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "fuyu-heyue", name: "富宇禾悅", builder: "富宇建設", area: "北勢靜宜",
    status: "newly", statusNote: "新成屋／近年案", completion: "新成屋", units: 123,
    street: "平等六街", streets: "沙鹿區 平等六街一帶",
    siteAreaPing: 1102,
    sources: ["owner"],
  },
  {
    id: "fuyu-hemu", name: "富宇禾沐", builder: "富宇建設", area: "北勢靜宜",
    status: "newly", statusNote: "新成屋／近年案", completion: "新成屋", units: 61,
    street: "平等六街", streets: "沙鹿區 平等六街一帶",
    siteAreaPing: 602,
    sources: ["owner"],
  },
  {
    id: "shiliu-juri", name: "十六鉅日", builder: "鉅日建設", area: "北勢靜宜",
    status: "completed", completion: "約 2022",
    sources: ["owner"],
  },
  {
    id: "yue-shanqiu", name: "樾山丘", builder: "永尚建設", area: "北勢靜宜",
    status: "newly", completion: "新成屋",
    sources: ["owner"],
  },
  {
    id: "mu-shanlin", name: "沐山林", builder: "禮鏞建設", area: "北勢靜宜",
    status: "presale", statusNote: "預售／新案", completion: "預售中",
    sources: ["owner"],
  },
  {
    id: "chengfeng-cangfeng", name: "澄峰藏峰", builder: "澄峰有限公司", area: "北勢靜宜",
    status: "completed", completion: "約 2020",
    sources: ["owner"],
  },
  {
    id: "bochang-zhenpin", name: "博昌臻品", builder: "博昌建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "rimu-jingran", name: "日沐井然", builder: "臻品建設", area: "北勢靜宜",
    status: "completed", completion: "約 2016",
    sources: ["owner"],
  },
  {
    id: "caiying-xinyuan", name: "采縈昕苑", builder: "采縈開發建設", area: "北勢靜宜",
    status: "presale", statusNote: "預售／預計 2026 年下半年完工", completion: "約 2026", units: 16,
    street: "福至路", streets: "沙鹿區 福至路 30 巷一帶",
    layout: "2 房約 26 坪、3 房約 31 坪", floors: "地上 5 層", siteAreaPing: 206,
    sources: ["owner"],
  },
  {
    id: "ruquan-ruyi", name: "如泉如意", builder: "如泉不動產", area: "北勢靜宜",
    status: "presale", statusNote: "預售／新案", completion: "預售中",
    sources: ["owner"],
  },
  {
    id: "dazhuang-shiliuyun-2", name: "大樁十六韻2", builder: "大樁建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "caixiang-fuyu", name: "采翔富鈺", builder: "采翔建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "yage-zhijing", name: "亞哥織境", builder: "亞哥建設體系", area: "北勢靜宜",
    status: "presale", statusNote: "預售／新案", completion: "預售中",
    sources: ["owner"],
  },
  {
    id: "huaipu-yangzhen", name: "懷璞養真", builder: "天崴建設", area: "北勢靜宜",
    status: "completed", completion: "約 2021",
    sources: ["owner"],
  },
  {
    id: "zhifu-yihaozan", name: "致富一號讚", builder: "慶霖建設", area: "北勢靜宜",
    status: "completed", completion: "約 2016",
    sources: ["owner"],
  },
  {
    id: "zheyu-win-plus", name: "哲宇W·IN+", builder: "哲宇建設體系", area: "北勢靜宜",
    status: "completed", statusNote: "成屋／近年案", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "zheyu-casa-plus", name: "哲宇CASA+", builder: "哲宇建設體系", area: "北勢靜宜",
    status: "completed", statusNote: "成屋／近年案", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "deyi-zhifu-2", name: "德邑致富2－必勝特區", builder: "德邑建設", area: "北勢靜宜",
    status: "presale", statusNote: "預售／新案", completion: "預售中",
    sources: ["owner"],
  },
  {
    id: "guoxiong-beiou-senlin", name: "國雄北歐莊園－森林區", builder: "國雄建設", area: "北勢靜宜",
    status: "completed", statusNote: "成屋／近年案", completion: "成屋",
    street: "中山路", streets: "沙鹿區 中山路紅竹巷一帶",
    sources: ["owner"],
  },
  {
    id: "zhifu-shishang", name: "致富時上", builder: "德邑建設", area: "北勢靜宜",
    status: "completed", completion: "約 2020",
    sources: ["owner"],
  },
  {
    id: "wanji-qingshan", name: "萬基青山", builder: "萬基建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "xuyu-xiang", name: "敘宇翔", builder: "宇翔建設", area: "北勢靜宜",
    status: "presale", completion: "預售中",
    sources: ["owner"],
  },
  {
    id: "yuqing-youlin", name: "餘慶有鄰", builder: "餘慶堂建設", area: "北勢靜宜",
    status: "presale", completion: "預售中",
    street: "鎮南路二段", streets: "沙鹿區 鎮南路二段／東晉十一街",
    sources: ["owner"],
  },
  {
    id: "zhucuo-bieshu", name: "築厝別墅", builder: "鼎健建設", area: "北勢靜宜",
    status: "newly", completion: "約 2025",
    layout: "透天",
    sources: ["owner"],
  },
  {
    id: "qinghong-xinyuan-2", name: "清浤芯園2", builder: "清浤建設體系", area: "北勢靜宜",
    status: "completed", statusNote: "成屋／近年案", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "qingchuan-quan", name: "青川泉", builder: "建晟金興業", area: "北勢靜宜",
    status: "completed", completion: "約 2023", units: 4,
    street: "南昌路", streets: "沙鹿區 南昌路 61 巷一帶",
    layout: "透天", siteAreaPing: 124,
    sources: ["owner"],
  },
  {
    id: "haiming-kuanyu", name: "海銘寬玉", builder: "海銘建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "xingfu-meishu", name: "幸福美墅", builder: "榮久營造", area: "北勢靜宜",
    status: "completed", completion: "約 2007",
    layout: "透天",
    sources: ["owner"],
  },
  {
    id: "changli-pinyue-2", name: "昶立品悅2", builder: "昶立建設體系", area: "北勢靜宜",
    status: "completed", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "xinsheng-xincheng", name: "昕晟心城", builder: "昕晟建設體系", area: "北勢靜宜",
    status: "completed", statusNote: "成屋／近年案", completion: "成屋",
    sources: ["owner"],
  },
  {
    id: "hongya-lixiangguo", name: "宏亞里想國－大樓區", builder: "宏亞建設", area: "北勢靜宜",
    status: "presale", statusNote: "預售／預計 2027 年 5 月完工", completion: "2027", units: 77,
    street: "中山路", streets: "沙鹿區 中山路紅竹巷一帶",
    sources: ["owner"],
  },
  {
    id: "jiutang-jingyang-tiane", name: "久樘晶漾天鵝", builder: "久樘開發", area: "北勢靜宜",
    status: "newly", statusNote: "成屋／約 1 年", completion: "約 2025", units: 124,
    street: "北中七街", streets: "沙鹿區 北中七街 75 號一帶",
    sources: ["owner"],
  },
  {
    id: "liudajia", name: "六大家", builder: "容拓營造", area: "北勢靜宜",
    status: "completed", completion: "約 2012", units: 6,
    street: "六路十九街", streets: "沙鹿區 六路十九街 17 號",
    layout: "透天住宅", floors: "地上 4 層", siteAreaPing: 383,
    sources: ["owner"],
  },

  /* ── 北勢靜宜追加 3 案（2026-09-02，系統擁有者標座標時發現漏的）──
     ⚠️ **他只給了案名，其他欄位一個都沒給。**
     `builder` 一律「待確認」—— 尤其「富宇聚」**沒有照案名填富宇建設**，
     檔頭第 3 條明寫不准用建案名猜建商（踩過聯虹／聯悅那次）。
     `completion: "待確認"` 是這裡新增的值（畫面對非年份的值本來就直接顯示）。
     `status` 三個值裡沒有「不知道」可選，**先放 completed**（本區 80 案有 58 案是成屋），
     ⚠️ **這是預設值不是查證結果** —— 猜錯的話該案不會出現在「預售中」篩選裡。 */
  { id: "fuyu-ju", name: "富宇聚", builder: "富宇建設", area: "北勢靜宜", status: "completed", completion: "約 2017", sources: ["owner"] },
  { id: "shanshui-fengjin-2", name: "山水豐晉2", builder: "君鼎建設", area: "北勢靜宜", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "shushang-jing", name: "述上景", builder: "睿元建設", area: "北勢靜宜", status: "completed", completion: "約 2021", sources: ["owner"] },

  /* ─────────── 新光田特區 107 案（2026-09-02 系統擁有者提供「歷年建案母名單」）───────────
     新光田是最後一塊「有色塊、有篩選臉、卻 0 案」的區。這批補完，五塊生活圈全部有建案。

     🔴 **他這次只給了案名，其他欄位一個都沒有。** 所以：
        ・`builder` 全部「待確認」—— **一個都不准照案名猜**（檔頭第 3 條，踩過聯虹／聯悅）。
          這批裡富宇、德光、安城、永築、富霖、綠光計畫…等前綴看起來很好猜，**還是不要猜**。
        ・`completion` 全部「待確認」。
        ・`status` 全部 `unknown` —— **`unknown` 就是 2026-09-02 為了這批新增的**。
          在此之前只有預售／新成屋／成屋三個值，107 案隨便填一個
          等於在每張卡片、每顆圖釘上宣告它們的銷售階段。

     ⚠️ **這 107 案沒有座標**，地圖上沒有圖釘、清單裡標「未標位置」。

     ⚠️ **新光田沒有周邊機能**（`AMENITIES_BY_AREA` 裡沒有這一區）——
        他 2026-09-02 給的那份機能經量測後歸在北勢靜宜，**不要拿來借用**。

     🔵 **好幾個建商在北勢靜宜也有案**（樹合院／樹合院2期C、昶立品悅／昶立品悅2、
        悟實參章／壹章貳章、餘慶開元／有鄰、敬益璞真／淳境、萬基築印／青山…）。
        那是相鄰商圈的同一批在地建商，**不是歸錯區** —— 但他若說某案該搬，整組一起看。 */
  { id: "jiutang-tianebao-2", name: "久樘天鵝堡2", builder: "久樘開發", area: "新光田", status: "completed", completion: "約 2012", sources: ["owner"] },
  { id: "hongya-qinggeng", name: "宏亞晴耕", builder: "臻揚建設", area: "新光田", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "km-villa", name: "KM Villa", builder: "津鼎建設", area: "新光田", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "hongshu-lin", name: "鴻墅林", builder: "鴻豫建設", area: "新光田", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "hongshu-lin-2", name: "鴻墅林2", builder: "鴻豫建設", area: "新光田", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "deren-tianhe-b", name: "德人天河B", builder: "德人建設", area: "新光田", status: "completed", completion: "約 2014", sources: ["owner"] },
  { id: "chuancheng", name: "椽城", builder: "匯譔建設", area: "新光田", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "deren-tianhe-a", name: "德人天河A", builder: "德人建設", area: "新光田", status: "completed", completion: "約 2013", sources: ["owner"] },
  { id: "wanda-qinghe", name: "萬大青禾", builder: "萬大建設", area: "新光田", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "meishu-shang", name: "美墅賞", builder: "有誠建設", area: "新光田", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "chengjiang-chengbao", name: "誠將城堡", builder: "誠將建設", area: "新光田", status: "completed", completion: "約 2015", sources: ["owner"] },
  { id: "luyi-zhendi-2", name: "綠裔蓁邸2", builder: "振賀營造", area: "新光田", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "luyi-zhendi", name: "綠裔蓁邸", builder: "振賀營造", area: "新光田", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "quanmei-fuli", name: "泉美富里", builder: "泉美建設", area: "新光田", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "lvguang-2-riguangshu", name: "綠光計畫2日光墅", builder: "鴻山建設", area: "新光田", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "lvguang-yuehongshan", name: "綠光計畫閱鴻山", builder: "鴻山建設", area: "新光田", status: "completed", completion: "約 2016", street: "保成五街", streets: "沙鹿區 保成五街 88 號", sources: ["owner"] },
  { id: "lvguang-6-qingjing", name: "綠光計畫6青境", builder: "宇澤建設", area: "新光田", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "lvguang-8-hongshanzhencang", name: "綠光計畫8鴻山臻藏", builder: "鴻山建設", area: "新光田", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "lvguang-7-fengcai", name: "綠光計畫7豐采", builder: "鴻山建設", area: "新光田", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "lvguang-5-buqingyun", name: "綠光計畫5步青雲", builder: "鴻山建設", area: "新光田", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "lvguang-3-shuiyifang", name: "綠光計畫3水一芳", builder: "宇澤建設", area: "新光田", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "zaiyu-tianebao", name: "再遇天鵝堡／藍天鵝", builder: "旺庭建設", area: "新光田", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "tianfu-yangzhen", name: "天府養真", builder: "天崴建設", area: "新光田", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "futeng-fuyuanjing", name: "富騰富苑景", builder: "富騰建設體系", area: "新光田", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "lvhuo-house", name: "綠活HOUSE", builder: "大居建設", area: "新光田", status: "completed", completion: "約 2012", sources: ["owner"] },
  { id: "wangzhan-qingsongshu", name: "旺展青松墅", builder: "旺展建設", area: "新光田", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "xinye-weiqiu-senlin", name: "新業微丘森鄰", builder: "新業建設", area: "新光田", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "liangju-shangding", name: "良聚上鼎", builder: "良聚建設", area: "新光田", status: "completed", completion: "約 2017", sources: ["owner"] },
  { id: "shengyang-zhenmei", name: "昇揚臻美", builder: "宏亞建設", area: "新光田", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "lixiang-dayuan", name: "理想大苑", builder: "永乾建設", area: "新光田", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "yuqing-kaiyuan", name: "餘慶開元", builder: "餘慶堂建設", area: "新光田", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "dengfeng-baocheng", name: "登峰寶城", builder: "萬豪國際開發", area: "新光田", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "ancheng-chengmei", name: "安城誠美", builder: "安城建設體系", area: "新光田", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "shuheyuan", name: "樹合院", builder: "睿元建設", area: "新光田", status: "completed", completion: "約 2015", sources: ["owner"] },
  { id: "jinpai", name: "金牌", builder: "豪隆建設", area: "新光田", status: "completed", completion: "約 1998", sources: ["owner"] },
  { id: "yuxi-guojicun", name: "御璽國際村", builder: "國璽建設", area: "新光田", status: "completed", completion: "約 1999", sources: ["owner"] },
  { id: "changli-pinyue", name: "昶立品悅", builder: "昶立建設體系", area: "新光田", status: "completed", completion: "約 2016", sources: ["owner"] },
  { id: "zhuyin-dajingxi", name: "住寅大晶囍", builder: "住寅建設體系", area: "新光田", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "yongzhu-shangcheng", name: "永築上承", builder: "永築建設", area: "新光田", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "qiaoli-me-town", name: "喬立ME TOWN", builder: "喬立建設", area: "新光田", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "fuyu-chuntian", name: "富宇春天", builder: "富宇建設", area: "新光田", status: "completed", completion: "約 2008", sources: ["owner"] },
  { id: "lizhi-kaisa", name: "麗緻凱撒", builder: "豪隆建設", area: "新光田", status: "completed", completion: "約 2000", sources: ["owner"] },
  { id: "yunjiang-shangshangqian", name: "允將上上謙", builder: "大有地產開發", area: "新光田", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "yongzhu-chengjing", name: "永築承境", builder: "永築建設", area: "新光田", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "heyang-fuzhu", name: "合揚馥筑", builder: "築慶建設", area: "新光田", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "heya-linju", name: "賀雅麟居", builder: "賀雅建設", area: "新光田", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "wanda-wushu", name: "萬大吾墅", builder: "萬大建設", area: "新光田", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "qiaohan-taihe", name: "喬翰泰和", builder: "喬翰建設", area: "新光田", status: "completed", completion: "約 2015", sources: ["owner"] },
  { id: "heyuan-15", name: "荷園15", builder: "荷風建設", area: "新光田", status: "completed", completion: "約 2017", sources: ["owner"] },
  { id: "fuyu-daqi", name: "富宇大器", builder: "富宇建設", area: "新光田", status: "completed", completion: "約 2014", sources: ["owner"] },
  { id: "fuyu-damei", name: "富宇大美", builder: "富宇建設", area: "新光田", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "jialai-hegang", name: "家來賀崗", builder: "家來建設", area: "新光田", status: "completed", completion: "約 2003", sources: ["owner"] },
  { id: "fuyu-damei-2-hengmei", name: "富宇大美2恆美", builder: "富宇建設", area: "新光田", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "fuyu-tianheng", name: "富宇天恆", builder: "富宇建設", area: "新光田", status: "completed", completion: "約 2015", sources: ["owner"] },
  { id: "baochen-yisentian", name: "保辰一森恬", builder: "禾嵩開發", area: "新光田", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "chengshi-mushang", name: "澄石慕上", builder: "必優德建設", area: "新光田", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "quanmei-yumingxiu", name: "泉美御明秀", builder: "泉美建設", area: "新光田", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "fuyu-mingxiu", name: "富宇明秀", builder: "富宇建設", area: "新光田", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "fuyu-hongguan", name: "富宇宏觀", builder: "富宇建設", area: "新光田", status: "completed", completion: "約 2014", sources: ["owner"] },
  { id: "kunyue-muguangshu", name: "坤悅沐光墅", builder: "坤悅開發", area: "新光田", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "kunyue-muguangdi", name: "坤悅沐光邸", builder: "坤悅開發", area: "新光田", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "shijieyijing-siji", name: "世界一景四季區", builder: "德邑建設", area: "新光田", status: "completed", completion: "約 2012", sources: ["owner"] },
  { id: "shijieyijing-lichi", name: "世界一景麗池區", builder: "德邑建設", area: "新光田", status: "completed", completion: "約 2012", sources: ["owner"] },
  { id: "hongyi-shu", name: "鴻藝墅", builder: "鴻豫建設", area: "新光田", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "baolai-shoufu", name: "寶萊首賦", builder: "寶萊建設", area: "新光田", status: "completed", completion: "約 2017", sources: ["owner"] },
  { id: "jingyi-puzhen", name: "敬益璞真", builder: "敬益建設體系", area: "新光田", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "deguang-xingjing", name: "德光興境", builder: "德光建設", area: "新光田", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "fuyu-kaiyue", name: "富宇凱悅", builder: "富宇建設", area: "新光田", status: "completed", completion: "約 2005", sources: ["owner"] },
  { id: "fuyu-kaiyue-3", name: "富宇凱悅3", builder: "富宇建設", area: "新光田", status: "completed", completion: "約 2005", sources: ["owner"] },
  { id: "zhonggang-dibao", name: "中港帝堡", builder: "德邑建設", area: "新光田", status: "completed", completion: "約 2014", sources: ["owner"] },
  { id: "dachi-zhijian", name: "大尺之間", builder: "屏仕建設", area: "新光田", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "baogeli-zhuangyuan", name: "寶格麗莊園", builder: "僑邑建設", area: "新光田", status: "completed", completion: "約 2015", sources: ["owner"] },
  { id: "deguang-xingfu", name: "德光興富", builder: "凱俊建設", area: "新光田", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "green-h", name: "Green H", builder: "津誠建設", area: "新光田", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "fuyu-dadi", name: "富宇大地", builder: "富宇建設", area: "新光田", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "zhuyue-yongyue", name: "築玥詠月", builder: "萬懋建設", area: "新光田", status: "newly", completion: "約 2025", sources: ["owner"] }, // ⚠️ 同系列的築玥映月他給的是「萬基建設」（既有），這案是「萬懋建設」（新的）——**萬懋 vs 萬基只差一個字**，照他寫的分開存，要他確認
  { id: "fulin-leju", name: "富霖樂居", builder: "富霖建設體系", area: "新光田", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "puyi-henghao", name: "璞邑恆好", builder: "璞邑建設", area: "新光田", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "ancheng-qinmei", name: "安城沁美", builder: "品城建設", area: "新光田", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "fulin-zanmei", name: "富霖讚美", builder: "富霖建設體系", area: "新光田", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "jujiang-rongjing-2", name: "巨匠榮景2", builder: "巨匠建設", area: "新光田", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "caiying-longchi-2", name: "采楹龍馳2", builder: "采楹建設", area: "新光田", status: "completed", completion: "約 2017", sources: ["owner"] },
  { id: "donghai-guanzhi", name: "東海觀止", builder: "富吉開發建設", area: "新光田", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "caiying-longchi", name: "采楹龍馳", builder: "采楹建設", area: "新光田", status: "completed", completion: "約 2014", sources: ["owner"] },
  { id: "jialibao", name: "佳麗堡", builder: "餘慶堂建設", area: "新光田", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "xiangshang-lu", name: "向上鹿", builder: "高苙建設", area: "新光田", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "shengmei-xiangshang", name: "勝美向上", builder: "勝美建設", area: "新光田", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "jieyi-hengzhan", name: "倢俋恆綻", builder: "倢俋建設", area: "新光田", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "wushi-sanzhang", name: "悟實參章", builder: "悟實建築開發", area: "新光田", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "deguang-yuanhao", name: "德光願好", builder: "偉晉建設", area: "新光田", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "deguang-yuanwang", name: "德光願旺", builder: "偉晉建設", area: "新光田", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "yuguo-tianquan", name: "裕國天泉溫泉會館", builder: "裕國建設體系", area: "新光田", status: "completed", completion: "約 2009", sources: ["owner"] },
  { id: "guanglin-yiyuan", name: "廣林怡園", builder: "廣林建設", area: "新光田", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "fuyu-tequ", name: "馥域特區", builder: "裕國冷凍冷藏企業", area: "新光田", status: "completed", completion: "約 2009", sources: ["owner"] },
  { id: "tairan-ju", name: "泰然居", builder: "台灣紙業", area: "新光田", status: "completed", completion: "約 2014", sources: ["owner"] },
  { id: "zhenshangmei-7", name: "臻上美7", builder: "日勝建設", area: "新光田", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "zhuyue-yingyue", name: "築玥映月", builder: "萬基建設體系", area: "新光田", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "wangzhan-meilirensheng", name: "旺展美麗人生", builder: "旺展建設", area: "新光田", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "yuguo-tianmu", name: "裕國天沐", builder: "裕國建設體系", area: "新光田", status: "completed", completion: "約 2013～14", sources: ["owner"] }, // ⚠️ 「裕國建設體系」與「裕國冷凍冷藏企業」（世紀富裕國1、2）**2026-09-04 他確認是不同家**，不要合併
  { id: "yongzhu-jipin", name: "永築集品", builder: "永築建設", area: "新光田", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "baiyu-lishu-3", name: "百昱麗墅3", builder: "百昱建設", area: "新光田", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "yao-xingfu", name: "曜幸福", builder: "裕日升開發", area: "新光田", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "xingfu-youcheng", name: "幸福有城", builder: "承嘉建設", area: "新光田", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "xingfu-youcheng-2", name: "幸福有城2", builder: "有誠建設", area: "新光田", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "wanji-zhuyin", name: "萬基築印", builder: "萬基建設體系", area: "新光田", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "puyi-hengle", name: "璞邑恆樂", builder: "璞邑建設", area: "新光田", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "zhenshangmei-6", name: "臻上美6", builder: "日勝建設", area: "新光田", status: "completed", completion: "約 2018", sources: ["owner"] },

  /* ── 新光田追加 16 案（2026-09-02，系統擁有者標座標時補的）──
     他一次講了 19 個，其中**裕國天沐、裕國天泉溫泉會館、馥域特區這 3 案上一批已經有了**，
     沒有重複建立（重複的話清單會出現兩筆同名建案）。

     ⚠️ **案名做了分隔符號的統一，內容一個字沒改：**
        ・橘郡那四案他打了三種寫法（`橘郡-比利時區`、`橘郡 盧森堡區`、`橘郡波蘭B.C區`），
          統一成全形「－」，跟站上既有的「國雄北歐莊園－森林區」「宏亞里想國－大樓區」對齊。
        ・`再遇天鵝堡白天鵝` → `再遇天鵝堡／白天鵝`，跟它的姊妹案「再遇天鵝堡／藍天鵝」對齊
          （那個「／」是他自己打的）。
        🔴 **這是我替他統一的，不是他給的原文** —— 他說要照原樣就改回來。

     ⚠️ builder／completion／status 一律待確認，跟上一批 107 案同樣處理。
        **「佳瓚鹿瓚」沒有照案名填佳瓚建設**，雖然全站只有這一家「佳瓚」。 */
  { id: "zaiyu-tianebao-bai", name: "再遇天鵝堡／白天鵝", builder: "旺庭建設", area: "新光田", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "zhonggang-nuowei", name: "中港挪威社區", builder: "德光建設", area: "新光田", status: "completed", completion: "約 2011", sources: ["owner"] },
  { id: "jujun-bilishi", name: "橘郡－比利時區", builder: "德光建設", area: "新光田", status: "completed", completion: "約 2012", sources: ["owner"] },
  { id: "jujun-lusenbao", name: "橘郡－盧森堡區", builder: "德光建設", area: "新光田", status: "completed", completion: "約 2012", sources: ["owner"] },
  { id: "jujun-jieke", name: "橘郡－捷克區", builder: "德光建設", area: "新光田", status: "completed", completion: "約 2013", sources: ["owner"] },
  { id: "jujun-bolan-bc", name: "橘郡－波蘭B.C區", builder: "德光建設", area: "新光田", status: "completed", completion: "約 2013", sources: ["owner"] },
  { id: "jujun-3", name: "橘郡3", builder: "德光建設", area: "新光田", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "riri-xiangshang-xinchengshi", name: "日日向上", builder: "昇揚開發", area: "新光田", status: "completed", completion: "約 2019", sources: ["owner"] }, // 原名「日日向上 薪城市」，2026-09-04 他說去掉薪城市；id 不改（座標檔綁著）
  { id: "jiazan-luzan", name: "佳瓚鹿瓚", builder: "佳瓚建設", area: "新光田", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "donghai-liange", name: "東海戀歌", builder: "聚合發建設", area: "新光田", status: "completed", completion: "約 2012", sources: ["owner"] },
  { id: "tianmu-yingcheng", name: "天母櫻城", builder: "僑邑建設", area: "新光田", status: "completed", completion: "約 2009", sources: ["owner"] },
  { id: "baiyu-lishu", name: "百昱麗墅", builder: "百昱建設", area: "新光田", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "baiyu-lishu-2", name: "百昱麗墅2", builder: "百昱建設", area: "新光田", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "quanguo-zhenpin", name: "詮國臻品", builder: "詮國建設", area: "新光田", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "qingkong-weilai", name: "青空蔚來", builder: "東佳興建設", area: "新光田", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "sakura-xiangshangzhiying", name: "櫻花向上之櫻", builder: "櫻花建設", area: "新光田", status: "presale", completion: "預售中", sources: ["owner"] },

  /* ── 新光田追加 2 案（2026-09-02，他標最後一批座標時補的）——
     ⚠️ **這 2 案沒有座標**，其餘 137 案在同一天全部標完了。
     ⚠️ 「時代一景」跟既有的「世界一景四季區／麗池區」是不同建案，不要合併。 */
  { id: "biyi-guanyun", name: "碧益觀雲", builder: "碧益建設", area: "新光田", status: "completed", completion: "約 2005", sources: ["owner"] },
  { id: "shidai-yijing", name: "時代一景", builder: "德邑建設", area: "新光田", status: "completed", completion: "約 2015", sources: ["owner"] },

  /* ─────────── 梧棲市區 166 案＋清水市區 1 案（2026-09-05 系統擁有者提供）───────────
     （這個區後來又長大：9/7 從重劃區改掛過來 7 案、再新建 2 案 —— 現在梧棲市區共 175 案。）
     這兩區是最後兩塊「有篩選臉卻 0 案」的區。補完之後**八顆篩選臉全部有建案**。

     🔴 **他只給了案名，部分附屋齡；建商一個都沒給、座標一個都沒有。**
        ・`builder` 全部「待確認」——**一個都不准照案名猜**（這幾天已經被證明十次以上：
          德光→凱俊／偉晉、安城→品城、宏亞→臻揚、昇揚→宏亞、御璽→國璽、和樂龍融→中龍鋼鐵）。
        ・沒附屋齡的 103 案 `status: "unknown"`／`completion: "待確認"`。
          **`unknown` 全站又有案子了，圖例會自己從三格變回四格**（見 ProjectExplorer 的 legendStatuses）。
        ・這批一開始**完全沒有座標**，清單裡冒出 167 筆「未標位置」。
          **2026-09-07 他點回來 27 筆**（見下面 COORDS 那段），未標位置降到 142 筆；
          地圖說明仍是「其中 N 案已標定；另外 M 案還沒標」的版本，等他把剩下的點完才會回乾淨版。

     ✅ **那 7 個跟現有梧棲（重劃區）建案同名的，2026-09-07 他拍板「改成梧棲市區」，已改**：
        聚佳欣世代、安美學、佳鋐樂灣、佳鋐樂邑、佳鋐新邑、佳瓚大賀、佳福柏斯市。
        所以這 7 案**不在下面這批新建的裡面**，是原本那筆改了 `area`（座標與建商都留著）。
        🔵 **他的判斷有座標可以佐證**：那 7 案的圖釘（他自己點的）全部落在重劃區色塊外
        42～252 公尺、且全部落在梧棲市區色塊內。**把全部梧棲／清水的案子拿同一個測試掃一遍，
        掉在重劃區外的剛好就是這 7 案，一個不多一個不少** —— 原本歸重劃區是錯的。
        ⚠️ 因此**重劃區從 40 案變成 33 案**（梧棲 14＋清水 19）。凡是句子裡有「重劃區」的數字
        都要用 `projectStats().district`，不要寫死。

     ⚠️ 他清單裡自己重複的 8 個已去重（冠佑美墅／輝堡大德／麗豐大和／仁里晴美／和萍大宅／
        住茂我家／松濤硯2章／樺懋芳庭），**有階段的那筆優先**。

     🔵 三組「同名不同號」的跨區系列，照他給的分開存、沒有合併：微笑大未來（梧棲市區）vs
        微笑大未來3（鹿寮萬家福）、村懋璞悅2（梧棲市區）vs 村懋璞悅（鹿寮萬家福）、
        青樸院2（梧棲市區）vs 青樸院（鹿寮萬家福）。**兩區相距約 6 公里**，已請他順便確認。

     🔵 「立坤圓滿(民安二街)」的括號是他用來跟「立坤圓滿11」區分的地點，不是屋齡，留在案名裡。 */
  { id: "shulifang-2", name: "墅立方2", builder: "譯晟實業", area: "梧棲市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "yujing-xinge", name: "淯璟馨閣", builder: "淯璟建設", area: "梧棲市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "hesheng-haoyang", name: "禾盛好漾", builder: "禾盛建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "hesheng-jingzhan", name: "禾盛晶綻", builder: "禾盛建設", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "huangjia-xinyuan-2", name: "皇家新園2期", builder: "中港皇家建設", area: "梧棲市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "jiamei-bilu", name: "佳美碧綠", builder: "佳美建設", area: "梧棲市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "yushu-tiandi", name: "御墅天地", builder: "御墅家建設", area: "梧棲市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "yunding-jinzuan-2", name: "雲頂金鑽2", builder: "中港雲頂開發", area: "梧棲市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "yunding-jinzuan", name: "雲頂金鑽", builder: "中港雲頂開發", area: "梧棲市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "quanxi-jiahe", name: "全禧家和", builder: "全禧建設", area: "梧棲市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "renwen-chengshe", name: "人文澄舍", builder: "立桓建設", area: "梧棲市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "kuncheng-xiangfuyu", name: "堃晟享富御", builder: "堃晟建設", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "yatai-qiyejia", name: "亞太企業家", builder: "兆陽建設", area: "梧棲市區", status: "completed", completion: "約 2001", sources: ["owner"] },
  { id: "zhonggang-huangjia", name: "中港皇家大樓", builder: "中港皇家建設", area: "梧棲市區", status: "completed", completion: "約 1993", sources: ["owner"] },
  { id: "one-plus-shengyou", name: "ONE PLUS昇祐商務中心", builder: "昇祐建設", area: "梧棲市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "juguo-jinghua", name: "鉅國京華", builder: "鉅國建設", area: "梧棲市區", status: "completed", completion: "約 1999", sources: ["owner"] },
  { id: "zhonggang-shimao", name: "中港世貿", builder: "總盈建設", area: "梧棲市區", status: "completed", completion: "約 1996", sources: ["owner"] },
  { id: "shengxi-yishu", name: "聖璽藝術大樓", builder: "聖璽建設", area: "梧棲市區", status: "completed", completion: "約 1997", sources: ["owner"] },
  { id: "renai-luoma-shangye-mingxia-3", name: "仁愛羅馬商業名廈3", builder: "私人建設", area: "梧棲市區", status: "completed", completion: "約 1995", sources: ["owner"] },
  { id: "huangjia-jingguan", name: "皇家景觀大樓", builder: "中港皇家建設", area: "梧棲市區", status: "completed", completion: "約 2003", sources: ["owner"] },
  { id: "huangjin-haian", name: "黃金海岸", builder: "凱強建設", area: "梧棲市區", status: "completed", completion: "約 1996", sources: ["owner"] },
  { id: "zhonggang-zhenzuan", name: "中港真鑽", builder: "廣潤欣開發建設", area: "梧棲市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "lingxiu-tianxia", name: "領袖天廈", builder: "中港建設", area: "梧棲市區", status: "completed", completion: "約 1993", sources: ["owner"] },
  { id: "renai-luoma-shangye", name: "仁愛羅馬商業", builder: "私人建設", area: "梧棲市區", status: "completed", completion: "約 1993", sources: ["owner"] },
  { id: "guoji-shangye", name: "國際商業大樓", builder: "私人建設", area: "梧棲市區", status: "completed", completion: "約 1993", sources: ["owner"] },
  { id: "zhonggang-tianxia", name: "中港天廈", builder: "中港建設", area: "梧棲市區", status: "completed", completion: "約 1992", sources: ["owner"] },
  { id: "zhonggang-yunding-2", name: "中港雲頂2", builder: "聖璽建設", area: "梧棲市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "shengxi-zonghe", name: "聖璽綜合大樓", builder: "聖璽建設", area: "梧棲市區", status: "completed", completion: "約 2000", sources: ["owner"] },
  /* ✅ 2026-09-08 回問過了：**「中港皇璽」真的是建商名，不是我以為的手滑貼到案名。**
     他重打一次確認，同一家還蓋了富園一品6期。⚠️ 這家沒有「建設／開發」字尾，照原文存，
     不要順手補成「中港皇璽建設」。跟中港建設、中港皇家建設、中港雲頂開發都是不同家。 */
  { id: "zhonggang-huangxi", name: "中港皇璽", builder: "中港皇璽", area: "梧棲市區", status: "completed", completion: "約 1995", sources: ["owner"] },
  { id: "zhonggang-huiguan", name: "中港會館", builder: "紘鉅建設", area: "梧棲市區", status: "completed", completion: "約 2009", sources: ["owner"] },
  { id: "jiaguilin-huayuan", name: "甲桂林花園大廈", builder: "兆陽建設", area: "梧棲市區", status: "completed", completion: "約 1995", sources: ["owner"] },
  { id: "shengli-tianxia", name: "勝麗天廈", builder: "勝麗建設", area: "梧棲市區", status: "presale", completion: "預售中", sources: ["owner"] },
  /* ✅ 2026-09-08 回問過了：這案的建商是**中港皇璽**（上一次他確實是貼行時手滑打成案名）。
     🔵 這條驗證了「建商欄看起來等於案名時，不要照收、回問一次」—— 一案是真的、一案是手滑。 */
  { id: "fuyuan-yipin-6", name: "富園一品6期", builder: "中港皇璽", area: "梧棲市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "qiaoyi-iju", name: "僑邑i居", builder: "僑邑建設", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "guanyou-meishu", name: "冠佑美墅", builder: "宣佑建設", area: "梧棲市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "shengxi-yunding-jindian", name: "聖璽雲頂金店", builder: "聖璽建設", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "xinfuming-chunmei-2", name: "新富銘淳美2", builder: "新富銘建設", area: "梧棲市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "chunmei-diyizhang", name: "淳美第一章", builder: "新富銘建設", area: "梧棲市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "likun-yuanman-minan", name: "立坤圓滿(民安二街)", builder: "立坤建築", area: "梧棲市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "rimu-yijing", name: "日沐亦景", builder: "臻品建設", area: "梧棲市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "shengbang-lvyi-6", name: "勝邦綠邑6", builder: "勝邦開發建設", area: "梧棲市區", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "minan-yijing-huaxia", name: "民安易境華廈區", builder: "昱壬建設", area: "梧棲市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "likun-yuanman-11", name: "立坤圓滿11", builder: "立坤建築", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "huibao-dade", name: "輝堡大德", builder: "輝堡建設", area: "梧棲市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "weixiao-daweilai", name: "微笑大未來", builder: "國泉建設", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "jindian-yusuo", name: "金典寓所", builder: "福康開發建設", area: "梧棲市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "yujing-renmei", name: "淯璟仁美", builder: "淯璟建設", area: "梧棲市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "caipan-yinfu", name: "采磐隱富", builder: "采磐建設", area: "梧棲市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "caipan-cangfu", name: "采磐藏富", builder: "采磐建設", area: "梧棲市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "yangguang-wish", name: "暘光Wish", builder: "偉晉建設", area: "梧棲市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "lantu-uni", name: "藍圖UNI", builder: "藍圖營造", area: "梧棲市區", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "xuemeishu", name: "學美墅", builder: "豪傑建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "heya-darenwu", name: "賀雅大人物", builder: "賀雅建設", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "xuanpin-cangsui", name: "宣品藏穗", builder: "宣品建設", area: "梧棲市區", status: "completed", completion: "約 2016", sources: ["owner"] },
  { id: "yafu-onlife", name: "雅富Onlife", builder: "勇順建設", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "dazhuan-weimei", name: "大撰唯美", builder: "大撰建設", area: "梧棲市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "zhizhe-wutong", name: "知哲梧桐", builder: "知哲建設", area: "梧棲市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "hongguan-dibao", name: "宏觀帝堡", builder: "協利成股份有限公司", area: "梧棲市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "haozhai-zhuoyue", name: "好宅製所琢悅", builder: "好宅製所建築", area: "梧棲市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "jiachang-xiyan-6", name: "佳昌喜硯6", builder: "佳昌建設", area: "梧棲市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "lifeng-dahe", name: "麗豐大和", builder: "麗豐建設", area: "梧棲市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "ruihan-jingcai", name: "瑞漢精彩", builder: "瑞漢建設", area: "梧棲市區", status: "completed", completion: "約 2016", sources: ["owner"] },
  /* ✅ 2026-09-10 他答「3 年」，跟這裡的「約 2023」一致 —— **當初沒有照 9/9 那個 4 年蓋掉是對的**。
     🔵 這是「他重寫的數字要先比對、不要默默覆蓋」唯一一次真的對不上的案例，
        而且比對的結果證明**先存的那個才對**。 */
  { id: "zhenxiang-wuju", name: "臻詳吾居", builder: "臻詳建設", area: "梧棲市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "puyue-dunhe-2", name: "璞悅敦和2", builder: "鉦立建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "renli-qingmei", name: "仁里晴美", builder: "仁里建設", area: "梧棲市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "taiju-huamei", name: "太聚華美", builder: "太聚建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "changyou-you1zan", name: "昌祐又1讚", builder: "崧永建設", area: "梧棲市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "taiju-damei", name: "太聚大美", builder: "太聚建設", area: "梧棲市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "fuda-tiandi-5", name: "富大天地5", builder: "富大建設", area: "梧棲市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "yujianhai", name: "寓見海", builder: "港灣建設", area: "梧棲市區", status: "completed", completion: "約 2017", sources: ["owner"] },
  { id: "dadao-zhixing", name: "大道之星", builder: "承玳營造", area: "梧棲市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "yushujia-19", name: "御墅家19", builder: "御墅家建設", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "wanshi-ruyi", name: "萬事如邑", builder: "金安建設", area: "梧棲市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "lvhuo-casa", name: "綠活CASA", builder: "大居建設", area: "梧棲市區", status: "completed", completion: "約 2015", sources: ["owner"] },
  { id: "yunlei-ruian-1", name: "雲磊瑞安一號別墅", builder: "雲磊建設", area: "梧棲市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "puyue-dunhe", name: "璞悅敦和", builder: "鉦立建設", area: "梧棲市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  /* ⚠️ 2026-09-09 他寫的是「村懋建設」，這裡存成**「村懋建設體系」對齊既有寫法**
     （村懋朗境、村懋璞悅，兩案都在鹿寮）。差在「體系」兩個字，不對齊的話清單上
     同一家會拆成兩組。已跟他講。若他說那真的是兩家不同公司，改回「村懋建設」並
     照 `learning_builder_name_alignment.md` 的裕國先例加一條寫死對照。 */
  { id: "cunmao-puyue-2", name: "村懋璞悅2", builder: "村懋建設體系", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "baifa-yuansenhuo-2", name: "百發原森活2", builder: "百發建設", area: "梧棲市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "jiahong-shouyao", name: "佳鋐首耀", builder: "佳鋐建設", area: "梧棲市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "wenqing-hui", name: "文青匯", builder: "新富銘建設", area: "梧棲市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "dadao-100", name: "大道100", builder: "承玳營造", area: "梧棲市區", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "luze-ju", name: "鹿澤聚", builder: "鹿澤國際開發", area: "梧棲市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "yuqing-renjia", name: "餘慶仁家", builder: "餘慶堂建設", area: "梧棲市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  /* ⚠️ 2026-09-10 他寫的是「敬益建設」，這裡存成**「敬益建設體系」對齊既有寫法**
     （敬益淳境 北勢靜宜、敬益璞真 新光田）。差在「體系」兩個字，不對齊清單上同一家會拆兩組。
     已跟他講；若真的是兩家不同公司，照裕國先例改回「敬益建設」並加一條寫死對照。 */
  { id: "jingyi-heya", name: "敬益和雅", builder: "敬益建設體系", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "dunyue-3", name: "敦悅3", builder: "卓峻建設", area: "梧棲市區", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "liangju-cengfeng", name: "良居層峰", builder: "良居建設", area: "梧棲市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "panshi-zhencang", name: "磐石珍藏", builder: "家家富建設", area: "梧棲市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "zhimao-langjing-2", name: "智茂朗境2", builder: "智茂建設", area: "梧棲市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "jiamei-chengken", name: "佳美城肯", builder: "佳美建設", area: "梧棲市區", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "hetang-caishen", name: "和唐財神", builder: "磊豐建設", area: "梧棲市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "shengxing-fengchuan", name: "勝興豐川", builder: "勝興建設", area: "梧棲市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "zhihe-yangzhen", name: "致和養真", builder: "天崴建設", area: "梧棲市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "yujun-yuansu", name: "宇竣原宿", builder: "宇竣建設", area: "梧棲市區", status: "completed", completion: "約 2015", sources: ["owner"] },
  { id: "renwen-chengshe-3", name: "人文澄舍3", builder: "立桓建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "shenghuo-yangzhen", name: "生活養真", builder: "天崴建設", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "hefeng-yijing-6", name: "和風逸境6", builder: "富筌建設", area: "梧棲市區", status: "completed", completion: "約 2017", sources: ["owner"] },
  { id: "minhe-shouxi", name: "民和首席", builder: "瑞盈建設", area: "梧棲市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "heping-dazhai", name: "和萍大宅", builder: "京霖建設", area: "梧棲市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "shanjing-yan", name: "山景硯", builder: "紳曜企業", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "shiji-xiongwei", name: "世紀雄偉", builder: "博士居建設", area: "梧棲市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "qiaoyi-puli-2", name: "僑邑璞麗2", builder: "僑邑建設", area: "梧棲市區", status: "completed", completion: "約 2015", sources: ["owner"] },
  { id: "senbaofu-6", name: "森堡富6", builder: "精展建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "changyou-u-city", name: "昌祐U City", builder: "昆祐建設", area: "梧棲市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "shouyi-guobao", name: "首邑國寶", builder: "全聯建設", area: "梧棲市區", status: "completed", completion: "約 2000", sources: ["owner"] },
  { id: "shiyi-shu", name: "拾壹墅", builder: "仁里建設", area: "梧棲市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "zhen-xingfu", name: "臻幸福", builder: "經緯建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "zhumao-wojia", name: "住茂我家", builder: "住茂建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "xinfuming-yaqi", name: "新富銘雅砌", builder: "新富銘建設", area: "梧棲市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "xuanpin-jingguan", name: "宣品靜觀", builder: "宣品建設", area: "梧棲市區", status: "completed", completion: "約 2017", sources: ["owner"] },
  { id: "xuanpin-jingguan-2", name: "宣品靜觀2", builder: "宣品建設", area: "梧棲市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "heli-xingwu-tongshu", name: "禾立興梧同墅", builder: "禾立興地產開發", area: "梧棲市區", status: "presale", completion: "預售中", sources: ["owner"] },
  /* ⚠️ 2026-09-10 他寫「聖揚開發」，全站既有的是「聖揚建設體系」（聖揚晴空3，鹿寮）。
     **這次沒有對齊**，照原文存 —— 跟村懋／敬益那兩次不一樣：那兩次只差「體系」兩個字、
     一定是同一家；這次是「開發」vs「建設」，在台灣常是兩家分開登記的公司。
     🔵 判準：**只差「體系」→ 對齊；換了一個詞（建設／開發／營造）→ 照原文存並回問。**
     對齊錯是把兩家併成一家（事實錯），不對齊錯只是清單多一組（版面錯）。
     ⚠️ **2026-09-10 他回「聖揚晴空3 尚未公布建造資訊，先不管這案」** ——
     所以兩個寫法都留著、都不要動；晴空3 現在掛的「聖揚建設體系」是 9/1 那批的舊值。 */
  { id: "shengyang-qingkong-2", name: "聖揚晴空2", builder: "聖揚開發", area: "梧棲市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "liuyi-wodejia-8", name: "六億我的家8", builder: "六億建設", area: "梧棲市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "yuanman-boai", name: "圓滿博愛", builder: "立坤建築", area: "梧棲市區", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "weixiao-meile", name: "微笑美樂", builder: "豐耀建設", area: "梧棲市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "wuai-wuqi", name: "吾愛吾棲", builder: "華育建設", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "xinjun-chuyun", name: "新竣初耘", builder: "新竣建設", area: "梧棲市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "gongyuan-shouxi-2", name: "公園首席2", builder: "瑞盈建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  /* ✅ 2026-09-10 謎底：那行「澄灃開日新開發」是**兩列黏在一起**——
     澄灃藏臻＝澄灃開發有限公司、墅花園＝日新開發。回問一次就解開了。
     🔵 這一則跟中港皇璽（真的是建商名）、富園一品6期／荷園19（真的是手滑打成案名）合起來看：
        **建商欄看起來不對勁時，三種可能都有，照收一定會錯一個。回問的成本是一句話。** */
  { id: "chengfeng-cangzhen", name: "澄灃藏臻", builder: "澄灃開發有限公司", area: "梧棲市區", status: "completed", completion: "約 2016", sources: ["owner"] },
  { id: "shu-huayuan", name: "墅花園", builder: "日新開發", area: "梧棲市區", status: "completed", completion: "約 2016", sources: ["owner"] },
  { id: "heyuan-18", name: "荷園18", builder: "荷園建設", area: "梧棲市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "yanmei-banfu-8", name: "彥美班芙8", builder: "彥美建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "shiji-xiongwei-3", name: "世紀雄偉3", builder: "博士居建設", area: "梧棲市區", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "yipin-tequ", name: "一品特區", builder: "新富銘建設", area: "梧棲市區", status: "completed", completion: "約 2017", sources: ["owner"] },
  /* ⚠️ 2026-09-10 他寫「富騰建設」，這裡存成**「富騰建設體系」對齊既有寫法**
     （富騰有田居 北勢靜宜、富騰富苑景 新光田）。只差「體系」兩字，同村懋／敬益那兩次。
     御見公園也是同一家、一起對齊。 */
  { id: "futeng-fengshang", name: "富騰峰尚", builder: "富騰建設體系", area: "梧棲市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "yujian-gongyuan", name: "御見公園", builder: "富騰建設體系", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  /* 🔵 2026-09-10 案名用「啟」、他寫的建商用「啓」（異體字），照原文存「啓碁建設」。
     全站目前只有這一案用到這兩個字，還不會拆組；**之後若再出現「啟碁建設」要記得統一**。 */
  { id: "qiqi-yueshe-7", name: "啟碁悅舍7", builder: "啓碁建設", area: "梧棲市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "pinde-daren-24", name: "品德大仁24", builder: "品德建設", area: "梧棲市區", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "pinde-daren-18", name: "品德大仁18", builder: "品德建設", area: "梧棲市區", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "xuanpin-defu", name: "宣品德芙", builder: "宣品建設", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "songtao-yan-1", name: "松濤硯1章", builder: "新富筑建設", area: "梧棲市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "songtao-yan-2", name: "松濤硯2章", builder: "新富筑建設", area: "梧棲市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "yunding-jinzuan-3", name: "雲頂金鑽3", builder: "中港雲頂開發", area: "梧棲市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  /* 🔴 2026-09-10 **同一個系列他寫過兩種**：竣吉大心＝「竣吉開發建設」、竣吉大心2＝「竣吉建設」。
     兩個都是新的、沒有既有寫法可以對齊，**照原文存、沒有自己挑一個**。
     🔵 同日稍晚他補竣吉大心3，寫的也是「竣吉開發建設」—— **現在 2:1**，
     所以竣吉大心2 那個「竣吉建設」很可能只是少打「開發」兩字。**但他還沒明講，所以沒有動。**
     他回一句就把 竣吉大心2 統一過來。⚠️ 在那之前清單上「竣吉」會顯示成兩組，是刻意的。 */
  { id: "junji-daxin", name: "竣吉大心", builder: "竣吉開發建設", area: "梧棲市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "junji-daxin-2", name: "竣吉大心2", builder: "竣吉建設", area: "梧棲市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "zhongxiao-shouxi", name: "忠孝首席", builder: "瑞品建設", area: "梧棲市區", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "haozhai-zhimei", name: "好宅製所緻美", builder: "好宅製所建築", area: "梧棲市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "junye-huangju", name: "君業皇居", builder: "聯創建設", area: "梧棲市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "zhonggang-haoxue", name: "中港好學", builder: "德光建設", area: "梧棲市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "heyuan-17", name: "荷園17", builder: "荷園建設", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "hafo-xueyuan", name: "哈佛學苑", builder: "清泓開發", area: "梧棲市區", status: "completed", completion: "約 2007", sources: ["owner"] },
  { id: "dingji-rongyuan", name: "鼎濟融圓", builder: "鼎濟建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "shiji-xiongwei-2", name: "世紀雄偉2", builder: "博士居建設", area: "梧棲市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "wuju-wushu", name: "吾居吾墅", builder: "磐岠建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "huangjia-xinyu", name: "皇家新寓", builder: "中港皇家建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "yuqing-fengge", name: "餘慶豐閣", builder: "餘慶堂建設", area: "梧棲市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "huamao-fangting", name: "樺懋芳庭", builder: "樺懋建設", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "junji-daxin-3", name: "竣吉大心3", builder: "竣吉開發建設", area: "梧棲市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "xinfuyu-fengsui-10", name: "鑫富裕豐穗10", builder: "鑫富裕建設", area: "梧棲市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "muguang-zhan", name: "沐光湛", builder: "三和圓建設", area: "梧棲市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "ziran-yangzhen", name: "自然養真", builder: "天崴建設", area: "梧棲市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "jiuchuan-mumuxin", name: "九川木目心", builder: "九川建築企業", area: "梧棲市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  /* 2026-09-07 他拍板：青樸院2 從梧棲市區改到清水市區。
     🔵 這也把「三組跨區同系列」的最後一組結掉了：青樸院2（清水市區）vs 青樸院（鹿寮萬家福，新富筑建設）
        **仍是兩個不同區的不同案，分開存、不要合併**。
     ⚠️ 這案還沒有座標，所以這次的改區**沒有辦法用圖釘驗證**（前兩組是量出 2,569 m／704 m 才確定的）。
        他點完座標之後，記得回頭量一次它是不是真的落在清水市區色塊裡。 */
  /* ⚠️ 2026-09-10 他寫「新富銘建設」，但鹿寮的青樸院是「新富筑建設」——**筑 vs 銘，
     兩家在全站都真的存在**（新富筑 3 案、新富銘 5 案），所以不是打錯字就能斷定。
     ✅ **2026-09-10 他確認「青樸院2 是新富銘」** —— 同系列不同區（清水市區 vs 鹿寮萬家福）
     真的是兩家不同建商，不是打錯字。不要再把它們併起來。 */
  { id: "qingpu-yuan-2", name: "青樸院2", builder: "新富銘建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "jiuwang-yipinju-2", name: "久旺一品居2", builder: "久旺建設", area: "梧棲市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "shibao-xiangchen", name: "世堡祥宸", builder: "世堡營造", area: "梧棲市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "jingshangsen-2", name: "井上森2", builder: "品邑建設", area: "梧棲市區", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "shulifang", name: "墅立方", builder: "譯晟實業", area: "梧棲市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "baizhan-baisheng-2", name: "百戰百勝2", builder: "百貹建設", area: "梧棲市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "heyuan-21", name: "荷園21", builder: "荷園建設", area: "梧棲市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "lihuan-yuehao", name: "立桓閱好書房", builder: "杰奇建設", area: "梧棲市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "chenyou-senguan", name: "晨右森觀", builder: "晨右建設", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "jiachuan-yushu-3", name: "家川御墅3", builder: "家川建設", area: "梧棲市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "tianmu-zhongyang", name: "天睦中央親鄰", builder: "天睦建設", area: "梧棲市區", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "dingshang-fuyi-2", name: "鼎上富邑2", builder: "鼎上建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },

  /* 2026-09-07 他說「梧棲市區補 亞太企業家、生活家、文化國宅」。
     ⚠️ **亞太企業家 9/5 那批已經建立過了**（就在上面），這裡只新建另外兩案，沒有做出第二筆同名的。
     建商／屋齡他都沒給 —— 「文化國宅」看起來是公部門的案子，但**不准自己填國宅處或縣政府**。 */
  { id: "shenghuo-jia", name: "生活家", builder: "興峰建設", area: "梧棲市區", status: "completed", completion: "約 1995", sources: ["owner"] },
  /* ⚠️ 2026-09-10 他只給屋齡 28 年（約 1998），**建商欄留空** —— 跟 9/7 的判斷一致：
     這看起來是公部門的案子，**不准自己填國宅處或縣政府**，維持待確認。 */
  { id: "wenhua-guozhai", name: "文化國宅", builder: "台灣省政府住宅及都市發展局", area: "梧棲市區", status: "completed", completion: "約 1998", sources: ["owner"] },
  /* 2026-09-07 第二次補：聖璽皇邸大樓。全站已經有聖璽藝術大樓／聖璽綜合大樓／聖璽雲頂金店，
     這是第四棟「聖璽」，不是打錯 —— 沒有跟任何一棟同名。建商／屋齡他沒給。 */
  { id: "shengxi-huangdi", name: "聖璽皇邸大樓", builder: "聖璽建設", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  /* 2026-09-07 第三次補：世紀雄偉5、品德聖母會。建商／屋齡他都沒給。
     🔵 世紀雄偉這個系列現在是 1／2／3／5 —— **沒有 4**。台灣建案跳過 4 很常見，
        不是漏打；他要是真的有 4，補進來就好。 */
  { id: "shiji-xiongwei-5", name: "世紀雄偉5", builder: "博士居建設", area: "梧棲市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "pinde-shengmuhui", name: "品德聖母會", builder: "品德建設", area: "梧棲市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  /* 2026-09-07 第四次補：光崴臻品、喬立I DO、天空墅。建商／屋齡他都沒給。
     🔴 **喬立I DO 的建商不要填。** 全站已經有「喬立ME TOWN＝喬立建設」（新光田），
        前綴一模一樣 —— 但「案名前綴≠建商」這幾天已經被證明十幾次（德光四案就三家不同公司）。
        列為候選、等他點頭，不要因為看起來很像就填進去。 */
  { id: "guangwei-zhenpin", name: "光崴臻品", builder: "光崴建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "qiaoli-i-do", name: "喬立I DO", builder: "喬德建設事業", area: "梧棲市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "tiankong-shu", name: "天空墅", builder: "伊吉邦建設", area: "梧棲市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  /* 2026-09-07 第五次補：品荃荷園9、荷園20、荷園19、仁里文園。建商／屋齡他都沒給。
     🔵 荷園系列現在是 15／17／18／19／20／21 ＋ 品荃荷園9。**荷園15 的建商是荷風建設**，
        其餘全部「待確認」—— 同前綴不代表同一家，等他一家一家點頭。
     🔵 同一批他說「移除仁愛羅馬金融名廈」，已刪（那筆沒有座標、沒有任何其他引用）。 */
  { id: "pinquan-heyuan-9", name: "品荃荷園9", builder: "品荃建設", area: "梧棲市區", status: "completed", completion: "約 2008", sources: ["owner"] },
  { id: "heyuan-20", name: "荷園20", builder: "荷風建設", area: "梧棲市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  /* ⚠️ 2026-09-10 他建商欄打的是「荷園19」＝案名本身（同富園一品6期那次的手滑）。
     當時只收屋齡 2 年；**2026-09-10 他答「荷風建設」，已填**。
     🔵 荷園這個系列不是同一家：荷園15＝荷風建設、荷園17／18／21＝荷園建設、
        荷園20＝荷風建設（他這次給的）—— 所以荷園19 不能照鄰居猜。 */
  { id: "heyuan-19", name: "荷園19", builder: "荷風建設", area: "梧棲市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "renli-wenyuan", name: "仁里文園", builder: "仁里建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },

  { id: "deyi-chengyi-2", name: "德邑澄邑2", builder: "德邑建設", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },

  /* ─────────── 清水市區 71 案（2026-09-17 系統擁有者提供）───────────
     清水市區從 2 案變 73 案。他貼了**兩份互相重疊的清單**（一份帶建商、一份只有屋齡），
     已合併去重；id 與案名都跟全站對過，沒有撞號。

     🔴 **這批沒有座標** —— 全站「未標位置」從 0 變成 71 筆，
        地圖說明也會從乾淨版切回「其中 N 案已標定；另外 M 案還沒標」。要他到 `/map?fix=1` 點。

     🔵 **17 家建商沿用既有寫法、沒有分家**：仁里、立坤建築、新富銘、新業、富筌、伊吉邦、禾盛、
        宇澤、大居、百騏、精展、私人建設、三和圓、富宇、國泉、德光、佳昌 —— 他的用字一直很一致。

     ⚠️ **10 案他沒給建商**（`builder: "待確認"`）：微風一品2、長霖青世代2、澄邑、和風逸境7、
        晴空墅2、兆國琢藝、仁里文華、大砌天下9、大砌天下8、富宇中央公園。**一個都不准照案名猜。**

     ⚠️ **立坤圓滿12 的屋齡他寫了兩次、對不上**：帶建商那份寫 5 年、只有屋齡那份寫 4 年。
        **取先出現的 5 年（約 2021）**，已回問。（同臻詳吾居那次：先存的那個後來被證明是對的。）
     ✅ **2026-10-15 他回覆「立坤圓滿12/5年屋」，確認是 5 年**，跟原存的約 2021 一致，待確認解除。

     🔵 「私人建商」照 9/10 的做法對齊成既有的「私人建設」（鰲峰盛景、天寶商業大樓）——
        那不是公司名、是自地自建的描述，併起來沒有把兩家併成一家的風險。

     🔵 幾個看起來像但**不是**同一個系列的，照他給的存：森堡富第3／8 是精展、森堡富9 與森堡天冠是名璟；
        喜硯5 與佳昌喜硯7 都是佳昌（梧棲市區還有一個佳昌喜硯6）；澄邑與德邑澄邑2 是兩案。 */
  { id: "renli-xinyuan-dalou", name: "仁里欣願大樓", builder: "仁里建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "renli-xinyuan-toutian", name: "仁里欣願透天區", builder: "仁里建設", area: "清水市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "guilin-zhuangyuan-3", name: "貴臨狀元3", builder: "築潮建設", area: "清水市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "likun-yuanman-12", name: "立坤圓滿12", builder: "立坤建築", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "zhaoguo-i-style", name: "兆國I Style", builder: "兆旭投資", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "xinfuming-yaqi-2", name: "新富銘雅砌2", builder: "新富銘建設", area: "清水市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "junqi-zhenfu", name: "鈞棋臻富", builder: "鈞棋建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "xinye-zhiguang-senlin", name: "新業織光森鄰", builder: "新業建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "hefeng-yijing-8", name: "和風逸境8", builder: "富筌建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "xinrui-tiandi", name: "新銳天地", builder: "新銳建設", area: "清水市區", status: "completed", completion: "約 2015", sources: ["owner"] },
  { id: "lanting-yan", name: "蘭庭硯", builder: "新富銘建設", area: "清水市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "renai-yishu", name: "仁愛易墅", builder: "檸檬樹建設", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "yijibang-fengying", name: "伊吉邦豐盈", builder: "伊吉邦建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "liangju-qishang", name: "良鉅柒尚", builder: "良鉅建設", area: "清水市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "qingshui-mashangfa", name: "清水馬上發", builder: "馬上發國際企業", area: "清水市區", status: "completed", completion: "約 1995", sources: ["owner"] },
  { id: "aofeng-guangchang", name: "鰲豐廣場", builder: "禾盛建設", area: "清水市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "weifeng-yipin-2", name: "微風一品2", builder: "振昇建設", area: "清水市區", status: "completed", completion: "約 2017", sources: ["owner"] },
  { id: "changlin-qingshidai-2", name: "長霖青世代2", builder: "長霖建設", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "chengyi", name: "澄邑", builder: "德邑建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "hefeng-yijing-7", name: "和風逸境7", builder: "富筌建設", area: "清水市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  /* ⚠️ 2026-09-17 他補建商「德光建設」時順手寫屋齡 6 年（＝約 2020），
     但 9/17 早上那批他給的是 5 年（＝現在存的約 2021）。**差一年、維持現有、沒有蓋掉**，已回問。
     🔵 同系列的「晴空墅」（無 2）是德邑建設 —— 德邑 vs 德光是兩家既有公司，不是打錯字。 */
  { id: "qingkong-shu-2", name: "晴空墅2", builder: "德光建設", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "renli-shishang", name: "仁里時上", builder: "和旺建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "fuli-dayuan", name: "富禮大院", builder: "新富銘建設", area: "清水市區", status: "completed", completion: "約 2015", sources: ["owner"] },
  { id: "zhaoguo-zhuoyi", name: "兆國琢藝", builder: "兆奕建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "hongshan-qingshuili", name: "鴻山清水禮", builder: "宇澤建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "jianyuan-yuzhishu", name: "建元御之墅", builder: "建元建設開發", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "langlang-tianqing", name: "朗朗天晴", builder: "俊邦建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "senbaofu-9", name: "森堡富9", builder: "名璟建設", area: "清水市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "renli-wenhua", name: "仁里文華", builder: "仁里建設", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "junbang-zhiqing", name: "俊邦植青", builder: "俊揚建設", area: "清水市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "daqi-tianxia-6", name: "大砌天下6", builder: "億兆豐建設", area: "清水市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "shiguang-fika", name: "蒔光FIKA", builder: "大居建設", area: "清水市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "junbang-zhiqing-2", name: "俊邦植青2", builder: "俊揚建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "getai-fuyi", name: "格太富邑", builder: "格太建設", area: "清水市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "yuanzhen-gaojing", name: "沅臻高境", builder: "百騏建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "senbaofu-di-3", name: "森堡富第3", builder: "精展建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "daqi-tianxia-9", name: "大砌天下9", builder: "億兆豐建設", area: "清水市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "daqi-tianxia-8", name: "大砌天下8", builder: "億兆豐建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "fuyu-zhongyang-gongyuan", name: "富宇中央公園", builder: "富宇建設", area: "清水市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "dunpu-meixue", name: "敦璞美學", builder: "俊邦建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "qingmeiju", name: "清美居", builder: "巽揚建設", area: "清水市區", status: "completed", completion: "約 2017", sources: ["owner"] },
  { id: "dunpu-meixue-2", name: "敦璞美學2", builder: "俊邦建設", area: "清水市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "fuyi-6", name: "富逸6", builder: "萬佳富建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "aofeng-shengjing", name: "鰲峰盛景", builder: "私人建設", area: "清水市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "lidong-fengcai", name: "立東峰采", builder: "立東國際建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "mingren-shijia-dalou", name: "名人世家大樓區", builder: "福大棉業", area: "清水市區", status: "completed", completion: "約 1994", sources: ["owner"] },
  { id: "oudu-jingzuan", name: "歐都晶鑽", builder: "佺築興業", area: "清水市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "mingyuan-fuyu", name: "名苑富域", builder: "名苑建設", area: "清水市區", status: "completed", completion: "約 2012", sources: ["owner"] },
  { id: "aofeng-shuizhan", name: "鰲峰水棧", builder: "千兵府建設", area: "清水市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "senbao-tianguan", name: "森堡天冠", builder: "名璟建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "lvhuo-bali", name: "綠活峇里", builder: "三和圓建設", area: "清水市區", status: "completed", completion: "約 2016", sources: ["owner"] },
  { id: "quanzhu-aofeng-moma", name: "佺築鰲峰MOMA", builder: "佺築興業", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "tianbao-shangye", name: "天寶商業大樓", builder: "私人建設", area: "清水市區", status: "completed", completion: "約 1984", sources: ["owner"] },
  { id: "fuyu-dayue", name: "富宇大悦", builder: "富宇建設", area: "清水市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "hanyu-lvdi", name: "漢宇綠第華廈區", builder: "漢宇建設", area: "清水市區", status: "completed", completion: "約 1994", sources: ["owner"] },
  { id: "xiangshangju", name: "巷上居", builder: "適合建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "fuyu-daju", name: "富宇大琚", builder: "富宇建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "wuquan-jinghua-2", name: "五權京華2", builder: "國泉建設", area: "清水市區", status: "completed", completion: "約 2017", sources: ["owner"] },
  { id: "changpin-zhuangyuan", name: "昶品莊園", builder: "昶品建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "dingjia-qianmei", name: "鼎佳謙美", builder: "鼎佳建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "rongyao-zhixing", name: "榮耀之星", builder: "立坤建築", area: "清水市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "damei-qingquan", name: "大美清泉", builder: "大樂建設", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "puyi-xilie-6", name: "璞邑系列6", builder: "德光建設", area: "清水市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "yue-shiguang", name: "悦蒔光", builder: "鋐遠建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "jiachang-xiyan-7", name: "佳昌喜硯7", builder: "佳昌建設", area: "清水市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "xiyan-5", name: "喜硯5", builder: "佳昌建設", area: "清水市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "heyi-yafu-5", name: "合億雅富5", builder: "合億開發建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "qingyunfu", name: "青雲賦", builder: "鋮豐建設", area: "清水市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "leshu-nanshe", name: "樂穥南社", builder: "鋮豐建設", area: "清水市區", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "senbaofu-8", name: "森堡富8", builder: "精展建設", area: "清水市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "leshu-zhongxiao", name: "樂穥忠孝", builder: "鋮豐建設", area: "清水市區", status: "newly", completion: "新成屋", sources: ["owner"] },

  /* ─────────── 清水市區第二批 60 案（2026-09-17 稍晚）───────────
     清水市區 73 → 133 案。**這批他每一案都給了建商與屋齡，沒有一個待確認。**

     🔵 **「A透天區／B大樓區(建商N年)」他寫成一行，照前例拆成兩筆**（同一組建商與屋齡）：
        蔚藍之邑透天區／大樓區、馥花園透天區／華廈區、致富好好透天區／大樓區、時間之旅華廈區／透天區。
        前例是上一批的仁里欣願大樓／透天區，以及既有的民安易境華廈區、名人世家大樓區。

     🔵 **23 家建商沿用既有寫法**（金安／好宅製所建築／仁里／新富筑／和旺／鋐遠／勇順／新富銘／璞邑／
        禾盛／餘慶堂／名璟／國泉／六億／佳美／啓碁／嘉麗／德邑／廣潤欣開發建設／三和圓／永築／富宇／久旺）。
        另外兩個照通則對齊：**「廣潤欣開發」→ 廣潤欣開發建設**（中港真鑽那家）、
        **「兆登建設」→ 兆登建設體系**（鹿寮的兆登櫻那家）—— 都只差尾巴兩個字。

     ⚠️ **皇家新園3 他寫「中港皇品建設」，而皇家新園2期是「中港皇家建設」** —— 皇家 vs 皇品，差一個字，
        同系列不同號卻是不同公司名。**照他寫的存、沒有自動併**（併錯就是把兩家說成一家），已回問。

     ⚠️ **御墅家8＝新而雅建設，但梧棲市區的御墅家19＝御墅家建設** —— 同系列兩家，照他給的存。
     ⚠️ **「森堡富第」這個案名看起來像被截斷**（全站另有森堡富第3），照他原文存，已回問。

     🔴 這批一樣沒有座標。 */
  { id: "changrui-mingriyao", name: "昌銳明日耀", builder: "昌銳建設", area: "清水市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "weilan-zhiyi-toutian", name: "蔚藍之邑透天區", builder: "金安建設", area: "清水市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "weilan-zhiyi-dalou", name: "蔚藍之邑大樓區", builder: "金安建設", area: "清水市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "qingshangqing", name: "清上青", builder: "好宅製所建築", area: "清水市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "renli-senguan", name: "仁里森觀", builder: "仁里建設", area: "清水市區", status: "completed", completion: "約 2016", sources: ["owner"] },
  { id: "tiandishang", name: "天地賞", builder: "新富筑建設", area: "清水市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  /* ⚠️ **2026-10-01 他說「移除清水時間之旅2」，這一案已刪**（原本：和旺建設／約 2019／清水市區，無座標）。
     🔵 **同名的「時間之旅華廈區」「時間之旅透天區」是另一案、建商是仁里建設，沒有被動到** ——
        看到清單裡有華廈區／透天區卻沒有「2」，那是他指定的，不是漏打。 */
  { id: "lvhuo-shiguang", name: "綠活蒔光", builder: "鋐遠建設", area: "清水市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "qingsongzuan", name: "清崧鑽", builder: "榮埕建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "yongshun-yafu-3", name: "勇順雅富3", builder: "勇順建設", area: "清水市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "xindouhui", name: "新都匯", builder: "新富銘建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "puyi-jiufu", name: "璞邑九賦", builder: "璞邑建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "pusen-yupinyuan", name: "璞森御品苑", builder: "璞森建設", area: "清水市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "hesheng-riguang-senhuo", name: "禾盛日光森活", builder: "禾盛建設", area: "清水市區", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "yuqing-fengge-2", name: "餘慶豐閣2", builder: "餘慶堂建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "honglihui", name: "鴻利匯", builder: "鴻利匯興業", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "shishang-qingquan", name: "石上清泉", builder: "鴻祥開發", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "senbaofu-7", name: "森堡富7", builder: "名璟建設", area: "清水市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "fuhuayuan-toutian", name: "馥花園透天區", builder: "新富筑建設", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "fuhuayuan-huaxia", name: "馥花園華廈區", builder: "新富筑建設", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "yicheng-pinyan", name: "億承品硯", builder: "億承建設", area: "清水市區", status: "completed", completion: "約 2015", sources: ["owner"] },
  { id: "shangrui-shoufu", name: "上睿首馥", builder: "上睿建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "zhenfuyu", name: "臻富御", builder: "三鼎豐建設", area: "清水市區", status: "completed", completion: "約 2015", sources: ["owner"] },
  { id: "weixiao-shanghao", name: "微笑上好", builder: "國泉建設", area: "清水市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "liuyi-wodejia-2", name: "六億我的家2", builder: "六億建設", area: "清水市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "huangjia-xinyuan-3", name: "皇家新園3", builder: "中港皇品建設", area: "清水市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "jiamei-bilu-2", name: "佳美碧綠2", builder: "佳美建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "qiqi-yueshe-9", name: "啓碁悅舍9", builder: "啓碁建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "lisheng-shouxi", name: "勵盛首璽", builder: "勵盛營造開發", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "jinan-yongyi", name: "金安詠邑", builder: "金安建設", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "jiali-winner", name: "嘉麗Winner", builder: "嘉麗建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "lidong-fuyuandi", name: "立東富園邸", builder: "祖寶建設", area: "清水市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "zhifu-haohao-toutian", name: "致富好好透天區", builder: "德邑建設", area: "清水市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "zhifu-haohao-dalou", name: "致富好好大樓區", builder: "德邑建設", area: "清水市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "zhifu-haoyue", name: "致富好悅", builder: "德邑建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "jipin-shu", name: "集品墅", builder: "金永騏建設", area: "清水市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "wuxiu-yipin", name: "武秀一品", builder: "育堂建設", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "wuxiu-yipin-2", name: "武秀一品2", builder: "育堂建設", area: "清水市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "fuanju", name: "富安居", builder: "建利建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "wuquan-zhenzuan", name: "五權真鑽", builder: "廣潤欣開發建設", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "jiuchao-diancang", name: "玖晁典藏", builder: "玖晁建設", area: "清水市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "sanheyuan-muguang", name: "三和圓沐光", builder: "三和圓建設", area: "清水市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "xiangyi-zhenpin-9", name: "祥邑臻品9", builder: "真誼建設", area: "清水市區", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "senbaofu-di", name: "森堡富第", builder: "名璟建設", area: "清水市區", status: "completed", completion: "約 2017", sources: ["owner"] },
  { id: "yushu-dengfeng", name: "御墅登峰", builder: "新而雅建設", area: "清水市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "yongzhu-zhencheng", name: "永築臻澄", builder: "永築建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "jinbang-cangfu", name: "金邦藏富", builder: "金邦建設", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "fuyu-shiguang", name: "富宇蒔光", builder: "富宇建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "shijian-zhilv-huaxia", name: "時間之旅華廈區", builder: "仁里建設", area: "清水市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "shijian-zhilv-toutian", name: "時間之旅透天區", builder: "仁里建設", area: "清水市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "yushujia-8", name: "御墅家8", builder: "新而雅建設", area: "清水市區", status: "completed", completion: "約 2016", sources: ["owner"] },
  { id: "ruixin-junpin", name: "瑞鑫君品", builder: "瑞鑫建設", area: "清水市區", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "shangrui-aiyue", name: "上睿愛閱", builder: "上睿建設", area: "清水市區", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "fengsheng-fuhua-2", name: "豐陞馥華2", builder: "豐陞建設", area: "清水市區", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "siji-feng", name: "四季豐", builder: "振昇建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "weixiao-zhenmei", name: "微笑臻美", builder: "國泉建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "jiuwang-dibao-5", name: "久旺帝堡5", builder: "久旺建設", area: "清水市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "zhaodeng-shiguangxu", name: "兆登拾光序", builder: "兆登建設體系", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "deyu-shidai-chuanjia", name: "德育世代傳家", builder: "德育建設", area: "清水市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "lidong-gongyuanyuan", name: "立東公園院", builder: "祖寶建設", area: "清水市區", status: "completed", completion: "約 2023", sources: ["owner"] },

  /* ─────────── 清水市區第三批 9 案（2026-09-17 深夜）───────────
     🔵 **「德川家康透天區／大樓區」照前例拆成兩筆**（同一組建商與屋齡）。
     🔵 **陽明果貿新城A區／BC區、和平新城的建商是「國防部」** —— 那是眷改宅，他明講的；
        同文化國宅＝台灣省政府住宅及都市發展局那次，**公部門的名字要他給才填，不准自己猜**。
     ⚠️ 他這批又寫了一次「大美清泉（大樂建設5年）」，跟第一批完全一樣 —— **沒有重複建立**。
     ⚠️ 「勝邦開發」對齊成既有的「勝邦開發建設」（梧棲市區的勝邦綠邑6）。
     🔵 仁愛易境（昱壬建設）跟既有的仁愛易墅（檸檬樹建設）是兩案兩家，不要合併。 */
  { id: "senbaofu-11", name: "森堡富11", builder: "華庭建設", area: "清水市區", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "renai-yijing", name: "仁愛易境", builder: "昱壬建設", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "zhangqing-yanyuan", name: "彰慶晏苑", builder: "彰慶建設", area: "清水市區", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "yangming-guomao-a", name: "陽明果貿新城A區", builder: "國防部", area: "清水市區", status: "completed", completion: "約 2005", sources: ["owner"] },
  { id: "yangming-guomao-bc", name: "陽明果貿新城BC區", builder: "國防部", area: "清水市區", status: "completed", completion: "約 2006", sources: ["owner"] },
  { id: "shengbang-lvyi-3", name: "勝邦綠邑3", builder: "勝邦開發建設", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "dechuan-jiakang-toutian", name: "德川家康透天區", builder: "興峰建設", area: "清水市區", status: "completed", completion: "約 1999", sources: ["owner"] },
  { id: "dechuan-jiakang-dalou", name: "德川家康大樓區", builder: "興峰建設", area: "清水市區", status: "completed", completion: "約 1999", sources: ["owner"] },
  { id: "heping-xincheng", name: "和平新城", builder: "國防部", area: "清水市區", status: "completed", completion: "約 2008", sources: ["owner"] },

  /* ─────────── 2026-09-18 他補的 2 案 ───────────
     ⚠️ **同一則訊息他還寫了勝邦綠邑3、德川家康透天區／大樓區、和平新城** ——
        那 4 案 9/17 深夜就建好了，建商與屋齡跟他這次寫的逐字相同（勝邦開發建設／興峰建設／國防部，
        約 2021／約 1999／約 2008），**所以沒有重複建立、也沒有覆蓋**。
     ⚠️ **御墅青安**：他寫「梧棲區補」，不是他慣用的「梧棲市區補」。梧棲區底下有兩塊
        （梧棲市區 ＋ 梧棲重劃區），**先放梧棲市區**（他前 11 批都是這塊；重劃區是 23 案的固定名單、沒有這案）。
        他在 /map?fix=1 點座標時 v4 會拿圖釘比對梧棲市區色塊，落在別塊就會叫出來。
     ⚠️ **案名存「御墅青安」，沒有把「建案」兩個字吃進案名** —— 全站 659 案沒有任何一案的名字含「建案」，
        讀成「御墅青安　建案（新而雅建設　新成屋）」才通。若真的叫「御墅青安建案」再改。
     🔵 御墅系列兩家建商：清水市區的御墅登峰／御墅家8＝新而雅建設，梧棲市區的御墅天地／御墅家19＝御墅家建設。
        這案他指定新而雅建設，**照他給的存，不照案名或所在區猜**。 */
  { id: "yushu-qingan", name: "御墅青安", builder: "新而雅建設", area: "梧棲市區", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "zhifu-zhongqing", name: "致富中清", builder: "僑邑建設", area: "清水市區", status: "completed", completion: "約 2017", sources: ["owner"] },

  /* ═══════════ 龍井 106 案（2026-09-19）═══════════
     車站商圈 57、中央路商圈 27、田中商圈 17、龍井區 2、梧棲市區 3。**全部還沒有座標。**

     ⚠️ 他訊息裡自己重複貼的三筆已去重、只建一次：欣興莎田、新觀6、臻里仁8。
     ⚠️ 皇家尊龍公寓他寫了兩次，一次「虹翔建設」一次「皇家尊龍公寓」——
        後者是案名被貼進建商欄，**取虹翔建設**。

     🔴 **三處照他的原文補字，他沒點頭之前都算待確認：**
        ① 「御墅家18而雅建設7年)」→ 建商補成**新而雅建設**（左括號連同「新」一起漏掉）。
        ② 「懋富貴莊園7」→ 案名補成**頡懋富貴莊園7**（同一批車站商圈那邊是「頡懋富貴莊園3」）。
        ③ 「港灣築詩透天區/築詩華廈區」→ 第二半補成**港灣築詩華廈區**
           （照蔚藍之邑、馥花園、致富好好那幾組拆案通則，兩半都帶完整案名）。

     🔵 **建商拼法對齊了 6 家**（只差後綴，照 learning_builder_name_alignment 的通則）：
        富騰建設→富騰建設體系、裕國冷凍冷藏→裕國冷凍冷藏企業、大樁建設→大樁建設體系、
        萬基建設→萬基建設體系、茂洋建設→茂洋建設體系、私人建→私人建設。
     🔴 **沒有對齊、刻意留成兩家的**（換了字不是換後綴，照通則要他點頭）：
        ・**御璽建設**（御璽親家、御璽國寶）vs **國璽建設**（御璽京華、璽吉祥）——
          御璽京華這個案名配國璽建設是他親手寫的，不是我打錯。
        ・**頡懋建設**（臻里仁6/7/8、頡懋富貴莊園）vs **鉅懋建設**（臻里仁3期A/B、5、築里仁、里仁匯）——
          同一個「臻里仁」系列跨兩家，也是他寫的。
        ・**萬懋建設**（萬基竹泉）vs **萬基建設體系**（萬基駅宿）—— 案名是萬基、建商是萬懋。
        ・**豪隆建設**（金牌2）vs **樺陽建設**（豪隆王朝）—— 案名是豪隆、建商是樺陽。
     🔵 創造力營造（御墅豐禾／傳家／富樂）是營造不是建設，照他寫的存。
     ✅ **2026-10-15 他拍板「富宇地產都改富宇建設」**——富宇綻原本的建商「富宇地產」已改成「富宇建設」，
        跟富宇大悦／富宇大琚／富宇時光／富宇中央公園同一家，上面「沒有對齊」那條不再適用這一組。 */
  { id: "futeng-yang-house", name: "富騰漾HOUSE", builder: "富騰建設體系", area: "龍井車站", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "tianzhuang-wuyu", name: "田庄吾寓", builder: "田庄地產開發", area: "龍井車站", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "yuxi-qinjia", name: "御璽親家", builder: "御璽建設", area: "龍井車站", status: "completed", completion: "約 1995", sources: ["owner"] },
  { id: "zhonggang-dazhen", name: "中港大鎮", builder: "玉青建設", area: "龍井車站", status: "completed", completion: "約 1995", sources: ["owner"] },
  { id: "yuxi-jinghua", name: "御璽京華", builder: "國璽建設", area: "龍井車站", status: "completed", completion: "約 1995", sources: ["owner"] },
  { id: "yuxi-guobao", name: "御璽國寶", builder: "御璽建設", area: "龍井車站", status: "completed", completion: "約 1995", sources: ["owner"] },
  { id: "yuguo-fengsheng", name: "裕國豐盛", builder: "裕國冷凍冷藏企業", area: "龍井車站", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "yuguo-jingshangcun", name: "裕國井上邨", builder: "裕國冷凍冷藏企業", area: "龍井車站", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "shengyou-xinchao", name: "昇祐薪巢", builder: "昇祐建設", area: "龍井車站", status: "completed", completion: "約 2012", sources: ["owner"] },
  { id: "mingmen-xiangyuan", name: "名門鄉園", builder: "加達建設", area: "龍井車站", status: "completed", completion: "約 1996", sources: ["owner"] },
  { id: "chengfeng-fuxu", name: "鋮豐富穥", builder: "鋮豐建設", area: "龍井車站", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "xuanyi-puyu", name: "宣邑璞玉", builder: "宣邑建設", area: "龍井車站", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "dazhuang-yongrong", name: "大樁雍容", builder: "大樁建設體系", area: "龍井車站", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "fenghe-niannian", name: "豐禾年年", builder: "睿鍇建設", area: "龍井車站", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "wanshida-guanghe-fenghe", name: "萬仕達光禾-豐禾區", builder: "萬仕達建設", area: "龍井車站", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "wanshida-guanghe-chenguang", name: "萬仕達光禾-晨光區", builder: "萬仕達建設", area: "龍井車站", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "kunyou-heqian-2", name: "坤祐和謙2", builder: "坤祐建設", area: "龍井車站", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "lirenhui", name: "里仁匯", builder: "鉅懋建設", area: "龍井車站", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "wanji-zhuquan", name: "萬基竹泉", builder: "萬懋建設", area: "龍井車站", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "ruikai-fuzhu", name: "睿鍇馥築", builder: "睿鍇建設", area: "龍井車站", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "zhanfeng-zhenpinshu", name: "展豐臻品墅", builder: "展豐建設", area: "龍井車站", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "xinxing-shatian", name: "欣興莎田", builder: "欣興開發建設", area: "龍井車站", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "yawan-zhuquan", name: "亞灣築泉", builder: "亞灣建設", area: "龍井車站", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "shisui-niannian", name: "拾穗年年", builder: "睿鍇建設", area: "龍井車站", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "wanji-yisu", name: "萬基駅宿", builder: "萬基建設體系", area: "龍井車站", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "xiongtu-xu-uno", name: "熊圖敘uno", builder: "熊圖建設", area: "龍井車站", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "fuyu-zhan", name: "富宇綻", builder: "富宇地產", area: "龍井車站", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "wojia-e", name: "我家e", builder: "興昇霖開發建設", area: "龍井車站", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "longquan-shanzhuang", name: "龍泉山莊", builder: "橙霖建設", area: "龍井車站", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "zhuliren-2-toutian", name: "築里仁2透天區", builder: "鉅懋建設", area: "龍井車站", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "deguang-dazhi", name: "德光大智", builder: "德光建設", area: "龍井車站", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "zhuliren-huaxia", name: "築里仁華廈區", builder: "鉅懋建設", area: "龍井車站", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "zhuliren-toutian", name: "築里仁透天區", builder: "鉅懋建設", area: "龍井車站", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "renli-shiqing", name: "仁里時晴", builder: "和旺建設", area: "龍井車站", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "maoyang-fuyu", name: "茂洋馥域", builder: "茂洋建設體系", area: "龍井車站", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "xi-jixiang", name: "璽吉祥", builder: "國璽建設", area: "龍井車站", status: "completed", completion: "約 1996", sources: ["owner"] },
  { id: "xinguan-xiangrui", name: "新觀祥瑞", builder: "新喬霖建設", area: "龍井車站", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "shengyou-dna", name: "昇祐DNA", builder: "昇祐建設", area: "龍井車站", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "jinpai-2", name: "金牌2", builder: "豪隆建設", area: "龍井車站", status: "completed", completion: "約 1998", sources: ["owner"] },
  { id: "gangwan-zhushi-toutian", name: "港灣築詩透天區", builder: "港灣建設", area: "龍井車站", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "gangwan-zhushi-huaxia", name: "港灣築詩華廈區", builder: "港灣建設", area: "龍井車站", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "longjing-yilufa", name: "龍井一路發", builder: "三本久建設", area: "龍井車站", status: "completed", completion: "約 1997", sources: ["owner"] },
  { id: "yushu-dajie", name: "御墅大街", builder: "御墅家建設", area: "龍井車站", status: "completed", completion: "約 2021", sources: ["owner"] },
  /* ⚠️ **2026-10-01 他說「樁園2改攏井區大樁園2/2 年/大樁建設」** —— 讀成「改【龍井區】【大樁園2】」：
     ① 「攏井區」是「龍井區」的錯字（攏／龍），而且**案名不可能叫「攏井區大樁園2」**（全站沒有案名帶行政區前綴的）；
     ② **同一則訊息他給的座標證實了這個讀法** —— 24.18836,120.54344 離龍井車站商圈邊界 146 公尺、
        而且不在任何色塊內，正好符合「龍井區」這個收容區（在龍井區、不在三塊商圈裡）的定義。
     🔵 建商「大樁建設體系」與屋齡 2 年（＝約 2024）跟現存逐字相同，他只是重寫了一次，沒有改動
        （他寫「大樁建設」，照通則對齊成既有的「大樁建設體系」，同鹿寮萬家福的大樁謙隱園）。
     🔵 搬過來之後「龍井區」有 2 案（井上大院、大樁園2）。**仍然刻意不給它 PIN_GROUPS** ——
        兩案相距約 700 公尺、而且這一區本來就是「散在三塊商圈之外」的集合，取重心沒有意義。 */
  { id: "zhuangyuan-2", name: "大樁園2", builder: "大樁建設體系", area: "龍井", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "juheng-guangyuhui-toutian", name: "聚恆光語繪透天區", builder: "聚恆建設", area: "龍井車站", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "juheng-guangyuhui-huaxia", name: "聚恆光語繪華廈區", builder: "聚恆建設", area: "龍井車站", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "haolong-wangchao", name: "豪隆王朝", builder: "樺陽建設", area: "龍井車站", status: "completed", completion: "約 1996", sources: ["owner"] },
  /* ⚠️ **2026-10-01 他說「國境改兆國境」，案名已改、id 刻意沒動**（`guojing`）——
     id 只是內部 key，改它會讓同一天他給的那筆座標對不上、也會讓舊的對照全部要重來。
     🔵 建商仍是**兆奕建設**（他同一行重寫了一次）。⚠️ 案名是「**兆國**境」但建商是「**兆奕**」，
        而且站上另有一家「兆國建設」（沙田A+家透天區／華廈區）—— **這兩家不要合併**，是他親手寫的。 */
  { id: "guojing", name: "兆國境", builder: "兆奕建設", area: "龍井車站", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "xinyi-zhixin-huaxia", name: "新邑知薪華廈區", builder: "新邑建設", area: "龍井車站", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "xinyi-zhixin-toutian", name: "新邑知薪透天區", builder: "新邑建設", area: "龍井車站", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "fengrong-zhuangyuan-12", name: "豐榮莊園12", builder: "泉豐建設", area: "龍井車站", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "hongyu-zhushilu-1-toutian", name: "竤宇竹師路一段透天", builder: "竤宇建設", area: "龍井車站", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "shatian-aplus-toutian", name: "沙田A+家透天區", builder: "兆國建設", area: "龍井車站", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "shatian-aplus-huaxia", name: "沙田A+家華廈區", builder: "兆國建設", area: "龍井車站", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "fengrong-zhuangyuan-13", name: "豐榮莊園13", builder: "泉豐建設", area: "龍井車站", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "xiemao-fugui-zhuangyuan-3", name: "頡懋富貴莊園3", builder: "頡懋建設", area: "龍井車站", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "yatai-diyi-jiayuan", name: "亞太第一家園", builder: "萬家吉建設", area: "龍井車站", status: "completed", completion: "約 1999", sources: ["owner"] },
  { id: "jingshang-dayuan", name: "井上大院", builder: "御程建設", area: "龍井", status: "completed", completion: "約 2022", sources: ["owner"] },
  /* ⚠️ **2026-10-01 從「龍井區」改成「龍井車站」** —— 9/19 他把這案列在「龍井區」那段（＝不在三塊商圈裡的收容區），
     10/1 又以「龍井車站補」重貼了一次、建商與銷售階段都相同，**所以是改區不是新案**。
     🔵 搬走之後「龍井區」只剩井上大院 1 案，膠囊照舊不會生（MIN_CLUSTER=2），本來就刻意沒給它 PIN_GROUPS。 */
  { id: "shengjia-jingyi", name: "昇佳景邑", builder: "昇佳建設", area: "龍井車站", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "yushu-fenghe", name: "御墅豐禾", builder: "創造力營造", area: "龍井田中", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "zhenshangmei", name: "臻上美", builder: "日勝建設", area: "龍井田中", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "qingnianshi", name: "青年市", builder: "凱強建設", area: "龍井田中", status: "completed", completion: "約 1999", sources: ["owner"] },
  { id: "yushu-aijia", name: "御墅愛家", builder: "御墅家建設", area: "龍井田中", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "pinyan-2", name: "品硯2", builder: "漢生建設", area: "龍井田中", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "xingfu-yushu", name: "幸福御墅", builder: "新而雅建設", area: "龍井田中", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "fugui-longtian", name: "富貴龍田", builder: "萬豪國際開發", area: "龍井田中", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "yushujia-18", name: "御墅家18", builder: "新而雅建設", area: "龍井田中", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "jinlong-tianxia", name: "金龍天下", builder: "三統建設", area: "龍井田中", status: "completed", completion: "約 1994", sources: ["owner"] },
  { id: "yushujia-21", name: "御墅家21", builder: "御墅家建設", area: "龍井田中", status: "completed", completion: "約 2005", sources: ["owner"] },
  { id: "yushu-chuanjia", name: "御墅傳家", builder: "創造力營造", area: "龍井田中", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "yushu-fule", name: "御墅富樂", builder: "創造力營造", area: "龍井田中", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "dafude-jule", name: "大富得居樂", builder: "大富得建設", area: "龍井田中", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "xiemao-fugui-zhuangyuan-7", name: "頡懋富貴莊園7", builder: "頡懋建設", area: "龍井田中", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "xinguan-6", name: "新觀6", builder: "新喬霖建設", area: "龍井田中", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "wushiliu-yan", name: "五十六硯", builder: "大炁建設", area: "龍井田中", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "fuyuan-yipin-7", name: "富園一品7", builder: "霖輝建設", area: "龍井田中", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "shengbang-lvyi-7", name: "勝邦綠邑7", builder: "勝邦開發建設", area: "龍井中央路", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "zhenliren-8", name: "臻里仁8", builder: "頡懋建設", area: "龍井中央路", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "zhenliren-6", name: "臻里仁6", builder: "頡懋建設", area: "龍井中央路", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "zhenliren-7", name: "臻里仁7", builder: "頡懋建設", area: "龍井中央路", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "gaofeng-lingxiu-7a", name: "高峰領袖7期A", builder: "金軒建設", area: "龍井中央路", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "gaofeng-lingxiu-7b", name: "高峰領袖7期B", builder: "金軒建設", area: "龍井中央路", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "hanyu-gongyuan", name: "漢宇公園", builder: "漢宇建設", area: "龍井中央路", status: "completed", completion: "約 1996", sources: ["owner"] },
  { id: "yushu-jinzuan", name: "御墅津鑽", builder: "御墅家建設", area: "龍井中央路", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "longjin-xueyuan", name: "龍津學苑", builder: "翔偉開發建設", area: "龍井中央路", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "zhenliren-5", name: "臻里仁5", builder: "鉅懋建設", area: "龍井中央路", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "zhenliren-3b", name: "臻里仁3期B", builder: "鉅懋建設", area: "龍井中央路", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "zhenliren-3a", name: "臻里仁3期A", builder: "鉅懋建設", area: "龍井中央路", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "huangjia-zunlong", name: "皇家尊龍公寓", builder: "虹翔建設", area: "龍井中央路", status: "completed", completion: "約 1996", sources: ["owner"] },
  { id: "hongquan-in-zhongyang", name: "宏泉IN中央", builder: "宏泉建設", area: "龍井中央路", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "chenyou-chengyuan-a", name: "晨右埕院A", builder: "晨右建設", area: "龍井中央路", status: "completed", completion: "約 2015", sources: ["owner"] },
  { id: "chenyou-chengyuan-b", name: "晨右埕院B", builder: "晨右建設", area: "龍井中央路", status: "completed", completion: "約 2015", sources: ["owner"] },
  { id: "gangwan-senqing", name: "港灣森晴", builder: "港灣建設", area: "龍井中央路", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "jixiang-mingmen", name: "吉鄉名門", builder: "吉鄉建設", area: "龍井中央路", status: "completed", completion: "約 1994", sources: ["owner"] },
  { id: "jingshang-sen", name: "井上森", builder: "金仁美建設", area: "龍井中央路", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "longhai-bieshu", name: "龍海別墅", builder: "私人建設", area: "龍井中央路", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "chenyou-heyuan", name: "晨右禾院", builder: "晨右建設", area: "龍井中央路", status: "completed", completion: "約 2017", sources: ["owner"] },
  { id: "zhu-zhenxin", name: "築真心", builder: "真心建設", area: "龍井中央路", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "xinguan-xu", name: "新觀序", builder: "杬宸建設", area: "龍井中央路", status: "newly", completion: "新成屋", sources: ["owner"] },
  { id: "fengfu-daxu", name: "豐富大旭", builder: "豐富興業", area: "龍井中央路", status: "newly", completion: "約 2025", sources: ["owner"] },
  /* ⚠️ **2026-10-01 他說「霖大院改橙霖大院」，案名已改、id 刻意沒動**（`lin-dayuan`）——
     同「國境→兆國境」的做法：id 只是內部 key，改它會讓同一批給的座標對不上。
     🔵 建商「橙霖建設」與屋齡 6 年（＝約 2020）**跟現存逐字相同**，他只是重寫了一次，沒有改動。
     🔵 同一家橙霖建設在龍井車站還有「龍泉山莊」。 */
  { id: "lin-dayuan", name: "橙霖大院", builder: "橙霖建設", area: "龍井中央路", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "guangyu-shu", name: "光語墅", builder: "聚恆建設", area: "龍井中央路", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "bojin-fu", name: "鉑金府", builder: "勇聚建設", area: "龍井中央路", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "lvyuan-zhenpin-9", name: "綠園臻品9", builder: "晟翊建設", area: "梧棲市區", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "lvyuan-zhenpin-8", name: "綠園臻品8", builder: "晟翊建設", area: "梧棲市區", status: "completed", completion: "約 2021", sources: ["owner"] },
  { id: "yushu-dajing", name: "御墅大境", builder: "新而雅建設", area: "梧棲市區", status: "newly", completion: "約 2024", sources: ["owner"] },

  /* ── 2026-09-29 清水市區補 1 案 ──
     ⚠️ 同一則訊息他還寫了「榮耀之星/7年/立坤建築」—— **跟現存的逐字相同**（立坤建築、約 2019），
        沒有重複建立、也沒有覆蓋。
     🔴 **「微風一品3」是新案，不是拿來補「微風一品2」的建商** —— 待確認名單上的是微風一品2，
        但他寫的屋齡 5 年（約 2021）跟微風一品2 的約 2017 差四年，**當成同一案去覆蓋會改到事實**。
        **微風一品2 的建商仍然是待確認。** 若他其實是要補微風一品2，再改。
     ✅ **2026-10-15 他親自逐筆確認清水市區 8 案建商時，把微風一品2 也填成「振昇建設」**——
        跟微風一品3 同建商、不是誤植，是他本人分開點頭的兩案剛好同一家公司蓋的。上面的警告就此解除。 */
  { id: "weifeng-yipin-3", name: "微風一品3", builder: "振昇建設", area: "清水市區", status: "completed", completion: "約 2021", sources: ["owner"] },

  /* ── 2026-10-01 龍井車站商圈補 4 案（兩組拆案）──
     🔵 **「綠活薆蒔光」跟清水市區既有的「綠活蒔光」不是同一案** —— 中間多一個「薆」字，
        建商也不同（這組是大居建設，清水那案是鋐遠建設），**不要合併、不要當錯字改掉**。
        大居建設本來就同時有「綠活」系列（綠活HOUSE、綠活CASA）與「蒔光」系列（蒔光FIKA），
        案名把兩個系列合起來是合理的。
     🔵 采庭建設是新進建商，核心字沒撞到任何既有公司。 */
  { id: "money-manni-2-huaxia", name: "MONEY曼尼2華廈區", builder: "采庭建設", area: "龍井車站", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "money-manni-2-toutian", name: "MONEY曼尼2透天區", builder: "采庭建設", area: "龍井車站", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "lvhuo-ai-shiguang-toutian", name: "綠活薆蒔光透天區", builder: "大居建設", area: "龍井車站", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "lvhuo-ai-shiguang-huaxia", name: "綠活薆蒔光華廈區", builder: "大居建設", area: "龍井車站", status: "newly", completion: "約 2024", sources: ["owner"] },

  /* ── 2026-10-01 龍井田中商圈補 11 案 ──
     ✅ **同一批他還寫了「頡懋富貴莊園7/頡懋建設/預售」—— 跟現存的逐字相同，沒有重複建立。**
        🔵 那一筆是 2026-09-19 他打成「懋富貴莊園7」、我補上「頡」字存進來的，**這次等於他確認了那個補字**。
     🔵 **「富貴莊園」這個系列跨兩家建商，是他寫的，不要合併**：
        頡懋建設 → 頡懋富貴莊園（無編號）、2、3（在龍井車站）、5、7；
        鉅懋建設 → 鉅懋富貴莊園6。**連案名前兩個字都跟著建商換**（頡／鉅），所以不是打錯字。
        同樣的兩家也分掉了「臻里仁」系列（6/7/8 是頡懋，3期A/B、5 是鉅懋）。
     🔵 璞樹閭2 沒有「璞樹閭」（無 2）那一案 —— 站上目前只有這個 2，跟微風一品3 同樣情況。
     🔵 祥璽建設、嘉鑫開發建設是新進建商，核心字沒撞到任何既有公司。 */
  { id: "liuxingyu-2020", name: "2020流星雨", builder: "萬懋建設", area: "龍井田中", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "huayu-dayuan", name: "華育大院", builder: "華育建設", area: "龍井田中", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "yushu-lehuo", name: "御墅樂活", builder: "御墅家建設", area: "龍井田中", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "xiemao-fugui-zhuangyuan", name: "頡懋富貴莊園", builder: "頡懋建設", area: "龍井田中", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "xiemao-fugui-zhuangyuan-2", name: "頡懋富貴莊園2", builder: "頡懋建設", area: "龍井田中", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "jumao-fugui-zhuangyuan-6", name: "鉅懋富貴莊園6", builder: "鉅懋建設", area: "龍井田中", status: "completed", completion: "約 2023", sources: ["owner"] },
  { id: "xiemao-fugui-zhuangyuan-5", name: "頡懋富貴莊園5", builder: "頡懋建設", area: "龍井田中", status: "completed", completion: "約 2022", sources: ["owner"] },
  { id: "qizhi-huayuan", name: "砌植花園", builder: "祥璽建設", area: "龍井田中", status: "newly", completion: "約 2025", sources: ["owner"] },
  { id: "longxin-dayue", name: "龍鑫大悅", builder: "嘉鑫開發建設", area: "龍井田中", status: "newly", completion: "約 2024", sources: ["owner"] },
  { id: "yushujia-zhule", name: "御墅家築樂", builder: "御墅家建設", area: "龍井田中", status: "completed", completion: "約 2020", sources: ["owner"] },
  { id: "pushulv-2", name: "璞樹閭2", builder: "鉅懋建設", area: "龍井田中", status: "completed", completion: "約 2023", sources: ["owner"] },

  /* ── 2026-10-01 龍井中央路商圈補 4 案 ──
     🔴 **「築真心2」的建商是臻欣建設，跟「築真心」的真心建設不是同一家** —— 不是後綴差異、是換了字，
        照通則**不對齊、不合併**。兩案都在龍井中央路，案名只差一個「2」，清單上會並排、但建商欄不同，
        那是他給的，不是漏統一。
     🔵 **臻里仁 2 期跟著頡懋建設**，整個系列的分法到這裡是：
        頡懋建設 → 2期A、2期B、6、7、8；鉅懋建設 → 3期A、3期B、5。
        連「里仁」系列的其他案也照同一家分（鉅懋：里仁匯、築里仁透天區／華廈區／2透天區）。
     🔵 御墅首璽（新而雅建設）跟清水市區的「勵盛首璽」（勵盛建設）是兩案兩家，不要合併。 */
  { id: "yushu-shouxi", name: "御墅首璽", builder: "新而雅建設", area: "龍井中央路", status: "completed", completion: "約 2019", sources: ["owner"] },
  { id: "zhu-zhenxin-2", name: "築真心2", builder: "臻欣建設", area: "龍井中央路", status: "presale", completion: "預售中", sources: ["owner"] },
  { id: "zhenliren-2a", name: "臻里仁2期A", builder: "頡懋建設", area: "龍井中央路", status: "completed", completion: "約 2018", sources: ["owner"] },
  { id: "zhenliren-2b", name: "臻里仁2期B", builder: "頡懋建設", area: "龍井中央路", status: "completed", completion: "約 2018", sources: ["owner"] },
];

/* ─────────────── 座標 ─────────────── */

/**
 * 建案在地圖上的位置。
 *
 * 刻意跟建案資料分開放：位置是「會被修正」的東西，改這裡不用碰上面那一大包。
 *
 * `precision` 是誠實標記，畫面上會反映：
 *   "exact"  —— 有門牌或巷弄，位置可信（巷很短，誤差通常在一個街廓內）
 *   "street" —— 只知道在哪條路，座標取那條路的中點，**可能差到一兩個街廓**
 *
 * 座標來源：OpenStreetMap 的路網資料（Overpass API 查 24.254–24.276N, 120.529–120.550E）。
 * OSM 在台灣**沒有門牌級資料**，所以沒辦法用地址直接轉座標，只能用路段／巷弄定位。
 *
 * ⚠️ 要校正：打開 `/map?fix=1`，在地圖上點正確位置，畫面會給你一行可以貼回這裡的程式碼。
 *    你比任何資料庫都清楚這些樓在哪，點一遍就是最準的版本。
 */
export type Coord = { lat: number; lng: number; precision: "exact" | "street" };

export const COORDS: Record<string, Coord> = {
  /* ── 系統擁有者本人用 /map?fix=1 在地圖上點的（2026-08-23）──
     這是最可信的一批。他是在地房仲，每一棟都親眼看過。
     覆蓋掉我先前用路網推的位置時，落差最大到 270 公尺（遠雄之星2），
     印證了「只查到路名」那種座標真的會差一兩個街廓。 */
  "farglory-star2": { lat: 24.26866, lng: 120.53918, precision: "exact" },
  "lianyue-ju": { lat: 24.26959, lng: 120.53942, precision: "exact" },
  "xiehe-fengjing": { lat: 24.26852, lng: 120.54107, precision: "exact" },
  "xiehe-fengfu": { lat: 24.26867, lng: 120.54062, precision: "exact" },
  "lianyue-fu": { lat: 24.26704, lng: 120.5411, precision: "exact" },
  "shengmei-xinhengbin": { lat: 24.26725, lng: 120.54305, precision: "exact" },
  "hezhu-jingtianxia": { lat: 24.26861, lng: 120.54179, precision: "exact" },
  "sakura-shizhenzhiying": { lat: 24.26604, lng: 120.5425, precision: "exact" },
  "farglory-star7": { lat: 24.26633, lng: 120.54178, precision: "exact" },
  "jiatai-zhuoyue": { lat: 24.26265, lng: 120.54106, precision: "exact" },
  "lianhong-boyue": { lat: 24.26209, lng: 120.54037, precision: "exact" },
  "shengxing-fengjing": { lat: 24.2626, lng: 120.53901, precision: "exact" },
  "jiafu-bosishi": { lat: 24.26045, lng: 120.53844, precision: "exact" },
  "jujia-xinshidai": { lat: 24.2622, lng: 120.5327, precision: "exact" },
  "hezhu-haohaowo": { lat: 24.26239, lng: 120.53193, precision: "exact" },
  "jiahong-leyi": { lat: 24.26141, lng: 120.53354, precision: "exact" },
  "jiahong-lewan": { lat: 24.26144, lng: 120.53477, precision: "exact" },
  "jiahong-xinyi": { lat: 24.26192, lng: 120.53543, precision: "exact" },
  "anmei-xue": { lat: 24.26222, lng: 120.53502, precision: "exact" },

  // 第二批（同樣是本人親手標的）
  "lianyue-xin": { lat: 24.26474, lng: 120.53231, precision: "exact" },
  "lianyue-zhen": { lat: 24.26573, lng: 120.53065, precision: "exact" },
  "farglory-xingfucheng": { lat: 24.26539, lng: 120.53495, precision: "exact" },
  "farglory-star1": { lat: 24.26896, lng: 120.53832, precision: "exact" },
  "farglory-star5": { lat: 24.26947, lng: 120.53694, precision: "exact" },
  "farglory-star6": { lat: 24.2685, lng: 120.53685, precision: "exact" },
  "farglory-star8": { lat: 24.2676, lng: 120.53645, precision: "exact" },
  "farglory-xingcheng": { lat: 24.26665, lng: 120.53866, precision: "exact" },
  "chunhong-mingri": { lat: 24.27019, lng: 120.53734, precision: "exact" },
  "jiazan-dahe": { lat: 24.26073, lng: 120.53529, precision: "exact" },
  "yixiang-youleshi": { lat: 24.2702, lng: 120.53329, precision: "exact" },
  "yixiang-youyishi": { lat: 24.2699, lng: 120.53225, precision: "exact" },
  "zhonggang-yunding3": { lat: 24.26878, lng: 120.53261, precision: "exact" },
  "changhong-tianlai": { lat: 24.26843, lng: 120.53348, precision: "exact" },
  "changhong-tianyun": { lat: 24.26907, lng: 120.53449, precision: "exact" },
  "changhong-tianqing": { lat: 24.26539, lng: 120.53136, precision: "exact" },
  "xiesheng-gangxin": { lat: 24.26319, lng: 120.53227, precision: "exact" },
  "jiahong-qingwan": { lat: 24.26902, lng: 120.53392, precision: "exact" },
  "zhonggang-yunding1": { lat: 24.26408, lng: 120.53372, precision: "exact" },
  "farglory-star3": { lat: 24.26696, lng: 120.54219, precision: "exact" },

  /* ── 沙鹿車站商圈（系統擁有者本人用 /map?fix=1 點的，2026-08-27）──
     28 案先標了這 11 案，其餘 17 案還沒標，那些在地圖上不會有圖釘。

     ⚠️ 逐筆用「點在多邊形內」驗過，**11 筆全部落在沙鹿火車站商圈色塊裡面**，
        包含總表上行政區寫梧棲區的沅臻城市與佳瑞京湛。
        （先前預期梧棲那幾案會落在色塊外，實測不成立，不要照那個假設去判斷。） */
  "yuanzhen-chengshi": { lat: 24.23706, lng: 120.55065, precision: "exact" },
  "jiarui-jingzhan": { lat: 24.2385, lng: 120.55116, precision: "exact" },
  "shengli-jiaoxiangqu": { lat: 24.23631, lng: 120.55488, precision: "exact" },
  "shengxing-xingzhan": { lat: 24.23556, lng: 120.55388, precision: "exact" },
  "deguang-hui": { lat: 24.23327, lng: 120.55199, precision: "exact" },
  "deguang-ju": { lat: 24.23289, lng: 120.55268, precision: "exact" },
  "fuyu-guangyu": { lat: 24.23607, lng: 120.55571, precision: "exact" },
  "dahua-luming": { lat: 24.23734, lng: 120.55585, precision: "exact" },
  "hezong-xiaoshidai5": { lat: 24.22795, lng: 120.55402, precision: "exact" },
  "hezong-xiaoshidai3": { lat: 24.22728, lng: 120.55398, precision: "exact" },
  "hezhu-t1": { lat: 24.23302, lng: 120.55478, precision: "exact" },

  /* ── 沙鹿第二批（系統擁有者本人標的，2026-08-27）──
     ⚠️ 這批 16 筆也全部落在沙鹿火車站商圈色塊裡面，含總表寫梧棲區的
        精銳錦、佳格聚晴山、德光一築、德光二城、悠助意境。
        **8 個梧棲區的案子已標 7 個，7 個全在色塊內** ——
        「行政區寫梧棲＝會落在沙鹿色塊外」這個假設已被實測徹底推翻，不要再用。

     剩富宇富嶼一案沒座標（預售，2029 完工）。 */
  "kaiyue-w": { lat: 24.23613, lng: 120.56005, precision: "exact" },
  "zhanqian-qingshidai": { lat: 24.23135, lng: 120.55153, precision: "exact" },
  "fuyu-zhencang": { lat: 24.23962, lng: 120.56133, precision: "exact" },
  "hongyu-jing": { lat: 24.22415, lng: 120.5552, precision: "exact" },
  "jiahua-daxin": { lat: 24.22964, lng: 120.55525, precision: "exact" },
  "hezong-xiaoshidai1": { lat: 24.22489, lng: 120.55253, precision: "exact" },
  "hezong-xiaoshidai2": { lat: 24.2272, lng: 120.55367, precision: "exact" },
  "jiahong-keyi": { lat: 24.23767, lng: 120.57097, precision: "exact" },
  "youfeng-xinshenghuo": { lat: 24.23606, lng: 120.56967, precision: "exact" },
  "qingchunxueyuan-shalu": { lat: 24.23147, lng: 120.55418, precision: "exact" },
  "kuailetiane-huasha": { lat: 24.23914, lng: 120.57196, precision: "exact" },
  "jingrui-jin": { lat: 24.24069, lng: 120.55364, precision: "exact" },
  "jiage-juqingshan": { lat: 24.23092, lng: 120.54852, precision: "exact" },
  "deguang-yizhu": { lat: 24.23478, lng: 120.54914, precision: "exact" },
  "deguang-ercheng": { lat: 24.2348, lng: 120.54848, precision: "exact" },
  "youzhu-yijing": { lat: 24.23337, lng: 120.54881, precision: "exact" },

  /* ✅ 2026-08-23：39 案全部標完，而且全部是本人親手點的。
     我用 OSM 路網推的那批已經全數被覆蓋掉 —— 實測落差 180～270 公尺，
     留著只會誤導客戶。以後新增建案，座標一律走 /map?fix=1 由本人標。 */

  /* ── 鹿寮萬家福商圈，第一批 39 案（2026-08-27，系統擁有者用 /map?fix=1 親手點的）──
     逐筆核對過：id 都在建案表裡、案名對得上、area 都是鹿寮萬家福、沒有重複、
     沒有覆蓋到既有座標，**39 筆全部落在鹿寮萬家福色塊裡面**。

     兩組落點很近的都查過原因，不是點錯：
       ・富宇時代御所 ↔ 之丘 37 公尺 —— 兩案都在福德路 186 巷（他的總表就這樣寫）
       ・富宇凡爾賽 ↔ 富宇豐卉 59 公尺 —— 都在中山路 651 巷一帶（凡爾賽總表沒給門牌，
         位置是他憑在地認知點的）

     ⚠️ 鹿寮萬家福還有 25 案沒座標，清單裡會標「未標位置」。 */
  "jiutang-huayang-tiane": { lat: 24.24175, lng: 120.57064, precision: "exact" }, // 久樘花漾天鵝
  "dazhuang-qianyinyuan": { lat: 24.25551, lng: 120.571, precision: "exact" }, // 大樁謙隱園
  "dadaocheng-liyu": { lat: 24.25098, lng: 120.56364, precision: "exact" }, // 大稻埕禮御
  "jiazan-dazan": { lat: 24.24841, lng: 120.56338, precision: "exact" }, // 佳瓚大讚
  "fuyu-haide-gongyuan": { lat: 24.25637, lng: 120.56891, precision: "exact" }, // 富宇海德公園
  "fuyu-fanersai": { lat: 24.25512, lng: 120.56823, precision: "exact" }, // 富宇凡爾賽
  "maoyang-tianyue": { lat: 24.23882, lng: 120.56768, precision: "exact" }, // 茂洋天玥
  "danlian-a": { lat: 24.24443, lng: 120.55562, precision: "exact" }, // 丹聯大樓／丹聯A區
  "jiahong-dajing": { lat: 24.24848, lng: 120.55507, precision: "exact" }, // 佳鋐大境
  "fuwang-xinhaicheng": { lat: 24.25002, lng: 120.55751, precision: "exact" }, // 富旺心海城
  "yuanqian-newyang": { lat: 24.25569, lng: 120.56382, precision: "exact" }, // 元謙NEW漾
  "yongyifa-mimi": { lat: 24.25646, lng: 120.56214, precision: "exact" }, // 永益發覓蜜
  "fuyu-fenghui": { lat: 24.25557, lng: 120.56791, precision: "exact" }, // 富宇豐卉
  "dibao-18": { lat: 24.25526, lng: 120.5669, precision: "exact" }, // 帝堡18
  "xinhaiyuan-yangshidai": { lat: 24.25624, lng: 120.56613, precision: "exact" }, // 心海苑／漾世代
  "zhaodeng-ying": { lat: 24.2526, lng: 120.56307, precision: "exact" }, // 兆登櫻
  "shiji-fuyuguo": { lat: 24.24382, lng: 120.56471, precision: "exact" }, // 世紀富裕國
  "ancheng-shi": { lat: 24.25454, lng: 120.56353, precision: "exact" }, // 安城市
  "taiju-yaomei": { lat: 24.2562, lng: 120.56032, precision: "exact" }, // 太聚曜美
  "ancheng-zhumei": { lat: 24.24757, lng: 120.56087, precision: "exact" }, // 安城築美
  "yangguang-city": { lat: 24.24578, lng: 120.55926, precision: "exact" }, // 暘光City
  "cunmao-langjing": { lat: 24.2518, lng: 120.56215, precision: "exact" }, // 村懋朗境
  "jiage-xinyue": { lat: 24.24811, lng: 120.56147, precision: "exact" }, // 佳格心悅
  "shiji-fuyuguo-2": { lat: 24.24299, lng: 120.56441, precision: "exact" }, // 世紀富裕國2
  "fuyu-zhongshanhui": { lat: 24.25252, lng: 120.56973, precision: "exact" }, // 富宇中山匯
  "fuyu-shidai-huayuan": { lat: 24.25128, lng: 120.56874, precision: "exact" }, // 富宇時代花園
  "fuyu-shidai-yusuo": { lat: 24.25036, lng: 120.56877, precision: "exact" }, // 富宇時代御所
  "fuyu-shidai-zhiqiu": { lat: 24.25055, lng: 120.56847, precision: "exact" }, // 富宇時代之丘
  "deguang-yao": { lat: 24.24601, lng: 120.55794, precision: "exact" }, // 德光耀
  "huangjia-jiguang": { lat: 24.24584, lng: 120.56877, precision: "exact" }, // 皇家極光
  "kaiyue-shishang": { lat: 24.24544, lng: 120.5695, precision: "exact" }, // 凱悅時尚
  "huangjia-huangpin-2": { lat: 24.24512, lng: 120.57038, precision: "exact" }, // 皇家皇品2
  "luze-liyu": { lat: 24.24618, lng: 120.57129, precision: "exact" }, // 鹿澤禮寓
  "jiali-lijing": { lat: 24.24316, lng: 120.57048, precision: "exact" }, // 嘉麗儷景
  "luming-yusuo": { lat: 24.24216, lng: 120.56944, precision: "exact" }, // 鹿鳴寓所
  "fuyu-yunji": { lat: 24.24016, lng: 120.56727, precision: "exact" }, // 富宇云集
  "huangjia-zuoan": { lat: 24.24453, lng: 120.55831, precision: "exact" }, // 皇家左岸
  "zhifu-haole": { lat: 24.2469, lng: 120.55382, precision: "exact" }, // 致富好樂
  "taiju-yaomei-2": { lat: 24.24537, lng: 120.55426, precision: "exact" }, // 太聚曜美2

  /* ── 鹿寮萬家福第二批 24 案 ＋ 沙鹿車站最後 1 案（2026-08-27，同樣是他用 /map?fix=1 點的）──
     核對過：id、案名、無重複、無覆蓋，**25 筆全部落在自己那一區的色塊內**。

     ⚠️ 其中 **富宇富嶼**（area 沙鹿車站、坐落卻是梧棲區興農路）**落在沙鹿色塊裡面**。
        本檔上面那段舊註解預測「那 8 案標了會落在色塊外」——那 8 案現在全部標完，
        **8 個全在色塊內，預測整個不成立**（沙鹿色塊 8/27 已由他重畫成 41 點）。

     ⚠️ 三組落點在 60 公尺內的，共同點是**沒有門牌的那一案**（總表寫「鹿寮家樂福生活圈」），
        位置是他憑在地認知點的，旁邊那案才有門牌：
          ・晴空墅（透天，無門牌）↔ 心海苑／漾世代（中山路中峰巷 145 號）28 公尺
          ・富貴園華廈區（無門牌）↔ 皇家極光（光華路 391 巷 55 號）53 公尺
          ・富貴園華廈區（無門牌）↔ 凱悅時尚（福田北街 400 號）39 公尺
        **這三筆沒有門牌可以交叉查證**，跟前一批那兩組（總表寫同一條巷）不一樣。
        已回報請他確認，他沒說要改就是對的，不要自己挪。 */
  "kaiyue-jingxi": { lat: 24.25277, lng: 120.55704, precision: "exact" }, // 凱悅京璽
  "fuwang-xinhaizhan": { lat: 24.25095, lng: 120.5593, precision: "exact" }, // 富旺心海綻
  "dibao-32": { lat: 24.25024, lng: 120.55975, precision: "exact" }, // 帝堡32
  "fude-xingyao": { lat: 24.25011, lng: 120.56057, precision: "exact" }, // 富德星耀
  "lintai-qinshan": { lat: 24.25111, lng: 120.56277, precision: "exact" }, // 林泰親善
  "dibao-15": { lat: 24.2573, lng: 120.56818, precision: "exact" }, // 帝堡15
  "xing-qingkong": { lat: 24.25696, lng: 120.56727, precision: "exact" }, // 星晴空
  "lufeng-jing": { lat: 24.25752, lng: 120.57156, precision: "exact" }, // 鹿峰靜
  "shengyang-qingkong-3": { lat: 24.25748, lng: 120.57316, precision: "exact" }, // 聖揚晴空3
  "fuli-5": { lat: 24.25569, lng: 120.57184, precision: "exact" }, // 馥麗5
  "kunlianfu-zhifu": { lat: 24.25461, lng: 120.5697, precision: "exact" }, // 坤聯富智富+
  "kaiyue-moma": { lat: 24.25467, lng: 120.57128, precision: "exact" }, // 凱悅MOMA透天／華廈區
  "dibao-31": { lat: 24.2552, lng: 120.56894, precision: "exact" }, // 帝堡31
  "qingkong-shu": { lat: 24.25619, lng: 120.5664, precision: "exact" }, // 晴空墅
  "kaiyue-jingzhan": { lat: 24.25192, lng: 120.56867, precision: "exact" }, // 凱悅京綻－大樓區
  "kaiyue-aimyshi": { lat: 24.25176, lng: 120.56927, precision: "exact" }, // 凱悅愛My市
  "fuyueju-3": { lat: 24.24698, lng: 120.56648, precision: "exact" }, // 富躍居3
  "huawei-zhijian": { lat: 24.24633, lng: 120.56423, precision: "exact" }, // 華偉知見
  "weixiao-zhumei": { lat: 24.25639, lng: 120.56521, precision: "exact" }, // 微笑築美
  "weixiao-daweilai-3": { lat: 24.25798, lng: 120.56589, precision: "exact" }, // 微笑大未來3
  "qingpu-yuan": { lat: 24.25767, lng: 120.56171, precision: "exact" }, // 青樸院
  "yihong-yile": { lat: 24.25681, lng: 120.56132, precision: "exact" }, // 逸竑逸樂
  "yupin-yuan-2": { lat: 24.2502, lng: 120.55654, precision: "exact" }, // 御品院2
  "fuguiyuan-huasha": { lat: 24.24573, lng: 120.56928, precision: "exact" }, // 富貴園華廈區
  "fuyu-fuyu": { lat: 24.23535, lng: 120.55138, precision: "exact" }, // 富宇富嶼（2026-08-27 系統擁有者重新標一次，較前一筆 24.23537/120.55165 位移約 27 公尺，採後給的）

  /* ── 最後 3 案（2026-08-27）── 標完這批，**133 案全部有座標，清單裡不再有「未標位置」**。
     核對過：id、案名、區域、無重複、無孤兒，3 筆都在鹿寮萬家福色塊內，
     跟既有 130 筆比對 80 公尺內沒有鄰居。 */
  "cunmao-puyue": { lat: 24.2484, lng: 120.56052, precision: "exact" }, // 村懋璞悅
  "hezong-xiaoshidai6": { lat: 24.25052, lng: 120.56428, precision: "exact" }, // 小時代6
  "kaijun-deguangxingzhan": { lat: 24.24885, lng: 120.56724, precision: "exact" }, // 德光星綻

  /* ── 北勢靜宜商圈，第一批 56 案（2026-09-02，系統擁有者用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、區域都是北勢靜宜、precision 全 exact、
     本批不重複、也沒有覆蓋到既有座標。

     ⚠️ **「國雄北歐莊園－森林區」24.23466/120.57467 落在北勢靜宜色塊外 14 公尺**（北界一帶）。
        **不是點錯，也不要為了好看去改** —— 色塊那幾條邊當初是用 10 公尺容差拉直的，
        14 公尺就在容差裡；而且系統擁有者拍板過「照實畫，圖釘露在色塊外是正確畫面不是 bug」。
        （同樣寫「中山路紅竹巷」的宏亞里想國－大樓區在 158 公尺外、在色塊內。）

     🔵 兩對靠很近的鄰居，量過都是合理的相鄰案，不是重複標：
        沐山林 ↔ 樾山丘 23 公尺、昶立品悅2 ↔ 幸福美墅 26 公尺。

     ⚠️ 標完這批，北勢靜宜 83 案裡仍有 27 案沒座標（80－56 ＝ 24，再加今天追加的 3 案）。 */
  "guoxiong-beiou-senlin": { lat: 24.23466, lng: 120.57467, precision: "exact" }, // 國雄北歐莊園－森林區
  "dazhuang-shiliuyun-2": { lat: 24.23433, lng: 120.57397, precision: "exact" }, // 大樁十六韻2
  "hongya-lixiangguo": { lat: 24.23331, lng: 120.57515, precision: "exact" }, // 宏亞里想國－大樓區
  "ruquan-ruyi": { lat: 24.23174, lng: 120.57522, precision: "exact" }, // 如泉如意
  "zhifu-yihaozan": { lat: 24.23079, lng: 120.57206, precision: "exact" }, // 致富一號讚
  "zheyu-win-plus": { lat: 24.23023, lng: 120.57251, precision: "exact" }, // 哲宇W·IN+
  "panyu-yunju": { lat: 24.2284, lng: 120.57168, precision: "exact" }, // 磐鈺雲居
  "yang-tiane": { lat: 24.22702, lng: 120.57279, precision: "exact" }, // 漾天鵝
  "bochang-zhenpin": { lat: 24.2276, lng: 120.57343, precision: "exact" }, // 博昌臻品
  "baoyu-lishe": { lat: 24.22431, lng: 120.57521, precision: "exact" }, // 寶宇麗舍
  "shanshui-fengjin": { lat: 24.22349, lng: 120.57654, precision: "exact" }, // 山水豐晉
  "wulu-yingshan": { lat: 24.22293, lng: 120.57607, precision: "exact" }, // 吾廬映山
  "baoyu-liyue": { lat: 24.22201, lng: 120.57677, precision: "exact" }, // 寶宇麗悅
  "renwen-yangzhen": { lat: 24.22325, lng: 120.57477, precision: "exact" }, // 人文養真
  "wushi-yizhang": { lat: 24.22293, lng: 120.57455, precision: "exact" }, // 悟實壹章
  "wushi-erzhang": { lat: 24.22188, lng: 120.57437, precision: "exact" }, // 悟實貳章
  "rimu-jingran": { lat: 24.22121, lng: 120.57559, precision: "exact" }, // 日沐井然
  "dasheng-sendi": { lat: 24.22122, lng: 120.57692, precision: "exact" }, // 大昇森邸
  "mu-shanlin": { lat: 24.22075, lng: 120.57661, precision: "exact" }, // 沐山林
  "yue-shanqiu": { lat: 24.22063, lng: 120.57643, precision: "exact" }, // 樾山丘
  "fuyu-dijing": { lat: 24.21779, lng: 120.57937, precision: "exact" }, // 富宇帝景
  "fuyu-jing": { lat: 24.21776, lng: 120.57809, precision: "exact" }, // 富宇境
  "xinsheng-ruobai": { lat: 24.21716, lng: 120.5779, precision: "exact" }, // 昕晟若白
  "yongjin-qinghe": { lat: 24.21531, lng: 120.57849, precision: "exact" }, // 永晉青禾
  "zhifu-dadao": { lat: 24.21311, lng: 120.58063, precision: "exact" }, // 致富大道
  "jizhen-huangxi": { lat: 24.21286, lng: 120.57857, precision: "exact" }, // 吉鎮皇璽
  "zhongke-yusifang": { lat: 24.2124, lng: 120.57839, precision: "exact" }, // 中科豫四方
  "shuheyuan-2c": { lat: 24.21202, lng: 120.57811, precision: "exact" }, // 樹合院2期C
  "hezhen-di": { lat: 24.21262, lng: 120.57606, precision: "exact" }, // 和臻邸
  "jingyi-chunjing": { lat: 24.21317, lng: 120.57516, precision: "exact" }, // 敬益淳境
  "yongyifa-chujian": { lat: 24.2135, lng: 120.57475, precision: "exact" }, // 永益發初見
  "fubao-zhifu-lianmeng": { lat: 24.21421, lng: 120.57674, precision: "exact" }, // 福寶致富聯盟
  "lubaoshi": { lat: 24.21526, lng: 120.57581, precision: "exact" }, // 綠寶石
  "yourui-xishu": { lat: 24.21649, lng: 120.57651, precision: "exact" }, // 佑睿囍墅
  "lifeng-yipin": { lat: 24.21731, lng: 120.57568, precision: "exact" }, // 麗豐藝品
  "fulin-bw": { lat: 24.21763, lng: 120.57482, precision: "exact" }, // 富霖B&W
  "facai-shu": { lat: 24.21876, lng: 120.57446, precision: "exact" }, // 發財墅
  "chengfeng-cangfeng": { lat: 24.21991, lng: 120.57493, precision: "exact" }, // 澄峰藏峰
  "shiliu-juri": { lat: 24.22024, lng: 120.57499, precision: "exact" }, // 十六鉅日
  "fuyu-heyue": { lat: 24.22072, lng: 120.57399, precision: "exact" }, // 富宇禾悅
  "fuyu-hemu": { lat: 24.22038, lng: 120.57341, precision: "exact" }, // 富宇禾沐
  "zhuyin-chuncui": { lat: 24.2191, lng: 120.57217, precision: "exact" }, // 住寅純萃
  "fuyu-yazhu": { lat: 24.22032, lng: 120.57397, precision: "exact" }, // 富宇雅築
  "xinsheng-xincheng": { lat: 24.22068, lng: 120.57259, precision: "exact" }, // 昕晟心城
  "changli-pinyue-2": { lat: 24.22051, lng: 120.57235, precision: "exact" }, // 昶立品悅2
  "xingfu-meishu": { lat: 24.22042, lng: 120.57211, precision: "exact" }, // 幸福美墅
  "huaipu-yangzhen": { lat: 24.21921, lng: 120.57279, precision: "exact" }, // 懷璞養真
  "dingyi-fuzhu": { lat: 24.21771, lng: 120.57352, precision: "exact" }, // 鼎一賦築
  "guoyang-ju": { lat: 24.21735, lng: 120.57366, precision: "exact" }, // 過洋居
  "fusheng-meide": { lat: 24.21872, lng: 120.57068, precision: "exact" }, // 富盛美德
  "liudajia": { lat: 24.21535, lng: 120.5718, precision: "exact" }, // 六大家
  "jiachuan-yushu-5": { lat: 24.21601, lng: 120.56956, precision: "exact" }, // 家川御墅5
  "jiutang-jingyang-tiane": { lat: 24.2156, lng: 120.56942, precision: "exact" }, // 久樘晶漾天鵝
  "rian-cheng-2": { lat: 24.21544, lng: 120.5685, precision: "exact" }, // 日安埕2
  "huiguo-lujing": { lat: 24.21864, lng: 120.56836, precision: "exact" }, // 惠國麓境
  "ancheng-wangyue": { lat: 24.21873, lng: 120.56751, precision: "exact" }, // 安城望玥

  /* ── 北勢靜宜商圈，最後 27 案（2026-09-02，系統擁有者用 /map?fix=1 親手點的）──
     ✅ **標完這批，216 案全部有座標，清單裡不再有「未標位置」。**
     核對過：id 全部存在、案名與註解相符、區域都是北勢靜宜、precision 全 exact、
     本批不重複、沒有覆蓋既有座標、無孤兒座標，**27 筆全部落在北勢靜宜色塊內**。
     🔵 山水豐晉2 ↔ 山水豐晉 相距 25 公尺 —— 一期二期本來就相鄰，不是重複標。 */
  "zhucuo-bieshu": { lat: 24.21721, lng: 120.55795, precision: "exact" }, // 築厝別墅
  "honggu-limei": { lat: 24.21751, lng: 120.55945, precision: "exact" }, // 宏固里美
  "qinghong-xinyuan-2": { lat: 24.21755, lng: 120.56062, precision: "exact" }, // 清浤芯園2
  "qingchuan-quan": { lat: 24.21613, lng: 120.56181, precision: "exact" }, // 青川泉
  "qinghong-xinyuan": { lat: 24.21759, lng: 120.56314, precision: "exact" }, // 清浤芯園
  "jiaji-ziyou-shidai": { lat: 24.21906, lng: 120.56462, precision: "exact" }, // 傢基自由時代華廈
  "zhifu-shishang": { lat: 24.22411, lng: 120.56755, precision: "exact" }, // 致富時上
  "wanji-qingshan": { lat: 24.22325, lng: 120.56813, precision: "exact" }, // 萬基青山
  "xuyu-xiang": { lat: 24.22254, lng: 120.56791, precision: "exact" }, // 敘宇翔
  "hongya-zhencheng": { lat: 24.22469, lng: 120.56427, precision: "exact" }, // 昇揚臻澄華廈
  "yongren-fuzhi-2": { lat: 24.22525, lng: 120.56389, precision: "exact" }, // 永仁福至2
  "viva-xibanya": { lat: 24.22492, lng: 120.56268, precision: "exact" }, // VIVA西班牙
  "fuyu-yang": { lat: 24.22243, lng: 120.56121, precision: "exact" }, // 富宇漾
  "haohao-yuanguan": { lat: 24.22146, lng: 120.56259, precision: "exact" }, // 好好園館
  "zhengli-puyue-dunfeng": { lat: 24.22333, lng: 120.56042, precision: "exact" }, // 璞悅敦峰
  "caiying-xinyuan": { lat: 24.22707, lng: 120.56615, precision: "exact" }, // 采縈昕苑
  "zheyu-casa-plus": { lat: 24.22899, lng: 120.56534, precision: "exact" }, // 哲宇CASA+
  "yuqing-youlin": { lat: 24.22256, lng: 120.56936, precision: "exact" }, // 餘慶有鄰
  "caixiang-fuyu": { lat: 24.22306, lng: 120.56938, precision: "exact" }, // 采翔富鈺
  "shanshui-fengjin-2": { lat: 24.2233, lng: 120.57641, precision: "exact" }, // 山水豐晉2
  "ancheng-zhimei": { lat: 24.22643, lng: 120.56237, precision: "exact" }, // 安城至美
  "shushang-jing": { lat: 24.2121, lng: 120.57768, precision: "exact" }, // 述上景
  "haiming-kuanyu": { lat: 24.22108, lng: 120.57219, precision: "exact" }, // 海銘寬玉
  "fuyu-ju": { lat: 24.22195, lng: 120.57718, precision: "exact" }, // 富宇聚
  "yage-zhijing": { lat: 24.2213, lng: 120.57804, precision: "exact" }, // 亞哥織境
  "futeng-youtianju": { lat: 24.22468, lng: 120.58183, precision: "exact" }, // 富騰有田居
  "deyi-zhifu-2": { lat: 24.22821, lng: 120.56644, precision: "exact" }, // 德邑致富2－必勝特區

  /* ── 新光田特區，第一批 41 案（2026-09-02，系統擁有者用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、區域都是新光田、precision 全 exact、
     本批不重複、沒有覆蓋既有座標、30 公尺內沒有任何鄰居。

     ⚠️ **「宏亞晴耕」24.21159/120.57813 的點在新光田色塊外 28 公尺、在北勢靜宜色塊內 28 公尺。**
        **不是點錯，也不要改。** 量過才發現：**北勢靜宜與新光田這兩塊色塊在那一帶是重疊的**
        （北勢靜宜有 6/46 個頂點落在新光田裡，新光田有 9/48 個落在北勢靜宜裡），
        接縫是一條帶不是一條線。同緯度更北的「新業微丘森鄰」24.21164 反而在新光田內 ——
        差別在經度，邊界在那裡本來就是彎的。
        🔵 **通則：一個點落在別區色塊裡，先量它離兩邊邊界多遠再說。** 卡在接縫上是正常的，
        建案屬於哪一區看的是 `area` 欄位，不是它壓在哪一塊多邊形上。 */
  "hongya-qinggeng": { lat: 24.21159, lng: 120.57813, precision: "exact" }, // 宏亞晴耕
  "jiutang-tianebao-2": { lat: 24.21066, lng: 120.5806, precision: "exact" }, // 久樘天鵝堡2
  "zaiyu-tianebao": { lat: 24.21005, lng: 120.58093, precision: "exact" }, // 再遇天鵝堡／藍天鵝
  "km-villa": { lat: 24.21118, lng: 120.57522, precision: "exact" }, // KM Villa
  "dachi-zhijian": { lat: 24.20782, lng: 120.55976, precision: "exact" }, // 大尺之間
  "zhonggang-dibao": { lat: 24.20637, lng: 120.5617, precision: "exact" }, // 中港帝堡
  "yunjiang-shangshangqian": { lat: 24.20572, lng: 120.56667, precision: "exact" }, // 允將上上謙
  "lizhi-kaisa": { lat: 24.20521, lng: 120.56609, precision: "exact" }, // 麗緻凱撒
  "qiaoli-me-town": { lat: 24.20586, lng: 120.5674, precision: "exact" }, // 喬立ME TOWN
  "fuyu-chuntian": { lat: 24.20646, lng: 120.56479, precision: "exact" }, // 富宇春天
  "jialibao": { lat: 24.20103, lng: 120.56314, precision: "exact" }, // 佳麗堡
  "shijieyijing-siji": { lat: 24.20161, lng: 120.57018, precision: "exact" }, // 世界一景四季區
  "shijieyijing-lichi": { lat: 24.20236, lng: 120.56947, precision: "exact" }, // 世界一景麗池區
  "xingfu-youcheng": { lat: 24.19183, lng: 120.56236, precision: "exact" }, // 幸福有城
  "xingfu-youcheng-2": { lat: 24.19224, lng: 120.5615, precision: "exact" }, // 幸福有城2
  "puyi-hengle": { lat: 24.19211, lng: 120.56417, precision: "exact" }, // 璞邑恆樂
  "wanji-zhuyin": { lat: 24.1922, lng: 120.56359, precision: "exact" }, // 萬基築印
  "zhenshangmei-7": { lat: 24.19304, lng: 120.5624, precision: "exact" }, // 臻上美7
  "tairan-ju": { lat: 24.19353, lng: 120.56168, precision: "exact" }, // 泰然居
  "zhenshangmei-6": { lat: 24.19216, lng: 120.56275, precision: "exact" }, // 臻上美6
  "zhuyue-yingyue": { lat: 24.19411, lng: 120.56087, precision: "exact" }, // 築玥映月
  "wangzhan-meilirensheng": { lat: 24.195, lng: 120.55993, precision: "exact" }, // 旺展美麗人生
  "yongzhu-jipin": { lat: 24.1958, lng: 120.56022, precision: "exact" }, // 永築集品
  "fuyu-dadi": { lat: 24.20325, lng: 120.55872, precision: "exact" }, // 富宇大地
  "puyi-henghao": { lat: 24.20218, lng: 120.56026, precision: "exact" }, // 璞邑恆好
  "ancheng-qinmei": { lat: 24.20204, lng: 120.55978, precision: "exact" }, // 安城沁美
  "zhuyue-yongyue": { lat: 24.20184, lng: 120.55939, precision: "exact" }, // 築玥詠月
  "fulin-leju": { lat: 24.20157, lng: 120.55932, precision: "exact" }, // 富霖樂居
  "xinye-weiqiu-senlin": { lat: 24.21164, lng: 120.56971, precision: "exact" }, // 新業微丘森鄰
  "shengyang-zhenmei": { lat: 24.21109, lng: 120.56901, precision: "exact" }, // 昇揚臻美
  "liangju-shangding": { lat: 24.21237, lng: 120.5698, precision: "exact" }, // 良聚上鼎
  "wanda-qinghe": { lat: 24.21205, lng: 120.57282, precision: "exact" }, // 萬大青禾
  "meishu-shang": { lat: 24.21028, lng: 120.57288, precision: "exact" }, // 美墅賞
  "heya-linju": { lat: 24.20827, lng: 120.57045, precision: "exact" }, // 賀雅麟居
  "wanda-wushu": { lat: 24.20867, lng: 120.56963, precision: "exact" }, // 萬大吾墅
  "heyang-fuzhu": { lat: 24.20796, lng: 120.57016, precision: "exact" }, // 合揚馥筑
  "chengshi-mushang": { lat: 24.20772, lng: 120.56913, precision: "exact" }, // 澄石慕上
  "tianfu-yangzhen": { lat: 24.20791, lng: 120.57623, precision: "exact" }, // 天府養真
  "jujiang-rongjing-2": { lat: 24.20067, lng: 120.55827, precision: "exact" }, // 巨匠榮景2
  "yongzhu-shangcheng": { lat: 24.20866, lng: 120.56776, precision: "exact" }, // 永築上承
  "yongzhu-chengjing": { lat: 24.20633, lng: 120.57116, precision: "exact" }, // 永築承境

  /* ── 新光田特區，最後 82 案（2026-09-02，系統擁有者用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、區域都是新光田、precision 全 exact、
     本批不重複、沒有覆蓋既有座標，**82 筆全部落在新光田色塊內**。
     🔵 五對 30 公尺內的鄰居，量過都是同系列或同社區分區，不是重複標：
        橘郡－比利時區 ↔ －盧森堡區 12m、富宇凱悅 ↔ 凱悅3 13m、家來賀崗 ↔ 富宇大美 14m、
        綠光計畫閱鴻山 ↔ 綠光計畫8鴻山臻藏 23m、椽城 ↔ 德人天河B 27m。
     ⚠️ 標完這批，新光田只剩「碧益觀雲」「時代一景」2 案沒座標。 */
  "sakura-xiangshangzhiying": { lat: 24.20171, lng: 120.56274, precision: "exact" }, // 櫻花向上之櫻
  "lvguang-yuehongshan": { lat: 24.21328, lng: 120.56397, precision: "exact" }, // 綠光計畫閱鴻山（2026-09-04 他說地點在保成五街 88 號後重點；原 24.21326/120.56105 往東 296 m）
  "lvguang-7-fengcai": { lat: 24.21343, lng: 120.56185, precision: "exact" }, // 綠光計畫7豐采
  "lvguang-6-qingjing": { lat: 24.21322, lng: 120.56245, precision: "exact" }, // 綠光計畫6青境
  "lvguang-2-riguangshu": { lat: 24.21393, lng: 120.56288, precision: "exact" }, // 綠光計畫2日光墅
  "lvguang-3-shuiyifang": { lat: 24.21413, lng: 120.56223, precision: "exact" }, // 綠光計畫3水一芳
  "lvguang-5-buqingyun": { lat: 24.21379, lng: 120.56249, precision: "exact" }, // 綠光計畫5步青雲
  "lvguang-8-hongshanzhencang": { lat: 24.21332, lng: 120.56127, precision: "exact" }, // 綠光計畫8鴻山臻藏
  "dengfeng-baocheng": { lat: 24.21278, lng: 120.56391, precision: "exact" }, // 登峰寶城
  "yuqing-kaiyuan": { lat: 24.213, lng: 120.56454, precision: "exact" }, // 餘慶開元
  "wangzhan-qingsongshu": { lat: 24.21331, lng: 120.56551, precision: "exact" }, // 旺展青松墅
  "luyi-zhendi": { lat: 24.21273, lng: 120.5663, precision: "exact" }, // 綠裔蓁邸
  "luyi-zhendi-2": { lat: 24.21234, lng: 120.56665, precision: "exact" }, // 綠裔蓁邸2
  "quanmei-fuli": { lat: 24.21137, lng: 120.56477, precision: "exact" }, // 泉美富里
  "baolai-shoufu": { lat: 24.21008, lng: 120.56706, precision: "exact" }, // 寶萊首賦
  "baochen-yisentian": { lat: 24.20915, lng: 120.5662, precision: "exact" }, // 保辰一森恬
  "zhonggang-nuowei": { lat: 24.20851, lng: 120.55891, precision: "exact" }, // 中港挪威社區
  "baogeli-zhuangyuan": { lat: 24.20821, lng: 120.55708, precision: "exact" }, // 寶格麗莊園
  "jujun-3": { lat: 24.20701, lng: 120.55997, precision: "exact" }, // 橘郡3
  "jujun-jieke": { lat: 24.20741, lng: 120.56016, precision: "exact" }, // 橘郡－捷克區
  "jujun-bolan-bc": { lat: 24.20714, lng: 120.56142, precision: "exact" }, // 橘郡－波蘭B.C區
  "jujun-bilishi": { lat: 24.2058, lng: 120.56078, precision: "exact" }, // 橘郡－比利時區
  "jujun-lusenbao": { lat: 24.20589, lng: 120.56071, precision: "exact" }, // 橘郡－盧森堡區
  "tianmu-yingcheng": { lat: 24.19335, lng: 120.56411, precision: "exact" }, // 天母櫻城
  "riri-xiangshang-xinchengshi": { lat: 24.20013, lng: 120.57006, precision: "exact" }, // 日日向上 薪城市
  "zaiyu-tianebao-bai": { lat: 24.20936, lng: 120.58107, precision: "exact" }, // 再遇天鵝堡／白天鵝
  "xiangshang-lu": { lat: 24.19959, lng: 120.56717, precision: "exact" }, // 向上鹿
  "ancheng-chengmei": { lat: 24.21165, lng: 120.56264, precision: "exact" }, // 安城誠美
  "baiyu-lishu": { lat: 24.19283, lng: 120.56221, precision: "exact" }, // 百昱麗墅
  "baiyu-lishu-2": { lat: 24.19256, lng: 120.56317, precision: "exact" }, // 百昱麗墅2
  "yao-xingfu": { lat: 24.19157, lng: 120.563, precision: "exact" }, // 曜幸福
  "baiyu-lishu-3": { lat: 24.19685, lng: 120.56006, precision: "exact" }, // 百昱麗墅3
  "qingkong-weilai": { lat: 24.19588, lng: 120.56099, precision: "exact" }, // 青空蔚來
  "zhuyin-dajingxi": { lat: 24.20545, lng: 120.56953, precision: "exact" }, // 住寅大晶囍
  "jiazan-luzan": { lat: 24.20382, lng: 120.56632, precision: "exact" }, // 佳瓚鹿瓚
  "kunyue-muguangdi": { lat: 24.21128, lng: 120.55562, precision: "exact" }, // 坤悅沐光邸
  "kunyue-muguangshu": { lat: 24.2003, lng: 120.57344, precision: "exact" }, // 坤悅沐光墅
  "donghai-liange": { lat: 24.20277, lng: 120.5691, precision: "exact" }, // 東海戀歌
  "donghai-guanzhi": { lat: 24.19993, lng: 120.56175, precision: "exact" }, // 東海觀止
  "caiying-longchi": { lat: 24.20024, lng: 120.56222, precision: "exact" }, // 采楹龍馳
  "caiying-longchi-2": { lat: 24.2009, lng: 120.56138, precision: "exact" }, // 采楹龍馳2
  "jinpai": { lat: 24.20712, lng: 120.56564, precision: "exact" }, // 金牌
  "changli-pinyue": { lat: 24.20641, lng: 120.56745, precision: "exact" }, // 昶立品悅
  "fuyu-kaiyue-3": { lat: 24.20692, lng: 120.56653, precision: "exact" }, // 富宇凱悅3
  "quanmei-yumingxiu": { lat: 24.20353, lng: 120.57466, precision: "exact" }, // 泉美御明秀
  "fuyu-mingxiu": { lat: 24.20385, lng: 120.57466, precision: "exact" }, // 富宇明秀
  "jieyi-hengzhan": { lat: 24.19783, lng: 120.56994, precision: "exact" }, // 倢俋恆綻
  "shengmei-xiangshang": { lat: 24.19801, lng: 120.57067, precision: "exact" }, // 勝美向上
  "jialai-hegang": { lat: 24.20269, lng: 120.57358, precision: "exact" }, // 家來賀崗
  "wushi-sanzhang": { lat: 24.19868, lng: 120.56932, precision: "exact" }, // 悟實參章
  "yuxi-guojicun": { lat: 24.20691, lng: 120.56494, precision: "exact" }, // 御璽國際村
  "lixiang-dayuan": { lat: 24.21345, lng: 120.56776, precision: "exact" }, // 理想大苑
  "heyuan-15": { lat: 24.20355, lng: 120.5735, precision: "exact" }, // 荷園15
  "qiaohan-taihe": { lat: 24.20613, lng: 120.57169, precision: "exact" }, // 喬翰泰和
  "fuyu-damei": { lat: 24.20257, lng: 120.57353, precision: "exact" }, // 富宇大美
  "fuyu-damei-2-hengmei": { lat: 24.20316, lng: 120.57243, precision: "exact" }, // 富宇大美2恆美
  "fuyu-daqi": { lat: 24.20303, lng: 120.5711, precision: "exact" }, // 富宇大器
  "fuyu-tianheng": { lat: 24.20147, lng: 120.57387, precision: "exact" }, // 富宇天恆
  "fuyu-hongguan": { lat: 24.20074, lng: 120.57339, precision: "exact" }, // 富宇宏觀
  "fuyu-kaiyue": { lat: 24.207, lng: 120.56662, precision: "exact" }, // 富宇凱悅
  "fulin-zanmei": { lat: 24.20107, lng: 120.55941, precision: "exact" }, // 富霖讚美
  "futeng-fuyuanjing": { lat: 24.21292, lng: 120.57126, precision: "exact" }, // 富騰富苑景
  "jingyi-puzhen": { lat: 24.20999, lng: 120.56644, precision: "exact" }, // 敬益璞真
  "chuancheng": { lat: 24.20846, lng: 120.57549, precision: "exact" }, // 椽城
  "deren-tianhe-a": { lat: 24.20814, lng: 120.57546, precision: "exact" }, // 德人天河A
  "deren-tianhe-b": { lat: 24.20841, lng: 120.57575, precision: "exact" }, // 德人天河B
  "hongshu-lin": { lat: 24.20804, lng: 120.57783, precision: "exact" }, // 鴻墅林
  "hongshu-lin-2": { lat: 24.20804, lng: 120.57729, precision: "exact" }, // 鴻墅林2
  "yuguo-tianmu": { lat: 24.19625, lng: 120.56289, precision: "exact" }, // 裕國天沐
  "yuguo-tianquan": { lat: 24.19551, lng: 120.56438, precision: "exact" }, // 裕國天泉溫泉會館
  "fuyu-tequ": { lat: 24.19611, lng: 120.56422, precision: "exact" }, // 馥域特區
  "quanguo-zhenpin": { lat: 24.19288, lng: 120.56304, precision: "exact" }, // 詮國臻品
  "chengjiang-chengbao": { lat: 24.21073, lng: 120.56997, precision: "exact" }, // 誠將城堡
  "lvhuo-house": { lat: 24.21455, lng: 120.56806, precision: "exact" }, // 綠活HOUSE
  "guanglin-yiyuan": { lat: 24.19744, lng: 120.56428, precision: "exact" }, // 廣林怡園
  "deguang-xingjing": { lat: 24.20733, lng: 120.56634, precision: "exact" }, // 德光興境
  "deguang-xingfu": { lat: 24.20848, lng: 120.55816, precision: "exact" }, // 德光興富
  "deguang-yuanhao": { lat: 24.19787, lng: 120.56803, precision: "exact" }, // 德光願好
  "deguang-yuanwang": { lat: 24.19726, lng: 120.56651, precision: "exact" }, // 德光願旺
  "shuheyuan": { lat: 24.2114, lng: 120.56221, precision: "exact" }, // 樹合院
  "hongyi-shu": { lat: 24.20972, lng: 120.5692, precision: "exact" }, // 鴻藝墅
  "green-h": { lat: 24.20977, lng: 120.55623, precision: "exact" }, // Green H

  /* ── 新光田最後 2 案（2026-09-04）—— ✅ 標完這兩筆，341 案全部有座標，清單裡不再有「未標位置」。 */
  "shidai-yijing": { lat: 24.19968, lng: 120.56601, precision: "exact" }, // 時代一景
  "biyi-guanyun": { lat: 24.19608, lng: 120.56384, precision: "exact" }, // 碧益觀雲

  /* ── 梧棲追加（2026-09-04 新增、2026-09-05 重點）──
     🔵 第一次他點的 24.25266/120.53491 落在「梧棲市區」色塊裡、離重劃區邊界 945 公尺；
        回報後他重點，新的點在**重劃區色塊內、離邊界 132 公尺**，往北移了 1,407 公尺，
        周圍是聯悅馨 76 m、中港雲頂1 148 m、長虹天擎 157 m（都是梧棲）—— area 與落點對上了。
     🔵 **這條驗證了「口頭給的區域跟他點的座標對不起來時，先回報、不要自己選一邊」** ——
        當初若自作主張改成梧棲市區，就是把一個重劃區的建案歸錯區。 */
  "hele-longrong": { lat: 24.26518, lng: 120.53289, precision: "exact" }, // 和樂龍融
  /* ── 梧棲市區前 27 案（2026-09-07，系統擁有者用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、區域都是梧棲市區、precision 全 exact、
     本批不重複、沒有覆蓋既有座標，**27 筆全部落在梧棲市區色塊內、也沒有落進別區**。
     🔵 兩筆貼著色塊邊緣但確實在內側：昌祐又1讚（東緣 120.5561，色塊到 120.5587）、
        全禧家和（南緣 24.2394，色塊到 24.2390）—— 不是畫錯，是那塊本來就長到那裡。
     🔵 30 公尺內沒有任何鄰居，這批不會在地圖上疊成一坨。
     ⚠️ 這行的「還剩幾案」會過期 —— **當下的數字一律用 `projectStats()` 算，不要抄註解。**
        （寫下時：梧棲市區 141 案沒座標、全站未標位置 142 筆。） */
  "juguo-jinghua": { lat: 24.26342, lng: 120.53376, precision: "exact" }, // 鉅國京華
  "zhonggang-shimao": { lat: 24.26338, lng: 120.53406, precision: "exact" }, // 中港世貿
  "one-plus-shengyou": { lat: 24.26164, lng: 120.53276, precision: "exact" }, // ONE PLUS昇祐商務中心
  "zhonggang-huangjia": { lat: 24.26141, lng: 120.53236, precision: "exact" }, // 中港皇家大樓
  "renai-luoma-shangye-mingxia-3": { lat: 24.26183, lng: 120.53486, precision: "exact" }, // 仁愛羅馬商業名廈3
  "huangjin-haian": { lat: 24.26201, lng: 120.53594, precision: "exact" }, // 黃金海岸
  "renai-luoma-shangye": { lat: 24.26147, lng: 120.53599, precision: "exact" }, // 仁愛羅馬商業
  "huangjia-jingguan": { lat: 24.26133, lng: 120.53509, precision: "exact" }, // 皇家景觀大樓
  "lingxiu-tianxia": { lat: 24.26116, lng: 120.53663, precision: "exact" }, // 領袖天廈
  "jiaguilin-huayuan": { lat: 24.26006, lng: 120.53885, precision: "exact" }, // 甲桂林花園大廈
  "zhonggang-tianxia": { lat: 24.26036, lng: 120.53771, precision: "exact" }, // 中港天廈
  "zhonggang-yunding-2": { lat: 24.26117, lng: 120.53783, precision: "exact" }, // 中港雲頂2
  "shengxi-zonghe": { lat: 24.26113, lng: 120.53832, precision: "exact" }, // 聖璽綜合大樓
  "zhonggang-huangxi": { lat: 24.26104, lng: 120.53878, precision: "exact" }, // 中港皇璽
  "zhonggang-huiguan": { lat: 24.26053, lng: 120.53916, precision: "exact" }, // 中港會館
  "lihuan-yuehao": { lat: 24.25399, lng: 120.53856, precision: "exact" }, // 立桓閱好書房
  "shengxi-yunding-jindian": { lat: 24.2577, lng: 120.54048, precision: "exact" }, // 聖璽雲頂金店
  "changyou-you1zan": { lat: 24.2524, lng: 120.55611, precision: "exact" }, // 昌祐又1讚
  "dadao-zhixing": { lat: 24.24911, lng: 120.55431, precision: "exact" }, // 大道之星
  "jiahong-shouyao": { lat: 24.2475, lng: 120.55302, precision: "exact" }, // 佳鋐首耀
  "dadao-100": { lat: 24.24606, lng: 120.55231, precision: "exact" }, // 大道100
  "yuqing-renjia": { lat: 24.24421, lng: 120.55007, precision: "exact" }, // 餘慶仁家
  "minhe-shouxi": { lat: 24.24857, lng: 120.5495, precision: "exact" }, // 民和首席
  "quanxi-jiahe": { lat: 24.23939, lng: 120.53118, precision: "exact" }, // 全禧家和
  "hesheng-jingzhan": { lat: 24.2403, lng: 120.52906, precision: "exact" }, // 禾盛晶綻
  "caipan-yinfu": { lat: 24.2407, lng: 120.52955, precision: "exact" }, // 采磐隱富
  "caipan-cangfu": { lat: 24.25685, lng: 120.5359, precision: "exact" }, // 采磐藏富
  /* ── 梧棲市區第二批 53 案（2026-09-07 稍晚，系統擁有者用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、區域都是梧棲市區、precision 全 exact、
     本批不重複、沒有覆蓋既有座標，**53 筆全部落在梧棲市區色塊內、也沒有落進別區**。
     🔵 三對 30 公尺內的鄰居，看過都是同系列或同街廓，不是重複標：
        竣吉大心 ↔ 竣吉大心2 25m、宣品靜觀 ↔ 宣品靜觀2 21m、立坤圓滿(民安二街) ↔ 日沐亦景 20m。
     🔵 這批把 9/7 早上新建的生活家、文化國宅，以及 9/5 就建好但一直沒位置的亞太企業家補上了。
     ⚠️ 剩幾案沒座標請用 `projectStats()` 算（寫下時：全站未標位置 90 筆）。 */
  "yatai-qiyejia": { lat: 24.26259, lng: 120.53288, precision: "exact" }, // 亞太企業家
  "wenhua-guozhai": { lat: 24.25049, lng: 120.53015, precision: "exact" }, // 文化國宅
  "yipin-tequ": { lat: 24.25021, lng: 120.54649, precision: "exact" }, // 一品特區
  "jiuchuan-mumuxin": { lat: 24.2608, lng: 120.5466, precision: "exact" }, // 九川木目心
  "renwen-chengshe": { lat: 24.25248, lng: 120.5339, precision: "exact" }, // 人文澄舍
  "renwen-chengshe-3": { lat: 24.24737, lng: 120.54898, precision: "exact" }, // 人文澄舍3
  "jiuwang-yipinju-2": { lat: 24.25261, lng: 120.54031, precision: "exact" }, // 久旺一品居2
  "jiachuan-yushu-3": { lat: 24.25379, lng: 120.5398, precision: "exact" }, // 家川御墅3
  "chenyou-senguan": { lat: 24.25292, lng: 120.53951, precision: "exact" }, // 晨右森觀
  "huamao-fangting": { lat: 24.25179, lng: 120.54038, precision: "exact" }, // 樺懋芳庭
  "shibao-xiangchen": { lat: 24.25169, lng: 120.5398, precision: "exact" }, // 世堡祥宸
  "huangjia-xinyu": { lat: 24.25027, lng: 120.54043, precision: "exact" }, // 皇家新寓
  "wuju-wushu": { lat: 24.25024, lng: 120.5409, precision: "exact" }, // 吾居吾墅
  "shiji-xiongwei-2": { lat: 24.24922, lng: 120.54133, precision: "exact" }, // 世紀雄偉2
  "yuqing-fengge": { lat: 24.25117, lng: 120.54231, precision: "exact" }, // 餘慶豐閣
  "junji-daxin-3": { lat: 24.25351, lng: 120.54222, precision: "exact" }, // 竣吉大心3
  "muguang-zhan": { lat: 24.25533, lng: 120.54476, precision: "exact" }, // 沐光湛
  "yunding-jinzuan-3": { lat: 24.25426, lng: 120.54607, precision: "exact" }, // 雲頂金鑽3
  "junji-daxin": { lat: 24.2536, lng: 120.54649, precision: "exact" }, // 竣吉大心
  "junji-daxin-2": { lat: 24.2534, lng: 120.54637, precision: "exact" }, // 竣吉大心2
  "zhongxiao-shouxi": { lat: 24.25305, lng: 120.54546, precision: "exact" }, // 忠孝首席
  "haozhai-zhimei": { lat: 24.25203, lng: 120.54554, precision: "exact" }, // 好宅製所緻美
  "shu-huayuan": { lat: 24.24859, lng: 120.54698, precision: "exact" }, // 墅花園
  "chengfeng-cangzhen": { lat: 24.24881, lng: 120.54763, precision: "exact" }, // 澄灃藏臻
  "shenghuo-jia": { lat: 24.26036, lng: 120.54017, precision: "exact" }, // 生活家
  "shengli-tianxia": { lat: 24.25873, lng: 120.53958, precision: "exact" }, // 勝麗天廈
  "chunmei-diyizhang": { lat: 24.25862, lng: 120.54143, precision: "exact" }, // 淳美第一章
  "xinfuming-chunmei-2": { lat: 24.2583, lng: 120.5413, precision: "exact" }, // 新富銘淳美2
  "guanyou-meishu": { lat: 24.2602, lng: 120.54315, precision: "exact" }, // 冠佑美墅
  "qiaoyi-iju": { lat: 24.26029, lng: 120.54266, precision: "exact" }, // 僑邑i居
  "fuyuan-yipin-6": { lat: 24.26164, lng: 120.54289, precision: "exact" }, // 富園一品6期
  "likun-yuanman-minan": { lat: 24.2591, lng: 120.54532, precision: "exact" }, // 立坤圓滿(民安二街)
  "rimu-yijing": { lat: 24.25927, lng: 120.54539, precision: "exact" }, // 日沐亦景
  "ziran-yangzhen": { lat: 24.25639, lng: 120.54557, precision: "exact" }, // 自然養真
  "songtao-yan-2": { lat: 24.25585, lng: 120.54674, precision: "exact" }, // 松濤硯2章
  "songtao-yan-1": { lat: 24.25645, lng: 120.54715, precision: "exact" }, // 松濤硯1章
  "pinde-daren-18": { lat: 24.25668, lng: 120.5489, precision: "exact" }, // 品德大仁18
  "yafu-onlife": { lat: 24.25703, lng: 120.54965, precision: "exact" }, // 雅富Onlife
  "huibao-dade": { lat: 24.25732, lng: 120.5487, precision: "exact" }, // 輝堡大德
  "xuanpin-defu": { lat: 24.25672, lng: 120.55041, precision: "exact" }, // 宣品德芙
  "xuanpin-cangsui": { lat: 24.25696, lng: 120.55056, precision: "exact" }, // 宣品藏穗
  "heya-darenwu": { lat: 24.25736, lng: 120.55076, precision: "exact" }, // 賀雅大人物
  "pinde-daren-24": { lat: 24.2557, lng: 120.5506, precision: "exact" }, // 品德大仁24
  "dazhuan-weimei": { lat: 24.25669, lng: 120.55217, precision: "exact" }, // 大撰唯美
  "zhizhe-wutong": { lat: 24.25684, lng: 120.55269, precision: "exact" }, // 知哲梧桐
  "shengyang-qingkong-2": { lat: 24.25571, lng: 120.55246, precision: "exact" }, // 聖揚晴空2
  "xuanpin-jingguan-2": { lat: 24.25474, lng: 120.55251, precision: "exact" }, // 宣品靜觀2
  "xuanpin-jingguan": { lat: 24.2547, lng: 120.55271, precision: "exact" }, // 宣品靜觀
  "heli-xingwu-tongshu": { lat: 24.25525, lng: 120.55383, precision: "exact" }, // 禾立興梧同墅
  "puyue-dunhe-2": { lat: 24.25657, lng: 120.55314, precision: "exact" }, // 璞悅敦和2
  "lifeng-dahe": { lat: 24.25681, lng: 120.55336, precision: "exact" }, // 麗豐大和
  "xinjun-chuyun": { lat: 24.25673, lng: 120.55373, precision: "exact" }, // 新竣初耘
  "haozhai-zhuoyue": { lat: 24.25691, lng: 120.55432, precision: "exact" }, // 好宅製所琢悅
  /* ── 梧棲市區第三批 43 案（2026-09-07 傍晚，系統擁有者用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、區域都是梧棲市區、precision 全 exact、
     本批不重複、沒有覆蓋既有座標，**43 筆全部落在梧棲市區色塊內、也沒有落進別區**。
     🔵 兩對 30 公尺內的鄰居：村懋璞悅2 ↔ 璞悅敦和 23m（同系列相鄰）、
        **生活養真 ↔ 人文澄舍3 只差 14m**（不同系列，看起來是同一街廓的兩棟）—— 已請他瞄一眼。
     🔵 **兩組跨區同系列這批有答案了**（他自己點的位置說話）：
        微笑大未來（梧棲市區）↔ 微笑大未來3（鹿寮萬家福）相距 **2,569 m**、
        村懋璞悅2（梧棲市區）↔ 村懋璞悅（鹿寮萬家福）相距 **704 m** ——
        **確實是不同地點的不同案，分開存是對的、不要合併。**
        剩青樸院2 ↔ 青樸院還沒答案（青樸院2 還沒座標）。 */
  "yunding-jinzuan-2": { lat: 24.25875, lng: 120.52825, precision: "exact" }, // 雲頂金鑽2
  "yushu-tiandi": { lat: 24.25851, lng: 120.52957, precision: "exact" }, // 御墅天地
  "yunding-jinzuan": { lat: 24.25688, lng: 120.52726, precision: "exact" }, // 雲頂金鑽
  "jiamei-bilu": { lat: 24.25417, lng: 120.52737, precision: "exact" }, // 佳美碧綠
  "zhenxiang-wuju": { lat: 24.25372, lng: 120.53458, precision: "exact" }, // 臻詳吾居
  "shulifang-2": { lat: 24.25075, lng: 120.53219, precision: "exact" }, // 墅立方2
  "kuncheng-xiangfuyu": { lat: 24.24974, lng: 120.53315, precision: "exact" }, // 堃晟享富御
  "huangjia-xinyuan-2": { lat: 24.25043, lng: 120.5252, precision: "exact" }, // 皇家新園2期
  "baizhan-baisheng-2": { lat: 24.24428, lng: 120.53416, precision: "exact" }, // 百戰百勝2
  "heyuan-21": { lat: 24.24521, lng: 120.5349, precision: "exact" }, // 荷園21
  "jingshangsen-2": { lat: 24.24503, lng: 120.53602, precision: "exact" }, // 井上森2
  "shulifang": { lat: 24.24332, lng: 120.53591, precision: "exact" }, // 墅立方
  "heyuan-17": { lat: 24.24529, lng: 120.53824, precision: "exact" }, // 荷園17
  "zhonggang-haoxue": { lat: 24.24256, lng: 120.53994, precision: "exact" }, // 中港好學
  "shanjing-yan": { lat: 24.24894, lng: 120.55085, precision: "exact" }, // 山景硯
  "zhonggang-zhenzuan": { lat: 24.26028, lng: 120.53606, precision: "exact" }, // 中港真鑽
  "taiju-damei": { lat: 24.25728, lng: 120.53808, precision: "exact" }, // 太聚大美
  "yujing-renmei": { lat: 24.25606, lng: 120.53746, precision: "exact" }, // 淯璟仁美
  "yangguang-wish": { lat: 24.25447, lng: 120.53588, precision: "exact" }, // 暘光Wish
  "weixiao-daweilai": { lat: 24.25647, lng: 120.5406, precision: "exact" }, // 微笑大未來
  "jindian-yusuo": { lat: 24.25673, lng: 120.53943, precision: "exact" }, // 金典寓所
  "tianmu-zhongyang": { lat: 24.2557, lng: 120.53984, precision: "exact" }, // 天睦中央親鄰
  "shengxi-huangdi": { lat: 24.25549, lng: 120.54217, precision: "exact" }, // 聖璽皇邸大樓
  "renli-qingmei": { lat: 24.25196, lng: 120.54758, precision: "exact" }, // 仁里晴美
  "futeng-fengshang": { lat: 24.25181, lng: 120.54846, precision: "exact" }, // 富騰峰尚
  "qiqi-yueshe-7": { lat: 24.25396, lng: 120.54834, precision: "exact" }, // 啟碁悅舍7
  "zhen-xingfu": { lat: 24.25176, lng: 120.55005, precision: "exact" }, // 臻幸福
  "gongyuan-shouxi-2": { lat: 24.25099, lng: 120.54899, precision: "exact" }, // 公園首席2
  "heping-dazhai": { lat: 24.24943, lng: 120.54945, precision: "exact" }, // 和萍大宅
  "qiaoyi-puli-2": { lat: 24.24977, lng: 120.55075, precision: "exact" }, // 僑邑璞麗2
  "senbaofu-6": { lat: 24.25009, lng: 120.55092, precision: "exact" }, // 森堡富6
  "shiji-xiongwei": { lat: 24.24895, lng: 120.55023, precision: "exact" }, // 世紀雄偉
  "changyou-u-city": { lat: 24.25079, lng: 120.55131, precision: "exact" }, // 昌祐U City
  "hefeng-yijing-6": { lat: 24.24803, lng: 120.5492, precision: "exact" }, // 和風逸境6
  "shenghuo-yangzhen": { lat: 24.24724, lng: 120.54897, precision: "exact" }, // 生活養真
  "shouyi-guobao": { lat: 24.25144, lng: 120.55186, precision: "exact" }, // 首邑國寶
  "shiyi-shu": { lat: 24.24986, lng: 120.55244, precision: "exact" }, // 拾壹墅
  "yushujia-19": { lat: 24.25037, lng: 120.5537, precision: "exact" }, // 御墅家19
  "wanshi-ruyi": { lat: 24.25045, lng: 120.55406, precision: "exact" }, // 萬事如邑
  "yujianhai": { lat: 24.25018, lng: 120.5545, precision: "exact" }, // 寓見海
  "cunmao-puyue-2": { lat: 24.24966, lng: 120.55372, precision: "exact" }, // 村懋璞悅2
  "puyue-dunhe": { lat: 24.24946, lng: 120.55377, precision: "exact" }, // 璞悅敦和
  "wenqing-hui": { lat: 24.24689, lng: 120.55286, precision: "exact" }, // 文青匯
  /* ── 梧棲市區第四批 17 案（2026-09-07 晚上，系統擁有者用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、區域都是梧棲市區、precision 全 exact、
     本批不重複、沒有覆蓋既有座標，**17 筆全部落在梧棲市區色塊內、也沒有落進別區**。
     🔵 一對 30 公尺內的鄰居：和唐財神 ↔ 磐石珍藏 18m（同街廓兩棟）。

     ✅ **當時「仁愛羅馬」那筆座標刻意沒收（他點到臨港路以西的港區，離自己同系列兩案 3.3～3.4 km），
        2026-09-07 他的答覆是「仁愛羅馬移除」—— 整案已刪，所以那個座標永遠不會用到了。**
        🔵 這次又驗證一遍：**座標對不起來時先回報、不要自己挑一邊改。**
        當初若自作主張把圖釘挪到同系列旁邊，就是把一個他要刪的案子留在地圖上、還給了假位置。 */
  "jiamei-chengken": { lat: 24.23992, lng: 120.54804, precision: "exact" }, // 佳美城肯
  "hetang-caishen": { lat: 24.2401, lng: 120.54884, precision: "exact" }, // 和唐財神
  "panshi-zhencang": { lat: 24.24024, lng: 120.54892, precision: "exact" }, // 磐石珍藏
  "liangju-cengfeng": { lat: 24.24063, lng: 120.54908, precision: "exact" }, // 良居層峰
  "zhimao-langjing-2": { lat: 24.24023, lng: 120.54815, precision: "exact" }, // 智茂朗境2
  "dunyue-3": { lat: 24.24185, lng: 120.54833, precision: "exact" }, // 敦悅3
  "shengxing-fengchuan": { lat: 24.2406, lng: 120.545, precision: "exact" }, // 勝興豐川
  "zhihe-yangzhen": { lat: 24.24138, lng: 120.54439, precision: "exact" }, // 致和養真
  "heyuan-18": { lat: 24.24203, lng: 120.54455, precision: "exact" }, // 荷園18
  "weixiao-meile": { lat: 24.25615, lng: 120.55512, precision: "exact" }, // 微笑美樂
  "wuai-wuqi": { lat: 24.25559, lng: 120.55544, precision: "exact" }, // 吾愛吾棲
  "liuyi-wodejia-8": { lat: 24.25572, lng: 120.55489, precision: "exact" }, // 六億我的家8
  "yuanman-boai": { lat: 24.25525, lng: 120.55496, precision: "exact" }, // 圓滿博愛
  "jiachang-xiyan-6": { lat: 24.25698, lng: 120.55492, precision: "exact" }, // 佳昌喜硯6
  "guoji-shangye": { lat: 24.261, lng: 120.53727, precision: "exact" }, // 國際商業大樓
  "tiankong-shu": { lat: 24.25046, lng: 120.55296, precision: "exact" }, // 天空墅
  "taiju-huamei": { lat: 24.2556, lng: 120.55673, precision: "exact" }, // 太聚華美
  /* ── 梧棲市區第五批 17 案（2026-09-07 深夜，系統擁有者用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、區域都是梧棲市區、precision 全 exact、
     沒有覆蓋既有座標，**18 筆全部落在梧棲市區色塊內、也沒有落進別區**。
     ⚠️ **他給了 18 行但只有 17 案：「君業皇居」貼了兩次**（24.24804/120.54406 與 24.24809/120.54414，
        相距 10 公尺）。**取後面那筆** —— 後貼的是重點過的，而且 JS 物件字面值本來就是後面蓋前面，
        兩者一致。10 公尺在畫面上看不出差別，但留兩行會讓之後的 id 稽核一直報重複。 */
  "shiji-xiongwei-3": { lat: 24.2487, lng: 120.54537, precision: "exact" }, // 世紀雄偉3
  "yanmei-banfu-8": { lat: 24.24887, lng: 120.5467, precision: "exact" }, // 彥美班芙8
  "renli-wenyuan": { lat: 24.256, lng: 120.55641, precision: "exact" }, // 仁里文園
  "shiji-xiongwei-5": { lat: 24.24546, lng: 120.53385, precision: "exact" }, // 世紀雄偉5
  "minan-yijing-huaxia": { lat: 24.25987, lng: 120.54758, precision: "exact" }, // 民安易境華廈區
  "likun-yuanman-11": { lat: 24.25897, lng: 120.54741, precision: "exact" }, // 立坤圓滿11
  "hesheng-haoyang": { lat: 24.2418, lng: 120.52969, precision: "exact" }, // 禾盛好漾
  "guangwei-zhenpin": { lat: 24.25897, lng: 120.53348, precision: "exact" }, // 光崴臻品
  "yujun-yuansu": { lat: 24.24478, lng: 120.54735, precision: "exact" }, // 宇竣原宿
  "jingyi-heya": { lat: 24.2441, lng: 120.5493, precision: "exact" }, // 敬益和雅
  "baifa-yuansenhuo-2": { lat: 24.24947, lng: 120.55294, precision: "exact" }, // 百發原森活2
  "lvhuo-casa": { lat: 24.2509, lng: 120.55379, precision: "exact" }, // 綠活CASA
  "qiaoli-i-do": { lat: 24.25017, lng: 120.55273, precision: "exact" }, // 喬立I DO
  "xinfuming-yaqi": { lat: 24.25125, lng: 120.55322, precision: "exact" }, // 新富銘雅砌
  "zhumao-wojia": { lat: 24.25214, lng: 120.5515, precision: "exact" }, // 住茂我家
  "junye-huangju": { lat: 24.24809, lng: 120.54414, precision: "exact" }, // 君業皇居
  "hongguan-dibao": { lat: 24.25729, lng: 120.55334, precision: "exact" }, // 宏觀帝堡
  /* ── 🏁 最後 20 案（2026-09-07 深夜，系統擁有者用 /map?fix=1 親手點的）──
     **這批補完，全站每一案都有座標了，「未標位置」歸零。**
     核對過：id 全部存在、案名與註解相符、precision 全 exact、本批不重複、沒有覆蓋既有座標。
     🔵 **這次驗證改成「每一筆比對它自己那一區的色塊」**（`scratchpad/v4.mjs`），不是寫死單一區 ——
        因為這批橫跨兩區：梧棲市區 18、清水市區 2。**20/20 都落在自己那一區裡。**
     🟢 **青樸院2 這根圖釘同時驗證了他前一批的改區**：他說「青樸院2 改清水市區」時這案還沒座標、
        改區沒辦法驗；這次他點的 24.26111/120.54843 **確實落在清水市區色塊內** —— 改對了。
     ⚠️ 三對 30 公尺內的鄰居，同系列那對正常，另外兩對是不同系列、已請他瞄一眼：
        荷園19 ↔ 荷園20 16m（同系列相鄰）、**淯璟馨閣 ↔ 禾盛好漾 11m**、
        **雲磊瑞安一號別墅 ↔ 寓見海 22m**。 */
  "pinquan-heyuan-9": { lat: 24.24179, lng: 120.54264, precision: "exact" }, // 品荃荷園9
  "pinde-shengmuhui": { lat: 24.24674, lng: 120.53615, precision: "exact" }, // 品德聖母會
  "hafo-xueyuan": { lat: 24.24617, lng: 120.54111, precision: "exact" }, // 哈佛學苑
  "yujian-gongyuan": { lat: 24.25169, lng: 120.54755, precision: "exact" }, // 御見公園
  "yujing-xinge": { lat: 24.24184, lng: 120.52959, precision: "exact" }, // 淯璟馨閣
  "heyuan-19": { lat: 24.24168, lng: 120.54221, precision: "exact" }, // 荷園19
  "heyuan-20": { lat: 24.24156, lng: 120.54213, precision: "exact" }, // 荷園20
  "luze-ju": { lat: 24.24484, lng: 120.55189, precision: "exact" }, // 鹿澤聚
  "shengbang-lvyi-6": { lat: 24.26022, lng: 120.54717, precision: "exact" }, // 勝邦綠邑6
  "fuda-tiandi-5": { lat: 24.25065, lng: 120.5546, precision: "exact" }, // 富大天地5
  "yunlei-ruian-1": { lat: 24.2501, lng: 120.5547, precision: "exact" }, // 雲磊瑞安一號別墅
  "ruihan-jingcai": { lat: 24.25821, lng: 120.55633, precision: "exact" }, // 瑞漢精彩
  "shengxi-yishu": { lat: 24.26325, lng: 120.53447, precision: "exact" }, // 聖璽藝術大樓
  "dingshang-fuyi-2": { lat: 24.25589, lng: 120.5404, precision: "exact" }, // 鼎上富邑2
  "dingji-rongyuan": { lat: 24.24789, lng: 120.53952, precision: "exact" }, // 鼎濟融圓
  "xuemeishu": { lat: 24.25824, lng: 120.54986, precision: "exact" }, // 學美墅
  "lantu-uni": { lat: 24.25839, lng: 120.5494, precision: "exact" }, // 藍圖UNI
  "xinfuyu-fengsui-10": { lat: 24.25466, lng: 120.54412, precision: "exact" }, // 鑫富裕豐穗10
  "qingpu-yuan-2": { lat: 24.26111, lng: 120.54843, precision: "exact" }, // 青樸院2
  "deyi-chengyi-2": { lat: 24.26323, lng: 120.54741, precision: "exact" }, // 德邑澄邑2
  /* ── 清水市區第一批 36 案（2026-09-17，系統擁有者用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、precision 全 exact、本批不重複、沒有覆蓋既有座標，
     **36 筆全部落在清水市區色塊內**（每一筆比對它自己那一區，不是寫死單一區）。
     🔵 三對 30 公尺內的鄰居：大砌天下8 ↔ 大砌天下9 25m（同系列）、
        沅臻高境 ↔ 森堡富第3 20m、樂穥忠孝 ↔ 仁里時上 27m —— 清水市區這一帶本來就密。
     ⚠️ 剩幾案沒座標請用 `projectStats()` 算（寫下時：全站未標位置 95 筆，全在清水市區）。 */
  "weifeng-yipin-2": { lat: 24.26259, lng: 120.5451, precision: "exact" }, // 微風一品2
  "changlin-qingshidai-2": { lat: 24.26326, lng: 120.54565, precision: "exact" }, // 長霖青世代2
  "aofeng-guangchang": { lat: 24.26394, lng: 120.54795, precision: "exact" }, // 鰲豐廣場
  "chengyi": { lat: 24.26439, lng: 120.54782, precision: "exact" }, // 澄邑
  "qingshui-mashangfa": { lat: 24.2642, lng: 120.54973, precision: "exact" }, // 清水馬上發
  "liangju-qishang": { lat: 24.26435, lng: 120.55055, precision: "exact" }, // 良鉅柒尚
  "hefeng-yijing-8": { lat: 24.26258, lng: 120.55231, precision: "exact" }, // 和風逸境8
  "xinrui-tiandi": { lat: 24.26062, lng: 120.55181, precision: "exact" }, // 新銳天地
  "lanting-yan": { lat: 24.2609, lng: 120.55165, precision: "exact" }, // 蘭庭硯
  "renai-yishu": { lat: 24.26066, lng: 120.55116, precision: "exact" }, // 仁愛易墅
  "zhaoguo-i-style": { lat: 24.26145, lng: 120.55561, precision: "exact" }, // 兆國I Style
  "likun-yuanman-12": { lat: 24.25981, lng: 120.55606, precision: "exact" }, // 立坤圓滿12
  "guilin-zhuangyuan-3": { lat: 24.2593, lng: 120.55586, precision: "exact" }, // 貴臨狀元3
  "xinye-zhiguang-senlin": { lat: 24.26268, lng: 120.55441, precision: "exact" }, // 新業織光森鄰
  "xinfuming-yaqi-2": { lat: 24.26243, lng: 120.55601, precision: "exact" }, // 新富銘雅砌2
  "hefeng-yijing-7": { lat: 24.26254, lng: 120.55696, precision: "exact" }, // 和風逸境7
  "leshu-zhongxiao": { lat: 24.26066, lng: 120.55841, precision: "exact" }, // 樂穥忠孝
  "renli-shishang": { lat: 24.26065, lng: 120.55868, precision: "exact" }, // 仁里時上
  "fuli-dayuan": { lat: 24.26151, lng: 120.55892, precision: "exact" }, // 富禮大院
  "renli-xinyuan-dalou": { lat: 24.25884, lng: 120.55702, precision: "exact" }, // 仁里欣願大樓
  "renli-xinyuan-toutian": { lat: 24.2587, lng: 120.55769, precision: "exact" }, // 仁里欣願透天區
  "senbaofu-8": { lat: 24.25814, lng: 120.56053, precision: "exact" }, // 森堡富8
  "senbaofu-9": { lat: 24.25816, lng: 120.56202, precision: "exact" }, // 森堡富9
  "langlang-tianqing": { lat: 24.2592, lng: 120.56247, precision: "exact" }, // 朗朗天晴
  "jianyuan-yuzhishu": { lat: 24.26042, lng: 120.56403, precision: "exact" }, // 建元御之墅
  "yuanzhen-gaojing": { lat: 24.26056, lng: 120.56511, precision: "exact" }, // 沅臻高境
  "senbaofu-di-3": { lat: 24.26073, lng: 120.56516, precision: "exact" }, // 森堡富第3
  "getai-fuyi": { lat: 24.26064, lng: 120.56569, precision: "exact" }, // 格太富邑
  "shiguang-fika": { lat: 24.26028, lng: 120.56614, precision: "exact" }, // 蒔光FIKA
  "junbang-zhiqing": { lat: 24.2605, lng: 120.56728, precision: "exact" }, // 俊邦植青
  "junbang-zhiqing-2": { lat: 24.26047, lng: 120.56665, precision: "exact" }, // 俊邦植青2
  "daqi-tianxia-6": { lat: 24.25919, lng: 120.56812, precision: "exact" }, // 大砌天下6
  "daqi-tianxia-8": { lat: 24.25959, lng: 120.56965, precision: "exact" }, // 大砌天下8
  "daqi-tianxia-9": { lat: 24.25981, lng: 120.5696, precision: "exact" }, // 大砌天下9
  "fuyu-zhongyang-gongyuan": { lat: 24.26007, lng: 120.57051, precision: "exact" }, // 富宇中央公園
  /* ── 清水市區第二批 40 案（2026-09-17，系統擁有者用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、precision 全 exact、本批不重複、沒有覆蓋既有座標，
     **40 筆全部落在清水市區色塊內**；30 公尺內一對鄰居都沒有。 */
  "dunpu-meixue": { lat: 24.26685, lng: 120.57154, precision: "exact" }, // 敦璞美學
  "dunpu-meixue-2": { lat: 24.2659, lng: 120.57176, precision: "exact" }, // 敦璞美學2
  "qingmeiju": { lat: 24.26729, lng: 120.57167, precision: "exact" }, // 清美居
  "mingren-shijia-dalou": { lat: 24.26662, lng: 120.57696, precision: "exact" }, // 名人世家大樓區
  "mingyuan-fuyu": { lat: 24.26703, lng: 120.57639, precision: "exact" }, // 名苑富域
  "oudu-jingzuan": { lat: 24.26716, lng: 120.57745, precision: "exact" }, // 歐都晶鑽
  "quanzhu-aofeng-moma": { lat: 24.26994, lng: 120.57925, precision: "exact" }, // 佺築鰲峰MOMA
  "tianbao-shangye": { lat: 24.27172, lng: 120.57618, precision: "exact" }, // 天寶商業大樓
  "qingsongzuan": { lat: 24.27359, lng: 120.5769, precision: "exact" }, // 清崧鑽
  "xiangshangju": { lat: 24.27341, lng: 120.57538, precision: "exact" }, // 巷上居
  "fuyu-dayue": { lat: 24.2731, lng: 120.57444, precision: "exact" }, // 富宇大悦
  "hanyu-lvdi": { lat: 24.27264, lng: 120.57436, precision: "exact" }, // 漢宇綠第華廈區
  "fuyu-daju": { lat: 24.27463, lng: 120.57507, precision: "exact" }, // 富宇大琚
  "wuquan-jinghua-2": { lat: 24.27526, lng: 120.57475, precision: "exact" }, // 五權京華2
  "changpin-zhuangyuan": { lat: 24.27508, lng: 120.57439, precision: "exact" }, // 昶品莊園
  "jinbang-cangfu": { lat: 24.27791, lng: 120.57426, precision: "exact" }, // 金邦藏富
  "dingjia-qianmei": { lat: 24.27255, lng: 120.57037, precision: "exact" }, // 鼎佳謙美
  "rongyao-zhixing": { lat: 24.27214, lng: 120.56938, precision: "exact" }, // 榮耀之星
  "senbao-tianguan": { lat: 24.27047, lng: 120.57112, precision: "exact" }, // 森堡天冠
  "lvhuo-bali": { lat: 24.26997, lng: 120.57033, precision: "exact" }, // 綠活峇里
  "damei-qingquan": { lat: 24.27023, lng: 120.56841, precision: "exact" }, // 大美清泉
  "puyi-xilie-6": { lat: 24.26754, lng: 120.56903, precision: "exact" }, // 璞邑系列6
  "puyi-jiufu": { lat: 24.26661, lng: 120.56668, precision: "exact" }, // 璞邑九賦
  "pusen-yupinyuan": { lat: 24.26638, lng: 120.56729, precision: "exact" }, // 璞森御品苑
  "yongshun-yafu-3": { lat: 24.266, lng: 120.56595, precision: "exact" }, // 勇順雅富3
  "xiyan-5": { lat: 24.26548, lng: 120.56759, precision: "exact" }, // 喜硯5
  "jiachang-xiyan-7": { lat: 24.26576, lng: 120.56778, precision: "exact" }, // 佳昌喜硯7
  "xindouhui": { lat: 24.26601, lng: 120.56445, precision: "exact" }, // 新都匯
  "qingyunfu": { lat: 24.2639, lng: 120.56371, precision: "exact" }, // 青雲賦
  "leshu-nanshe": { lat: 24.26377, lng: 120.56435, precision: "exact" }, // 樂穥南社
  "heyi-yafu-5": { lat: 24.26398, lng: 120.56543, precision: "exact" }, // 合億雅富5
  "hesheng-riguang-senhuo": { lat: 24.26403, lng: 120.56182, precision: "exact" }, // 禾盛日光森活
  "yuqing-fengge-2": { lat: 24.26439, lng: 120.56083, precision: "exact" }, // 餘慶豐閣2
  "shishang-qingquan": { lat: 24.2637, lng: 120.56168, precision: "exact" }, // 石上清泉
  "honglihui": { lat: 24.26391, lng: 120.56111, precision: "exact" }, // 鴻利匯
  "fuhuayuan-toutian": { lat: 24.26402, lng: 120.56076, precision: "exact" }, // 馥花園透天區
  "fuhuayuan-huaxia": { lat: 24.26415, lng: 120.56042, precision: "exact" }, // 馥花園華廈區
  "senbaofu-7": { lat: 24.26292, lng: 120.56078, precision: "exact" }, // 森堡富7
  "zhaoguo-zhuoyi": { lat: 24.26327, lng: 120.55885, precision: "exact" }, // 兆國琢藝
  "shangrui-shoufu": { lat: 24.26676, lng: 120.56098, precision: "exact" }, // 上睿首馥
  /* ── 清水市區第三批 11 案（2026-09-17，系統擁有者用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、precision 全 exact、本批不重複、沒有覆蓋既有座標，
     **11 筆全部落在清水市區色塊內**；30 公尺內零鄰居。
     ⚠️ **同一次他說「已經標記的三和圓沐光移除重點」，那一筆座標已刪** ——
        原本是 24.27745/120.56683（量過是落在清水市區色塊內的，所以不是我判錯，是他要換位置）。
        **移除而不是留著等他覆蓋**是照他講的做：留著的話校正模式的下拉會標「（已標）」、
        自動跳號也會跳過它，他反而不好找。 */
  "yangming-guomao-bc": { lat: 24.27063, lng: 120.55994, precision: "exact" }, // 陽明果貿新城BC區
  "yangming-guomao-a": { lat: 24.27194, lng: 120.55991, precision: "exact" }, // 陽明果貿新城A區
  "zhifu-haohao-dalou": { lat: 24.27435, lng: 120.55682, precision: "exact" }, // 致富好好大樓區
  "zhifu-haohao-toutian": { lat: 24.27467, lng: 120.55694, precision: "exact" }, // 致富好好透天區
  "zhifu-haoyue": { lat: 24.27433, lng: 120.55747, precision: "exact" }, // 致富好悅
  "zhangqing-yanyuan": { lat: 24.27165, lng: 120.56473, precision: "exact" }, // 彰慶晏苑
  "wuxiu-yipin": { lat: 24.27553, lng: 120.56042, precision: "exact" }, // 武秀一品
  "wuxiu-yipin-2": { lat: 24.27547, lng: 120.55997, precision: "exact" }, // 武秀一品2
  "fuanju": { lat: 24.27652, lng: 120.56154, precision: "exact" }, // 富安居
  "weixiao-zhenmei": { lat: 24.27696, lng: 120.56272, precision: "exact" }, // 微笑臻美
  "jiuchao-diancang": { lat: 24.27642, lng: 120.56293, precision: "exact" }, // 玖晁典藏
  /* ── 2026-09-29 他用 /map?fix=1 親手點的 19 案 ──
     核對過：id 全部存在、案名與註解相符、precision 全 exact、本批不重複、沒有覆蓋既有座標。
     30 公尺內只有一對鄰居：時間之旅華廈區 ↔ 透天區 29 m（同一案拆兩筆，本來就該貼在一起）。

     🔵 清水市區 15 筆全部落在清水市區色塊內，只有久旺帝堡5 露出邊界 **11 公尺** —— 那是雜訊，不動。

     🔴 **梧棲那 4 筆全部落在梧棲市區色塊外，而且不在任何色塊裡** ——
        御墅青安 168 m、御墅大境 281 m、綠園臻品8 865 m、綠園臻品9 896 m（都在色塊南邊）。
        綠園臻品那兩筆離最近的三塊（關連工業區 817/827、梧棲市區 865/896、沙鹿火車站 918/923）
        幾乎等距，是三塊之間的空隙。
        ⚠️ **這四案正好就是他寫「梧棲區」而不是「梧棲市區」的那四案**（9/18 御墅青安、9/19 其餘三案），
        當初存進梧棲市區時就標了「他寫梧棲區、先放梧棲市區、等座標來驗」—— 現在座標驗出來是不合。
     ✅ **2026-10-15 他拍板選③：讓圖釘露在色塊外。** 當時列的三條路是：
          ① 比照龍井開一個「梧棲區」收容區；② 把梧棲市區色塊往南拉；③ 讓圖釘露在色塊外——
        原本備註③不適用「官方界線外不是 bug」那條（那條是官方界線專用，這塊色塊是他自己手繪的），
        但他這次就是明確選了③，等於他本人把那個待遇延伸套用到這塊手繪商圈。
        **area 維持「梧棲市區」不動、不開收容區、不挪色塊、不用改任何程式**——這則註解留著當佐證。
        ⚠️ 這個延伸只對「梧棲市區」這一塊成立，**不要自動套用到其他手繪商圈**（遇到類似狀況還是要先問）。
     🔵 座標本身先寫進來是安全的：COORDS 用 id 當 key、跟 area 無關，他之後改哪一區都不用重點。 */
  "yushu-qingan": { lat: 24.23891, lng: 120.53338, precision: "exact" }, // 御墅青安
  "yushu-dajing": { lat: 24.239, lng: 120.53464, precision: "exact" }, // 御墅大境
  "lvyuan-zhenpin-9": { lat: 24.23358, lng: 120.53814, precision: "exact" }, // 綠園臻品9
  "lvyuan-zhenpin-8": { lat: 24.23401, lng: 120.53822, precision: "exact" }, // 綠園臻品8
  "jiuwang-dibao-5": { lat: 24.28173, lng: 120.55515, precision: "exact" }, // 久旺帝堡5
  "wuquan-zhenzuan": { lat: 24.27598, lng: 120.55896, precision: "exact" }, // 五權真鑽
  "deyu-shidai-chuanjia": { lat: 24.28031, lng: 120.56105, precision: "exact" }, // 德育世代傳家
  "fengsheng-fuhua-2": { lat: 24.2799, lng: 120.56189, precision: "exact" }, // 豐陞馥華2
  "lidong-fengcai": { lat: 24.26953, lng: 120.57448, precision: "exact" }, // 立東峰采
  "aofeng-shengjing": { lat: 24.26942, lng: 120.57408, precision: "exact" }, // 鰲峰盛景
  "aofeng-shuizhan": { lat: 24.27015, lng: 120.57231, precision: "exact" }, // 鰲峰水棧
  "qingshangqing": { lat: 24.28089, lng: 120.56697, precision: "exact" }, // 清上青
  "fuyu-shiguang": { lat: 24.28022, lng: 120.56652, precision: "exact" }, // 富宇蒔光
  "shijian-zhilv-huaxia": { lat: 24.27989, lng: 120.56555, precision: "exact" }, // 時間之旅華廈區
  "shijian-zhilv-toutian": { lat: 24.27998, lng: 120.56528, precision: "exact" }, // 時間之旅透天區
  "lvhuo-shiguang": { lat: 24.28048, lng: 120.56484, precision: "exact" }, // 綠活蒔光
  "yushujia-8": { lat: 24.28034, lng: 120.564, precision: "exact" }, // 御墅家8
  "renli-senguan": { lat: 24.27923, lng: 120.57013, precision: "exact" }, // 仁里森觀
  "tiandishang": { lat: 24.27854, lng: 120.56851, precision: "exact" }, // 天地賞
  /* ── 2026-09-29 第二批 23 案（他用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、precision 全 exact、本批不重複、沒有覆蓋既有座標，
     **23 筆全部落在清水市區色塊內**。
     🔵 **三和圓沐光回來了** —— 9/17 他說「已經標記的三和圓沐光移除重點」，那筆座標當時刪掉了
        （原本 24.27745/120.56683），這次他重點在 24.27631/120.56315，差約 390 公尺。
     🔵 兩對 30 公尺內的鄰居：立東公園院 ↔ 立東富園邸 22m（同建商相鄰兩案）、
        三和圓沐光 ↔ 玖晁典藏 25m —— 清水市區這一帶本來就密。 */
  "liuyi-wodejia-2": { lat: 24.27016, lng: 120.54665, precision: "exact" }, // 六億我的家2
  "jiali-winner": { lat: 24.27062, lng: 120.54909, precision: "exact" }, // 嘉麗Winner
  "weixiao-shanghao": { lat: 24.27232, lng: 120.54682, precision: "exact" }, // 微笑上好
  "huangjia-xinyuan-3": { lat: 24.26775, lng: 120.54937, precision: "exact" }, // 皇家新園3
  "qiqi-yueshe-9": { lat: 24.26795, lng: 120.55077, precision: "exact" }, // 啓碁悅舍9
  "lisheng-shouxi": { lat: 24.26822, lng: 120.55162, precision: "exact" }, // 勵盛首璽
  "changrui-mingriyao": { lat: 24.26623, lng: 120.54819, precision: "exact" }, // 昌銳明日耀
  "senbaofu-11": { lat: 24.26544, lng: 120.55188, precision: "exact" }, // 森堡富11
  "weilan-zhiyi-dalou": { lat: 24.26794, lng: 120.54722, precision: "exact" }, // 蔚藍之邑大樓區
  "weilan-zhiyi-toutian": { lat: 24.2675, lng: 120.54713, precision: "exact" }, // 蔚藍之邑透天區
  "zhenfuyu": { lat: 24.27177, lng: 120.5494, precision: "exact" }, // 臻富御
  "jiamei-bilu-2": { lat: 24.26743, lng: 120.55194, precision: "exact" }, // 佳美碧綠2
  "zhifu-zhongqing": { lat: 24.274, lng: 120.55809, precision: "exact" }, // 致富中清
  "lidong-gongyuanyuan": { lat: 24.27561, lng: 120.55515, precision: "exact" }, // 立東公園院
  "lidong-fuyuandi": { lat: 24.2758, lng: 120.55521, precision: "exact" }, // 立東富園邸
  "siji-feng": { lat: 24.27891, lng: 120.56246, precision: "exact" }, // 四季豐
  "shangrui-aiyue": { lat: 24.27986, lng: 120.5612, precision: "exact" }, // 上睿愛閱
  "ruixin-junpin": { lat: 24.28082, lng: 120.56223, precision: "exact" }, // 瑞鑫君品
  "sanheyuan-muguang": { lat: 24.27631, lng: 120.56315, precision: "exact" }, // 三和圓沐光
  "yushu-dengfeng": { lat: 24.27332, lng: 120.56775, precision: "exact" }, // 御墅登峰
  "senbaofu-di": { lat: 24.27414, lng: 120.56751, precision: "exact" }, // 森堡富第
  "xiangyi-zhenpin-9": { lat: 24.27681, lng: 120.56541, precision: "exact" }, // 祥邑臻品9
  "yongzhu-zhencheng": { lat: 24.27373, lng: 120.56718, precision: "exact" }, // 永築臻澄
  /* ── 2026-10-01 龍井車站商圈 28 案（他用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、precision 全 exact、本批不重複、沒有覆蓋既有座標，
     **28 筆全部落在龍井車站商圈色塊內**。30 公尺內只有一對：中港大鎮 ↔ 御璽國寶 26 m。
     🔴 **這是龍井第一次有圖釘** —— 在這之前龍井 107 案一個座標都沒有，
        `LeafletMap.tsx` 的 PIN_GROUPS 雖然 2026-09-19 就加了三組，但 MIN_CLUSTER=2 一直沒觸發。
        **龍井車站商圈的膠囊從這一批開始會出現**；中央路與田中仍是 0 座標、還不會有膠囊。 */
  "money-manni-2-toutian": { lat: 24.21565, lng: 120.5479, precision: "exact" }, // MONEY曼尼2透天區
  "money-manni-2-huaxia": { lat: 24.21597, lng: 120.54771, precision: "exact" }, // MONEY曼尼2華廈區
  "lvhuo-ai-shiguang-toutian": { lat: 24.21443, lng: 120.54757, precision: "exact" }, // 綠活薆蒔光透天區
  "lvhuo-ai-shiguang-huaxia": { lat: 24.21484, lng: 120.54701, precision: "exact" }, // 綠活薆蒔光華廈區
  "tianzhuang-wuyu": { lat: 24.21351, lng: 120.54727, precision: "exact" }, // 田庄吾寓
  "yuxi-qinjia": { lat: 24.21268, lng: 120.54913, precision: "exact" }, // 御璽親家
  "yuxi-jinghua": { lat: 24.21243, lng: 120.54958, precision: "exact" }, // 御璽京華
  "zhonggang-dazhen": { lat: 24.21202, lng: 120.54904, precision: "exact" }, // 中港大鎮
  "yuxi-guobao": { lat: 24.2119, lng: 120.54926, precision: "exact" }, // 御璽國寶
  "futeng-yang-house": { lat: 24.21596, lng: 120.55021, precision: "exact" }, // 富騰漾HOUSE
  "yuguo-fengsheng": { lat: 24.21203, lng: 120.55099, precision: "exact" }, // 裕國豐盛
  "mingmen-xiangyuan": { lat: 24.20919, lng: 120.54966, precision: "exact" }, // 名門鄉園
  "shengyou-xinchao": { lat: 24.20954, lng: 120.5499, precision: "exact" }, // 昇祐薪巢
  "yuguo-jingshangcun": { lat: 24.21078, lng: 120.5495, precision: "exact" }, // 裕國井上邨
  "chengfeng-fuxu": { lat: 24.20903, lng: 120.54772, precision: "exact" }, // 鋮豐富穥
  "kunyou-heqian-2": { lat: 24.20911, lng: 120.54712, precision: "exact" }, // 坤祐和謙2
  "wanshida-guanghe-fenghe": { lat: 24.20871, lng: 120.54675, precision: "exact" }, // 萬仕達光禾-豐禾區
  "wanshida-guanghe-chenguang": { lat: 24.20857, lng: 120.54727, precision: "exact" }, // 萬仕達光禾-晨光區
  "xuanyi-puyu": { lat: 24.2058, lng: 120.54731, precision: "exact" }, // 宣邑璞玉
  "dazhuang-yongrong": { lat: 24.20422, lng: 120.54765, precision: "exact" }, // 大樁雍容
  "fenghe-niannian": { lat: 24.20358, lng: 120.5463, precision: "exact" }, // 豐禾年年
  "ruikai-fuzhu": { lat: 24.20172, lng: 120.54738, precision: "exact" }, // 睿鍇馥築
  "wanji-zhuquan": { lat: 24.20261, lng: 120.54743, precision: "exact" }, // 萬基竹泉
  "yawan-zhuquan": { lat: 24.20029, lng: 120.54679, precision: "exact" }, // 亞灣築泉
  "shisui-niannian": { lat: 24.20054, lng: 120.54586, precision: "exact" }, // 拾穗年年
  "zhanfeng-zhenpinshu": { lat: 24.2004, lng: 120.54538, precision: "exact" }, // 展豐臻品墅
  "xinxing-shatian": { lat: 24.19981, lng: 120.54845, precision: "exact" }, // 欣興莎田
  "lirenhui": { lat: 24.19877, lng: 120.54886, precision: "exact" }, // 里仁匯
  /* ── 2026-10-01 龍井車站商圈再 16 案（他用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、precision 全 exact、本批不重複、沒有覆蓋既有座標，
     **16 筆全部落在龍井車站商圈色塊內**。30 公尺內只有一對：港灣築詩透天區 ↔ 華廈區 23 m（同一案拆兩筆）。
     🔵 他這次是**把上一批 28 筆連同新的一起重貼**（共 44 筆）—— 那 28 筆逐筆比對過，
        lat/lng 一字不差、沒有任何一筆被挪動，所以只加了新的 16 筆、沒有覆蓋。
        ⚠️ 下次再遇到他重貼，一樣要**逐筆比座標**再決定跳過還是更新，不要看到 id 已存在就整批丟掉 ——
        他有可能是在挪位置（9/17 三和圓沐光就是那種情況）。 */
  "wanji-yisu": { lat: 24.19818, lng: 120.54492, precision: "exact" }, // 萬基駅宿
  "xiongtu-xu-uno": { lat: 24.19675, lng: 120.54594, precision: "exact" }, // 熊圖敘uno
  "fuyu-zhan": { lat: 24.1957, lng: 120.54684, precision: "exact" }, // 富宇綻
  "zhuliren-2-toutian": { lat: 24.19528, lng: 120.54985, precision: "exact" }, // 築里仁2透天區
  "zhuliren-toutian": { lat: 24.19501, lng: 120.5498, precision: "exact" }, // 築里仁透天區
  "zhuliren-huaxia": { lat: 24.1944, lng: 120.54982, precision: "exact" }, // 築里仁華廈區
  "longquan-shanzhuang": { lat: 24.19603, lng: 120.54951, precision: "exact" }, // 龍泉山莊
  "wojia-e": { lat: 24.19651, lng: 120.54993, precision: "exact" }, // 我家e
  "deguang-dazhi": { lat: 24.19387, lng: 120.54844, precision: "exact" }, // 德光大智
  "renli-shiqing": { lat: 24.1932, lng: 120.54779, precision: "exact" }, // 仁里時晴
  "maoyang-fuyu": { lat: 24.1912, lng: 120.54786, precision: "exact" }, // 茂洋馥域
  "xi-jixiang": { lat: 24.19103, lng: 120.54679, precision: "exact" }, // 璽吉祥
  "xinguan-xiangrui": { lat: 24.19074, lng: 120.54751, precision: "exact" }, // 新觀祥瑞
  "shengyou-dna": { lat: 24.18894, lng: 120.54877, precision: "exact" }, // 昇祐DNA
  "gangwan-zhushi-toutian": { lat: 24.18937, lng: 120.54928, precision: "exact" }, // 港灣築詩透天區
  "gangwan-zhushi-huaxia": { lat: 24.18916, lng: 120.54929, precision: "exact" }, // 港灣築詩華廈區
  /* ── 2026-10-01 龍井車站商圈再 13 案（他用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、precision 全 exact、本批不重複、沒有覆蓋既有座標，
     **13 筆全部落在龍井車站商圈色塊內**（沙田A+家透天區露出邊界 5 公尺，是雜訊）。
     30 公尺內兩對都是同一案拆兩筆：新邑知薪華廈區↔透天區 17 m、沙田A+家華廈區↔透天區 16 m。

     🔴 **他同一批還給了「仁里文華」24.34089,120.40181 —— 沒有寫進來。**
        那個點離清水市區色塊 **16.2 公里**、不在任何色塊內，經度 120.40 在海岸線（約 120.50）以西，
        也就是落在台灣海峽裡。**不是歸錯區，是點歪了**（同仁愛羅馬 2,748 公尺那次的判法）。
        🔵 **扣住而不是硬寫**的理由：寫進去它會變成海上一根圖釘，而且「未標位置」會少一案、
           校正模式的下拉會標「（已標）」、自動跳號會跳過它 —— 他反而找不到那一案去重點。
        ⚠️ 仁里文華的建商本來就還是「待確認」，問建商時可以一起問座標。 */
  "jinpai-2": { lat: 24.18843, lng: 120.54891, precision: "exact" }, // 金牌2
  "longjing-yilufa": { lat: 24.18724, lng: 120.54857, precision: "exact" }, // 龍井一路發
  "yushu-dajie": { lat: 24.18678, lng: 120.54811, precision: "exact" }, // 御墅大街
  "juheng-guangyuhui-huaxia": { lat: 24.18389, lng: 120.54638, precision: "exact" }, // 聚恆光語繪華廈區
  "guojing": { lat: 24.18297, lng: 120.54852, precision: "exact" }, // 國境
  "haolong-wangchao": { lat: 24.18321, lng: 120.54865, precision: "exact" }, // 豪隆王朝
  "xinyi-zhixin-huaxia": { lat: 24.1819, lng: 120.54618, precision: "exact" }, // 新邑知薪華廈區
  "xinyi-zhixin-toutian": { lat: 24.18179, lng: 120.5463, precision: "exact" }, // 新邑知薪透天區
  "fengrong-zhuangyuan-12": { lat: 24.17875, lng: 120.54584, precision: "exact" }, // 豐榮莊園12
  "shatian-aplus-huaxia": { lat: 24.17884, lng: 120.54488, precision: "exact" }, // 沙田A+家華廈區
  "shatian-aplus-toutian": { lat: 24.17882, lng: 120.54472, precision: "exact" }, // 沙田A+家透天區
  "xiemao-fugui-zhuangyuan-3": { lat: 24.17742, lng: 120.54686, precision: "exact" }, // 頡懋富貴莊園3
  "yatai-diyi-jiayuan": { lat: 24.17592, lng: 120.54454, precision: "exact" }, // 亞太第一家園
  /* ── 2026-10-01 昇佳景邑 ──
     同一天稍早才把它從「龍井區」改掛「龍井車站」，這筆座標落在龍井車站商圈色塊內、30 公尺內無鄰居，
     等於也佐證了那次改區是對的。 */
  "shengjia-jingyi": { lat: 24.18739, lng: 120.54969, precision: "exact" }, // 昇佳景邑
  /* ── 2026-10-01 龍井中央路商圈 10 案（他用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、precision 全 exact、本批不重複、沒有覆蓋既有座標，
     **10 筆全部落在龍井中央路商圈色塊內**；30 公尺內一對鄰居都沒有。
     🔴 **這是龍井中央路第一次有圖釘** —— 它的膠囊從這一批開始會出現（MIN_CLUSTER=2）。
        ⚠️ 龍井車站的膠囊已經跟新光田特區疊住（見 LeafletMap.tsx 檔頭 2026-10-01 那段），
        **中央路與田中都有座標之後要再量一次**，那三塊彼此只隔幾百公尺。
     🔵 註解裡「霖大院」是舊案名，同一天改成「橙霖大院」了（id 沒變，仍是 lin-dayuan）。 */
  "chenyou-heyuan": { lat: 24.21478, lng: 120.5268, precision: "exact" }, // 晨右禾院
  "longhai-bieshu": { lat: 24.21474, lng: 120.52628, precision: "exact" }, // 龍海別墅
  "jixiang-mingmen": { lat: 24.21221, lng: 120.52471, precision: "exact" }, // 吉鄉名門
  "jingshang-sen": { lat: 24.21246, lng: 120.52349, precision: "exact" }, // 井上森
  "gangwan-senqing": { lat: 24.21213, lng: 120.52346, precision: "exact" }, // 港灣森晴
  "chenyou-chengyuan-b": { lat: 24.211, lng: 120.52539, precision: "exact" }, // 晨右埕院B
  "chenyou-chengyuan-a": { lat: 24.21099, lng: 120.52585, precision: "exact" }, // 晨右埕院A
  "huangjia-zunlong": { lat: 24.21002, lng: 120.52471, precision: "exact" }, // 皇家尊龍公寓
  "hongquan-in-zhongyang": { lat: 24.21071, lng: 120.52342, precision: "exact" }, // 宏泉IN中央
  "lin-dayuan": { lat: 24.20829, lng: 120.52614, precision: "exact" }, // 霖大院
  /* ── 2026-10-01 龍井中央路商圈再 8 案（他用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、precision 全 exact、本批不重複、沒有覆蓋既有座標，
     **8 筆全部落在龍井中央路商圈色塊內**。
     🔵 兩對 30 公尺內的鄰居都是同一個「臻里仁」系列：3期B↔3期A 27 m、3期B↔5 26 m —— 本來就蓋在一起。 */
  "guangyu-shu": { lat: 24.21491, lng: 120.53081, precision: "exact" }, // 光語墅
  "bojin-fu": { lat: 24.215, lng: 120.53141, precision: "exact" }, // 鉑金府
  "fengfu-daxu": { lat: 24.20768, lng: 120.52809, precision: "exact" }, // 豐富大旭
  "xinguan-xu": { lat: 24.20611, lng: 120.52607, precision: "exact" }, // 新觀序
  "zhu-zhenxin": { lat: 24.20499, lng: 120.52536, precision: "exact" }, // 築真心
  "zhenliren-3b": { lat: 24.20344, lng: 120.5224, precision: "exact" }, // 臻里仁3期B
  "zhenliren-3a": { lat: 24.20368, lng: 120.52234, precision: "exact" }, // 臻里仁3期A
  "zhenliren-5": { lat: 24.20327, lng: 120.52257, precision: "exact" }, // 臻里仁5
  /* ── 2026-10-01 龍井中央路商圈再 11 案（他用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、precision 全 exact、本批不重複、沒有覆蓋既有座標，
     **11 筆全部落在龍井中央路商圈色塊內**；30 公尺內一對鄰居都沒有。
     🔵 臻里仁 2期A／2期B 落在色塊北端（24.2159／24.2168），跟同系列的 3期A/B、5、6、7、8
        （都在 24.198–24.203）隔了約 1.6 公里 —— **是他點的，不是點錯**：這個系列本來就散在中央路沿線。 */
  "longjin-xueyuan": { lat: 24.20079, lng: 120.52135, precision: "exact" }, // 龍津學苑
  "yushu-jinzuan": { lat: 24.20006, lng: 120.51981, precision: "exact" }, // 御墅津鑽
  "gaofeng-lingxiu-7b": { lat: 24.19889, lng: 120.51944, precision: "exact" }, // 高峰領袖7期B
  "gaofeng-lingxiu-7a": { lat: 24.19864, lng: 120.52021, precision: "exact" }, // 高峰領袖7期A
  "hanyu-gongyuan": { lat: 24.19832, lng: 120.5199, precision: "exact" }, // 漢宇公園
  "zhenliren-8": { lat: 24.19868, lng: 120.52165, precision: "exact" }, // 臻里仁8
  "zhenliren-7": { lat: 24.19874, lng: 120.52209, precision: "exact" }, // 臻里仁7
  "shengbang-lvyi-7": { lat: 24.19794, lng: 120.52065, precision: "exact" }, // 勝邦綠邑7
  "zhenliren-6": { lat: 24.1985, lng: 120.52275, precision: "exact" }, // 臻里仁6
  "zhenliren-2a": { lat: 24.21587, lng: 120.5253, precision: "exact" }, // 臻里仁2期A
  "zhenliren-2b": { lat: 24.2168, lng: 120.52508, precision: "exact" }, // 臻里仁2期B
  /* ── 2026-10-01 清水市區 17 ＋ 龍井車站 3（他用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、precision 全 exact、本批不重複、沒有覆蓋既有座標，
     **20 筆全部落在自己那一區的色塊內**。30 公尺內只有一對：
     聚恆光語繪透天區 ↔ 華廈區 19 m（同一案拆兩筆）。

     ✅ **仁里文華這次是對的**（24.25838,120.56599，落在清水市區色塊內）——
        同一天稍早他給過 24.34089,120.40181，離色塊 16.2 公里、在台灣海峽裡，那筆**沒有寫進來**；
        因為扣住了，它才留在「未標位置」清單裡、校正模式的自動跳號才會再跳到它，他也才重點得到。
        🔵 這是「點歪了就扣住、不要硬寫」這條做法第一次被驗證走完整圈。
     ⚠️ 仁里文華的**建商仍是待確認**，座標有了不等於資料齊了。 */
  "renli-wenhua": { lat: 24.25838, lng: 120.56599, precision: "exact" }, // 仁里文華
  "renai-yijing": { lat: 24.26052, lng: 120.55148, precision: "exact" }, // 仁愛易境
  "yijibang-fengying": { lat: 24.26111, lng: 120.55015, precision: "exact" }, // 伊吉邦豐盈
  "zhaodeng-shiguangxu": { lat: 24.28327, lng: 120.55138, precision: "exact" }, // 兆登拾光序
  "heping-xincheng": { lat: 24.26547, lng: 120.56018, precision: "exact" }, // 和平新城
  "jinan-yongyi": { lat: 24.27448, lng: 120.54765, precision: "exact" }, // 金安詠邑
  "yue-shiguang": { lat: 24.26626, lng: 120.56884, precision: "exact" }, // 悦蒔光
  "shengbang-lvyi-3": { lat: 24.26538, lng: 120.559, precision: "exact" }, // 勝邦綠邑3
  "fuyi-6": { lat: 24.26347, lng: 120.56743, precision: "exact" }, // 富逸6
  "qingkong-shu-2": { lat: 24.26433, lng: 120.55724, precision: "exact" }, // 晴空墅2
  "junqi-zhenfu": { lat: 24.26334, lng: 120.55547, precision: "exact" }, // 鈞棋臻富
  "jipin-shu": { lat: 24.27375, lng: 120.56056, precision: "exact" }, // 集品墅
  "weifeng-yipin-3": { lat: 24.27615, lng: 120.56561, precision: "exact" }, // 微風一品3
  "yicheng-pinyan": { lat: 24.27419, lng: 120.54933, precision: "exact" }, // 億承品硯
  "dechuan-jiakang-dalou": { lat: 24.26634, lng: 120.55815, precision: "exact" }, // 德川家康大樓區
  "dechuan-jiakang-toutian": { lat: 24.26604, lng: 120.55843, precision: "exact" }, // 德川家康透天區
  "hongshan-qingshuili": { lat: 24.26073, lng: 120.56158, precision: "exact" }, // 鴻山清水禮
  "hongyu-zhushilu-1-toutian": { lat: 24.17841, lng: 120.54577, precision: "exact" }, // 竤宇竹師路一段透天
  "juheng-guangyuhui-toutian": { lat: 24.18383, lng: 120.54656, precision: "exact" }, // 聚恆光語繪透天區
  "fengrong-zhuangyuan-13": { lat: 24.1775, lng: 120.54462, precision: "exact" }, // 豐榮莊園13
  /* ── 2026-10-01 龍井田中商圈 13 案（他用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、precision 全 exact、本批不重複、沒有覆蓋既有座標，
     **13 筆全部落在龍井田中商圈色塊內**；30 公尺內一對鄰居都沒有。
     🔴 **這是龍井田中第一次有圖釘**，它的膠囊從這一批開始出現 —— 九塊色塊全部都有膠囊了。
        ⚠️ 膠囊重疊要再量第三次（檔頭 LeafletMap.tsx 那段：10/01 已從 8 顆 3 對變成 9 顆 5 對）。
     🔵 「富貴莊園」系列的五筆（無編號、2、5、6、7）彼此只隔一兩百公尺、而且跨頡懋與鉅懋兩家，
        這是他親手點的，不是重複建案。 */
  "liuxingyu-2020": { lat: 24.19488, lng: 120.52912, precision: "exact" }, // 2020流星雨
  "huayu-dayuan": { lat: 24.19332, lng: 120.5288, precision: "exact" }, // 華育大院
  "yushu-lehuo": { lat: 24.19298, lng: 120.52985, precision: "exact" }, // 御墅樂活
  "fuyuan-yipin-7": { lat: 24.19172, lng: 120.53076, precision: "exact" }, // 富園一品7
  "wushiliu-yan": { lat: 24.19138, lng: 120.53153, precision: "exact" }, // 五十六硯
  "xinguan-6": { lat: 24.19079, lng: 120.53011, precision: "exact" }, // 新觀6
  "xiemao-fugui-zhuangyuan": { lat: 24.19161, lng: 120.52958, precision: "exact" }, // 頡懋富貴莊園
  "xiemao-fugui-zhuangyuan-2": { lat: 24.19129, lng: 120.52934, precision: "exact" }, // 頡懋富貴莊園2
  "qizhi-huayuan": { lat: 24.1912, lng: 120.52807, precision: "exact" }, // 砌植花園
  "jumao-fugui-zhuangyuan-6": { lat: 24.1904, lng: 120.52778, precision: "exact" }, // 鉅懋富貴莊園6
  "xiemao-fugui-zhuangyuan-5": { lat: 24.19014, lng: 120.52804, precision: "exact" }, // 頡懋富貴莊園5
  "xiemao-fugui-zhuangyuan-7": { lat: 24.18925, lng: 120.52745, precision: "exact" }, // 頡懋富貴莊園7
  "yushujia-zhule": { lat: 24.18909, lng: 120.53133, precision: "exact" }, // 御墅家築樂
  /* ── 2026-10-01 龍井最後 19 案（他用 /map?fix=1 親手點的）──
     核對過：id 全部存在、案名與註解相符、precision 全 exact、本批不重複、沒有覆蓋既有座標。
     分區：龍井田中 15、龍井中央路 2、龍井區 1、龍井車站→龍井 1。
     🔵 落在自己色塊外但只是雜訊的兩筆：璞樹閭2 露出 18 公尺、青年市 露出 2 公尺。
     🔵 井上大院（龍井區）不驗色塊 —— 那一區本來就沒有色塊（ZONE_BY_AREA 給 null）。
     🔵 樁園2 的座標離龍井車站商圈 146 公尺、不在任何色塊內 —— **那正是他同一則訊息要把它改掛龍井區的理由**，
        案名也一起改成「大樁園2」（見 PROJECTS 裡那段註解）。
     🔵 30 公尺內只有一對：御墅家18 ↔ 富貴龍田 23 m。
     🔵 註解裡「樁園2」是舊案名。 */
  "yushu-shouxi": { lat: 24.2032, lng: 120.52439, precision: "exact" }, // 御墅首璽
  "zhu-zhenxin-2": { lat: 24.20643, lng: 120.52809, precision: "exact" }, // 築真心2
  "longxin-dayue": { lat: 24.18943, lng: 120.53103, precision: "exact" }, // 龍鑫大悅
  "dafude-jule": { lat: 24.18637, lng: 120.5289, precision: "exact" }, // 大富得居樂
  "yushujia-21": { lat: 24.18546, lng: 120.53217, precision: "exact" }, // 御墅家21
  "pushulv-2": { lat: 24.1858, lng: 120.52842, precision: "exact" }, // 璞樹閭2
  "yushu-fule": { lat: 24.18597, lng: 120.52874, precision: "exact" }, // 御墅富樂
  "yushu-chuanjia": { lat: 24.18482, lng: 120.52949, precision: "exact" }, // 御墅傳家
  "pinyan-2": { lat: 24.18275, lng: 120.53128, precision: "exact" }, // 品硯2
  "jinlong-tianxia": { lat: 24.1825, lng: 120.53113, precision: "exact" }, // 金龍天下
  "yushujia-18": { lat: 24.18182, lng: 120.53108, precision: "exact" }, // 御墅家18
  "fugui-longtian": { lat: 24.18166, lng: 120.53123, precision: "exact" }, // 富貴龍田
  "xingfu-yushu": { lat: 24.18208, lng: 120.53045, precision: "exact" }, // 幸福御墅
  "yushu-aijia": { lat: 24.18125, lng: 120.52797, precision: "exact" }, // 御墅愛家
  "zhenshangmei": { lat: 24.17861, lng: 120.52805, precision: "exact" }, // 臻上美
  "qingnianshi": { lat: 24.17942, lng: 120.52492, precision: "exact" }, // 青年市
  "jingshang-dayuan": { lat: 24.1884, lng: 120.55032, precision: "exact" }, // 井上大院
  "yushu-fenghe": { lat: 24.17769, lng: 120.53409, precision: "exact" }, // 御墅豐禾
  "zhuangyuan-2": { lat: 24.18836, lng: 120.54344, precision: "exact" }, // 樁園2
};

/** 重劃區大致中心，地圖初始視角用 */
export const MAP_CENTER = { lat: 24.2655, lng: 120.5375 } as const;

/* ─────────────── 統計 ─────────────── */

export function projectStats() {
  const units = PROJECTS.reduce((sum, p) => sum + (p.units ?? 0), 0);
  const builders = new Set(PROJECTS.map((p) => p.builder));
  /**
   * 重劃區那半邊（梧棲＋清水）。**凡是句子裡有「重劃區」三個字，數量就要用這個，
   * 不能用 `total`** —— 2026-08-27 補進沙鹿車站商圈 28 案之後 `total` 是全站案數，
   * 拿去接在「重劃區」後面就變成對客戶宣稱重劃區有 67 案。
   */
  const district = PROJECTS.filter((p) => p.area === "梧棲" || p.area === "清水");
  return {
    total: PROJECTS.length,
    /** 重劃區（梧棲＋清水兩半）的案數 */
    district: district.length,
    /** 各區案數。新增 area 時這裡自己會多一個 key，不用回來改 */
    byArea: PROJECTS.reduce((acc, p) => {
      acc[p.area] = (acc[p.area] ?? 0) + 1;
      return acc;
    }, {} as Partial<Record<ProjectArea, number>>),
    /** 重劃區那半邊的總戶數 */
    districtUnits: district.reduce((sum, p) => sum + (p.units ?? 0), 0),
    presale: PROJECTS.filter((p) => p.status === "presale").length,
    newly: PROJECTS.filter((p) => p.status === "newly").length,
    completed: PROJECTS.filter((p) => p.status === "completed").length,
    units,
    /** 有登錄戶數的案數。總戶數是這些案加起來的，不是全部 39 案 */
    withUnits: PROJECTS.filter((p) => p.units != null).length,
    builders: builders.size,
    wuqi: PROJECTS.filter((p) => p.area === "梧棲").length,
    qingshui: PROJECTS.filter((p) => p.area === "清水").length,
    /** 地圖上標得出位置的案數 */
    located: PROJECTS.filter((p) => COORDS[p.id]).length,
    /** 其中位置可信（有巷弄門牌）的案數 */
    locatedExact: PROJECTS.filter((p) => COORDS[p.id]?.precision === "exact").length,
  };
}

/** 依建商分組，案數多的排前面 */
export function byBuilder() {
  const map = new Map<string, Project[]>();
  for (const p of PROJECTS) {
    const list = map.get(p.builder);
    if (list) list.push(p);
    else map.set(p.builder, [p]);
  }
  return [...map.entries()]
    .map(([builder, list]) => ({
      builder,
      list,
      units: list.reduce((s, p) => s + (p.units ?? 0), 0),
    }))
    .sort((a, b) => b.list.length - a.list.length || b.units - a.units);
}
