# 2026-12-03：3D 人物 POV 移動

- 在 2D 選取人物後開啟「3D 人物 POV」。點一下畫面或「進入移動模式」，即可移動滑鼠環視。WASD 跑動、Shift 慢走、Ctrl 蹲下、Space 跳躍，Esc 釋放滑鼠。
- POV 小地圖即時顯示位置、朝向與依眼高計算的水平視野。釋放滑鼠或返回 2D 時，最後可站立的位置及當前朝向合併存為一次戰術編輯。角色在空中或低矮空間時，仍會在小地圖上顯示當前位置。
- 跑速採刀具的 6.75 m/s 基準。跑到全速約 0.30 秒、同高度跳躍約 0.71 秒屬社群逐幀量測。慢走與蹲姿速度、蹲姿眼高、跳躍高度及空中轉向採近似值，後續可用正式遊戲逐幀校正。[VALORANT Wiki 刀具](https://wiki.playvalorant.com/en-us/Melee) · [ValTrainer 量測說明](https://github.com/idoraz1/ValTrainer/releases/tag/v1.16.0)
- 地面移動沿用地圖站位格網，空中碰撞採各高度的切片。可用時會載入地圖的矮處淨高資料。開發驗證可用 `node --import tsx tools/audit-pov-movement.ts`，掃描各地圖的站位和點位方向。
- Haven、Lotus、Fracture 的部分混草鋪面曾被當成裝飾。落點修正已依現有 3D 地面、人物淨空及地圖阻擋體重新取樣，並保留同座標上的有效上層地表。

# 2026-11-19：2D 戰術板操作更新

- 站位重新掃描義境空島，採用畫面地形、匯出資料中的可行走斜坡與不可行走碰撞體。點擊放置和拖曳共用站位判定。交疊的地面與高臺會分別保留高度，可在 POV 切換地表。
- 角色朝向以視野扇形顯示，與 3D POV 共用 103° 水平視角。扇形依眼高遇牆及箱體時截斷，預覽最遠 55 公尺。這是靜態地圖的視線估算，未加入技能煙霧或動態門板。

- 2D 工具列的「點位名稱」可顯示或隱藏義境空島的 22 個地圖點位。英文名稱與座標來自 [Valorant-API](https://valorant-api.com/) 的遊戲資料，繁中點位參照 [ValKD](https://valkd.com/zh-tw/maps/ascent)。頂部可切換繁中和英文。兩項偏好都會記在目前瀏覽器。

- 移除右側物件屬性、註記新增和編輯。舊便利貼可繼續查看或刪除。人物、技能、路線、畫筆和便利貼可拖到左側垃圾桶，亦可選取後按垃圾桶或 Delete。新增空白戰術移至右上方。同一方同一特務只能新放一次，攻守各自計算。已有重複人物的舊檔保留。
- 已核對的技能另設長度或施放距離。效應長度的調整控制點會截在技能的限制內；有同隊施法者時，選擇技能可看到施放圈，新增和移動標記會從角色到落點量 2D 水平距離。尚未放角色時可先規劃技能，角色移動也可以獨立於已經擺好的道具。地圖地形、落差、拋物線和特殊狀態未建模；芮點的煙採存活時的 60 公尺。High Tide 已記錄 60 公尺，繪製彎曲路徑的入口仍暫停。

技能距離來源為 VALORANT Wiki 各技能頁的 Stats：

- 煙與地圖指定技：[Sky Smoke](https://wiki.playvalorant.com/en-us/Sky_Smoke)、[Dark Cover](https://wiki.playvalorant.com/en-us/Dark_Cover)、[Ruse](https://wiki.playvalorant.com/en-us/Ruse)、[Cove](https://wiki.playvalorant.com/en-us/Cove)、[Waveform](https://wiki.playvalorant.com/en-us/Waveform)、[Orbital Strike](https://wiki.playvalorant.com/en-us/Orbital_Strike)、[Guided Salvo](https://wiki.playvalorant.com/en-us/Guided_Salvo)。
- 裝置與位移：[Trademark](https://wiki.playvalorant.com/en-us/Trademark)、[Trapwire](https://wiki.playvalorant.com/en-us/Trapwire)、[Spycam](https://wiki.playvalorant.com/en-us/Spycam)、[Alarmbot](https://wiki.playvalorant.com/en-us/Alarmbot)、[Turret](https://wiki.playvalorant.com/en-us/Turret)、[Shrouded Step](https://wiki.playvalorant.com/en-us/Shrouded_Step)、[Crosscut](https://wiki.playvalorant.com/en-us/Crosscut)。
- 線型技能與牆：[Toxic Screen](https://wiki.playvalorant.com/en-us/Toxic_Screen)、[Blaze](https://wiki.playvalorant.com/en-us/Blaze)、[Fast Lane](https://wiki.playvalorant.com/en-us/Fast_Lane)、[Barrier Orb](https://wiki.playvalorant.com/en-us/Barrier_Orb)、[Fault Line](https://wiki.playvalorant.com/en-us/Fault_Line)、[Rolling Thunder](https://wiki.playvalorant.com/en-us/Rolling_Thunder)、[Nightfall](https://wiki.playvalorant.com/en-us/Nightfall)、[Paranoia](https://wiki.playvalorant.com/en-us/Paranoia)、[Hunter's Fury](https://wiki.playvalorant.com/en-us/Hunter%27s_Fury)、[High Tide](https://wiki.playvalorant.com/en-us/High_Tide)、[Reckoning](https://wiki.playvalorant.com/en-us/Reckoning)、[Contingency](https://wiki.playvalorant.com/en-us/Contingency)、[Undercut](https://wiki.playvalorant.com/en-us/Undercut)、[Bassquake](https://wiki.playvalorant.com/en-us/Bassquake)。

- 技能卡顯示剩餘充能。以標準對戰單一時間點的持有量為準，略過冷卻、擊殺與回收補充；逐陣營、逐特務扣除，技能可以先於角色布置。Astra 的星體及其三種用途、Miks 的 M-Pulse 兩種模式、Reyna 的 Devour／Dismiss 分別共用額度。Chamber 的 Headhunter 以一個武器標記表示。依據 [13.10 遊戲資料](https://valorant.gs/cooldowns/) 並對照 [VALORANT Wiki 技能表](https://wiki.playvalorant.com/en-us/Abilities)。既有超額戰術可讀取和編輯，需刪除同類技能才會恢復額度。

- 地圖旁集中放置特務卡、定位篩選、搜尋與技能。切換攻守方會翻轉地圖與所有物件的顯示方向，儲存座標與 POV 基準沿用原本的資料。
- 每方最多新增至五位特務，也會阻止把人物切換至已滿的陣營。超額舊戰術會保留原有物件，仍可刪除或調整站位。
- 「新增」會先詢問是否將現有戰術存一份於瀏覽器。「清除」會清空雙方地圖物件，本機可一次復原。「戰術檔案」可讀取瀏覽器中的命名存檔及匯入或下載 JSON。
- 房號統一為六碼數字。含字母的歷史房間保留原始檔，伺服器會為它們分配數字別名。按舊房號排序後，將房號由十六進位轉成十進位並取末六位，若有衝突則依序選下一號。

# 2026-11-05：特務技能外觀更新

- 新增 Hush「靜」與四個技能的本機頭像／圖示；新增 Astra 星體（F）及 Miks 治療變體（V）。目前 30 位特務、122 個技能選項，其中 121 個可選。
- 依實際操作 ValoPlant 的觀察，分別呈現煙霧、材質範圍、單／雙線牆、冰牆、交叉屏障、扇形、裝置及外圈。圖形與材質為本專案重建，沒有複製網站介面或程式碼。
- 可正常放置的治療、位移、增益及武器技能以獨立小圖示呈現。Harbor High Tide 的完整編輯流程未確認，暫時隱藏入口與快捷鍵；既有戰術仍可讀取它。
- 拖中心移動、拖粉色菱形旋轉、拖白點調整尺寸；旋轉與長度調整分開。數值仍為可調的規劃參考，未逐項校正遊戲距離。
- Hush 已從本機 VALORANT 的 Paprika 資產匯入原始人物網格與身體、長髮、配件貼圖，POV 現有完整 30 位人物模型。保留原始靜態姿勢，未匯入遊戲動畫；其技能的 3D 範圍仍為示意。
- 30 項測試、TypeScript 檢查與正式建置通過；房間整合測試涵蓋 Hush、Astra 星體、Miks 治療的同步與重啟保存。瀏覽器確認技能放置／移動、扇形旋轉、圓形調整及水牆入口／快捷鍵隱藏。

本次實際修改位置為 `C:\Users\user\Desktop\Valorant StratLab`；下方舊紀錄提及的中文資料夾目前不存在。搬移後失效的套件連結已用原有本機快取修復。既有戰術、瀏覽器儲存與房間資料不需搬移或清除。

觀察依據見 [完整技能對照](docs/VALOPLANT-技能觀察.md)。Hush 名稱與說明使用 [VALORANT-API 公開資料](https://valorant-api.com/)，技能身分另參照 [Riot 13.09 更新](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-1309/)。下列舊版「只提供空間技能」的限制已由本次更新取代。

Hush 轉換工具為 `tools/convert-hush.py`，使用現有 Blender 執行。來源與轉換記錄在 `work/hush-mesh-properties.json`、`work/hush-conversion.json`。工具核對內嵌網格與主資產的區段資料，再修正匯出器遺失的材質綁定；排除停用的布料模擬面、隱藏的頭髮狀態及遊戲專用角膜覆蓋層。小型液體配件改用靜態粉色，沒有重現遊戲的動態液體著色器。網格內的頂點色為遊戲材質遮罩，未當成人物顏色輸出。模型預覽在 `outputs/Hush-原始模型.png`。

# 桌面主要專案（歷史紀錄）

目前主要資料夾：`C:\Users\user\Desktop\Valorant StratLab`。2026-10-28 起在此修改，Documents/Codex 原資料夾保留為舊版備份。

- **啟動戰術工作室.cmd**：啟動已建置版本。
- **開發模式.cmd**：啟動即時預覽，修改 `src/` 後自動更新；同一時間只開一個模式，避免占用相同連接埠。
- 網址：<http://127.0.0.1:8780/>。
- 原始碼、素材、套件、測試與既有房間資料均在此資料夾。原始遊戲匯出、USD、Blender 中間檔與相關工具已整合至 `work/`；人物與技能來源記錄中的 `work/` 路徑可直接從本專案找到。
- 檔案位置及開啟方式請看 [專案資料索引](docs/專案資料索引.md)。地圖擷取簡報在 `presentations/`，早期 POV 測試包在 `outputs/legacy-pov/`。
- 瀏覽器內「我的戰術」沿用相同網址的儲存空間；請勿清除瀏覽器資料。

---
# Ascent 廣場與混草地面的站位修正

修正地表產生器把所有名稱含 `Grass` 的材質都視為裝飾的問題。現在保留 `Stone_Old_FloorGrass`、`Grass_M0_Dirtblend`等實際地板，只排除草葉卡片、樹葉與視覺輔助物件；POV 的地表查詢使用相同分類。

- 已重新產生 `src/ascent-surfaces.json`，修復 B Main 前方廣場與部分中路的站位缺口。仍檢查牆壁、頭頂空間及地表支撐，沒有把小地圖內所有像素直接設為可站立。
- 產生工具為 `tools/build-ascent-surfaces.py`，以 Blender 背景模式載入 `ascent-textured-web.blend` 後執行；不會儲存或改寫原始 Blender 檔案。
- 測試涵蓋廣場與中路的實際座標，以及裝飾草葉／技能輔助面不會蓋過真實地面的情況。

---
# Ascent 一般材質貼圖載入更新

地圖中使用一般 glTF 材質的物件，現在也有專用的縮小版貼圖。76 張圖片檔案總量由約 11.15 MiB 降至 4.42 MiB；此數字是檔案大小比較，不是實測載入時間或整張地圖的總用量。

- 沿用 glTF 的材質參數、UV、貼圖取樣及圖片快取；未列入最佳化目錄的圖片照常載入。
- 由 `tools/optimize-gltf-textures.py` 從 glTF 自己的原圖產生 `optimized-gltf-textures/` 與 `gltf-texture-delivery.json`。glTF 的 MRA 圖片經過通道轉換，不能以來源目錄中的同名圖片替代；RGBA 各通道獨立縮放，保留材質資料。
- 縮小版圖片讀取失敗時，自動改讀原始圖片。地圖幾何、人物站位與已存戰術格式不變。
- 新增測試驗證最佳化圖片路徑、共用圖片快取、材質設定及原圖備援。

---
# 3D 環視效能更新

已縮小地圖貼圖的 GPU 負擔、共用來源相同的材質，並以 Three.js BatchedMesh 在區塊內批次繪製。透明物件與鏡射物件保留獨立處理，地圖原始幾何和站位座標不變。

- 地圖彩色貼圖上限 512 px，法線／MRA 等資料貼圖上限 256 px；原始檔保留作載入失敗時的備援。人物與技能模型材質仍使用原始資料。
- 地圖貼圖檔案由約 **145 MiB 降至 63 MiB**。估算 RGBA8＋完整 mipmap 的地圖貼圖用量由 **1,386 MiB 降至 558 MiB**，不代表整個程式的實際顯示記憶體用量。
- 遊戲貼圖的 alpha 可能存放材質參數，輸出使用 PNG 並逐通道縮放，避免透明像素的 RGB 被清除。
- 貼圖上傳、材質編譯與八方向預熱放到首次載入階段，減少第一次轉向時才準備資源造成的停頓。首次進入可能多等一小段時間。
- 拖曳環視直接更新相機，介面角度最多約每 150 ms 更新。拖曳時暫降繪圖解析度，放開後恢復清晰畫面。
- 返回 2D 時暫停繪製並保留單一 GPU 上下文，重進 3D 重用資源；重新整理頁面則會重新準備。
- 「效能資訊」預設收合，內有不改寫戰術朝向的四秒 360° 測試。幀距統計保留最近 120 個有效活動影格，並非完整 GPU 計時器或跨硬體效能保證。GPU 貼圖計數包含批次矩陣等輔助貼圖，不能直接以張數推算用量。

建置與 21 項測試通過，包含批次座標／鏡射地表法線、透明物件分離、材質檔案完整性、人物站位及技能資料。另以離線圖像比對確認 919 張貼圖的 RGBA 通道均符合獨立縮放結果。

---

# TACTICAL LAB · VALORANT 戰術工作室

> **2026-10-22 第二版更新：** 已改成下方特務列與 C／Q／E／X 專屬技能列，取代通用煙霧入口。從本機遊戲匯出的 **29 位特務模型、24 組技能裝置網格** 已接入 POV；29 位人物與其中 22 組裝置保留原始貼圖，另外 2 組裝置材質與範圍特效仍為重建。

## 第三版：精簡介面、地表與站位限制

- 地圖依出生點座標順時針轉 90°，使進攻方在下、防守方在上。儲存的 UV／3D 座標與朝向不變。
- 左側改成窄工具列，右側只在選取物件時出現；名稱、陣營與物件清單預設收合，不含廣告。
- 技能列只列出投擲、牆壁、煙霧與陷阱等空間技能，排除順移、補血、增益與武器類。原有 116 筆技能資料保留，用來讀取舊戰術；隱藏技能的快捷鍵也停用。
- 修正強制雙面材質，隱藏無法正確合成的磚邊裝飾卡片，保留主牆幾何。這是材質呈現修正，尚非全地圖逐區驗收完成。
- 煙霧中心依支撐表面落下，移除固定 +1 m 偏移；用腳印範圍排除狹小裝飾。依據 [Riot 9.10](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-9-10/) 的歐門煙落到可站立地形規則，**不是要求整顆球浮在障礙物上方**。
- 人物放置／拖曳會經過共用位置驗證；牆內、空間不足或無支撐的位置直接拒絕，無效拖曳退回原位，伺服器也執行同一規則。舊戰術中的不合法位置以紅色標示並停用 POV，需自行拖曳修正。
- 地表格距為 0.25 m，驗證約 0.31 m 的身體半徑與 2.0 m 的頭頂空間。查詢採用鄰近的有效樣本，高度接近的斜坡可插值。判定是規劃用途的近似，地圖更新後需重新產生資料。

## 操作


介面不含廣告或廣告版位。右側只提供角色／技能屬性與戰術物件清單。

1. 在地圖下方選特務，可以用名稱搜尋。
2. 點「放置人物」或該角色的技能，再點地圖；也可以把人物或技能卡直接拖進地圖。
3. 按 C／Q／E／X 快速選該角色技能；按住 Shift 可以連續放置，Esc 取消。
4. 拖曳站位與技能改變位置；選取煙幕／範圍技後拖曳白點調整半徑，線型技能的白點可調方向及長度。
5. 雙擊人物或使用右側 POV 按鈕。在 POV 中可看見其他人物原始模型與已放置的技能裝置。

介面流程已實際參考 [ValoPlant](https://valoplant.gg/) 的底部特務列、展開角色技能及地圖拖曳操作；原創介面保留本專案的 2D／3D 切換與房號共編。先前瀏覽器中的戰術已另存至「我的戰術」，再使用新版範例測試。

### 原始模型與特效的界限

- 人物與裝置為本機 VALORANT 檔案經 FModel 匯出、Blender 轉換的網格，非手工膠囊替代。來源逐筆記錄在 `src/agent-models.json`、`src/ability-models.json`。
- 人物目前使用模型匯出的靜態姿勢，尚未接持槍、走路或施放動畫。裝置也未完整重現部署動畫及啟動／收回狀態；部分第一人稱裝置網格不等同完整部署後的形態。
- 煙幕有角色配色與重建材質，使用遊戲匯出的雜訊貼圖；火區、牆與其他範圍以規劃示意呈現。**尚未把 Unreal 的 Niagara 粒子系統、技能邏輯或傷害搬進 Three.js。**
- 所有 29 位特務共 116 筆技能資料都有名稱、說明與圖示，操作列只提供空間技能；其中 24 組資料接入原始裝置網格。不能將資料筆數理解為完整原生特效數。
- Skye「Seekers」與 Fade「Haunt」匯出網格缺少可直接帶入 glTF 的原始材質，目前使用重建色材質。Vyse「Arc Rose」的 USD 會使 Blender 匯入器發生原生崩潰，已保留來源並使用技能標記，未把失敗當成功。
- 範圍預設值是可調的規劃參考，尚未逐項核對當前遊戲版本；不能用來斷言精確遮蔽、偵測半徑或技能命中。

下列為操作與開發說明；舊戰術格式仍可讀取。

這是可以操作的第一階段原型：先在 Ascent 2D 戰術板放置角色與煙霧，再切換到同一角色的固定 3D POV。介面使用繁體中文，功能概念參考 ValoPlant；沒有複製其網站或程式碼。

## 立即試用

服務執行時開啟 **http://127.0.0.1:8780/**。此資料夾內已包含原始碼、套件與建置結果。

若服務關閉，在這台電腦雙擊 `啟動戰術工作室.cmd`，保留啟動視窗。若 8780 已被既有服務使用，直接開啟網址即可。

1. 下方選擇特務，點擊地圖放置；拖曳人物改變位置。
2. 點選人物，拖曳前方白色圓點或右側朝向滑桿。
3. 按「進入此人物的 POV」，或雙擊人物。
4. 點一下 3D 畫面，再用滑鼠環視、WASD 移動、Ctrl 蹲下、Space 跳躍。
5. 按「返回 2D 調整」繼續布置；資料會自動保存在目前瀏覽器。

### 瀏覽器草稿與存檔

每次開啟或重新整理都顯示空白戰術。上次自動保存的內容可以從「戰術檔案 → 繼續最近草稿」取回。開始編輯後，程式會立即將復原副本寫入 `localStorage`，約 400 毫秒後將同一份資料寫入 IndexedDB。後續編輯會更新同一份最近草稿；「另存到瀏覽器」會在 IndexedDB 建立獨立版本。要在其他裝置使用，請下載 JSON 再匯入。

關閉分頁、一般重新整理和重開本機伺服器通常會保留瀏覽器存檔。資料屬於同一來源（協定、主機名稱與連接埠）及瀏覽器設定檔。改用 `localhost`、區網 IP、其他連接埠或另一個瀏覽器會看到各自的清單。如果清除網站資料、刪除設定檔，或在無痕模式下結束工作階段，瀏覽器資料會被移除。瀏覽器也可能在儲存空間不足時清理網站資料。下載的 JSON 與伺服器 `data/rooms/` 的房間檔案各自儲存。

## 已完成的操作

| 功能 | 使用方式 |
| --- | --- |
| 角色與陣營 | 特務搜尋、圖示、進攻／防守配色、拖曳站位、名稱與朝向 |
| 戰術物件 | 特務的空間技能、箭頭、註記、畫筆、複製及刪除 |
| 地圖視窗 | 滾輪或按鈕縮放、右鍵／中鍵拖曳平移、置中；切換 POV 後保留 2D 視窗 |
| 角色 POV | 真實地圖模型與貼圖、固定位置環視、16:9、地表候選、可調眼高 |
| 3D 戰術示意 | 同步顯示角色煙幕、技能裝置與原始人物模型，各位置分別尋找地表 |
| 儲存 | IndexedDB 草稿、即時復原備份、另存戰術、我的戰術、JSON 匯入／匯出 |
| 復原 | 本機模式保留最近 50 次操作，Ctrl+Z、Ctrl+Y／Ctrl+Shift+Z |
| 房號共編 | 建立／加入 6 碼房間，同步角色與物件，顯示連線人數，房間存於伺服器磁碟 |

Delete 刪除選取物件；Esc 返回 2D；Ctrl+S 另存戰術。文字輸入時不攔截這些編輯按鍵。

## 房間如何使用

按右上「房號共編」，用目前戰術建立房間。另一個分頁按相同按鈕並輸入房號，即可共同編輯。持有房號即可修改此房間。

此版本已實測同一台電腦的兩個分頁。服務監聽區網介面，其他裝置可嘗試以 `http://這台電腦的區網IP:8780/` 連入同一服務；尚未跨裝置驗證，也沒有更動 Windows 防火牆設定。**這不是已部署的公開網路服務**，不同網路的朋友目前不能只輸入房號就連入。

角色、位置、物件與作者設定的朝向會同步。每人的環視角度獨立，只有按「將目前朝向套用至 2D」才回寫；第一階段不需要搶角色操控權。第二階段可在 3D 移動功能加入後，再實作伺服器角色租約與逾時釋放。

同一物件的不同欄位會保留彼此修改；同一欄位依伺服器收到的最後操作為準。共編期間暫停復原／重做，避免復原到別人的修改。連線中斷時保留畫面並停止送出新修改，可重新加入，或離開房間保留本機副本。重新整理後需再次加入房號。

## 地圖與相機的現況

- 僅提供 **Ascent**，沿用本機前一輪準備的遊戲地圖幾何及彩色材質。地圖版本固定為 `ascent-local-20261022-alpha193`。
- 原地環視已整合；**沒有 WASD、動態移動物理、跳躍、投擲物軌跡或遊戲技能模擬；已提供靜態人物站位的地表與牆體檢查**。
- 水平 FOV 設為 103°，眼高預設 1.75 m；目前仍待同站位遊戲畫面校正，不能宣稱與遊戲完全一致。
- 地表以向下射線找面，再過濾朝上的面並合併接近高度。預設挑選本匯出模型常見的約 4 m 地表；橋面、箱頂、屋頂與多層路線仍需要使用者選擇候選高度。這不是可行走區域驗證。
- 從 2D 移動角色／煙霧時會清除原地表高度，重新判定。人物可在右側或 POV 地表選單指定高度；煙霧可在右側指定地表高度。
- 煙霧球體為空間示意，半徑可調。沒有實作各技能的真實中心點、穿透、消散時間或內外視覺。
- 地圖仍有部分材質、白色邊緣貼花與環境差異，這次著重編輯器整合，沒有宣稱已達到遊戲原生畫面品質。完整渲染資源載入較重，首次進入 3D 需等待。
- 小地圖與特務圖示來源為 [VALORANT-API](https://valorant-api.com/)，已下載至本機。材質橋接沿用既有測試專案與 [ValorantBrowser](https://github.com/Shreshth1x/ValorantBrowser) 的處理方式；可取得資源不等於獲得著作權授權。目前供私人本機測試。

## 開發與驗證

需要 Node.js 24（或符合 Vite 8 要求的 Node 版本）及 pnpm 11。固定相依版本記錄在 `pnpm-lock.yaml`。

```text
pnpm install
pnpm dev          # 本機開發，含共編服務
pnpm build        # TypeScript 檢查與正式建置
pnpm start        # 提供 dist 與共編服務
pnpm test         # 領域資料、座標、地表測試
pnpm test:rooms   # 真實 WebSocket 整合測試，使用 8781
```

`public/maps/ascent` 與 `public/agents` 已有本機資源；它們沒有加入 Git 追蹤規則內。分享原始碼時需另外準備地圖資源，否則只有 2D 介面框架能開啟。`data/rooms` 為伺服器保存的房間，勿將其當作程式原始碼推送。

技術選擇、資料流、邊界與實測範圍見 [實作架構與驗收](docs/實作架構與驗收.md)。

## 第三版驗證結果

18 項自動測試通過，包含箱頂煙霧、細小裝飾排除、角色斜坡高度、牆內新增／移動拒絕、無效操作不改原資料、出生點方向、座標往返、技能排除及舊格式相容。房號整合測試也已驗證伺服器拒絕牆內位置且不推進房間版本。瀏覽器實際拖曳蘇法進牆，畫面顯示「這裡無法站立，已保留原本位置」並退回。


## 2026-12-13 地圖修復
程式碼已含修正。既有本機地圖請解壓 [修復包](docs/StratLab-map-repair.zip)，先以 python apply-stratlab-map-repair.py 專案路徑 --check 核對版本，通過後移除 --check 執行。地圖資產不隨 Git 發布。詳見[驗收說明](docs/stratlab-map-repair.md)。
