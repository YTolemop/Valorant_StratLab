# Valorant StratLab 地圖修復與驗收

適用於 StratLab 的地面缺口、空氣牆、樓梯與箱頂碰撞、錯層、掉出地圖，以及 2D 放置與 3D POV 高度不一致。一次處理一張圖，先保留修前可重現路線，再以同一條路線、附近反例和全圖掃描驗收。

## 1. 定位並保留修前證據

1. 從專案根目錄讀取 `AGENTS.md`、`docs/map-repair-guide.md` 與 `docs/map-repair-handoff.md`。確認目前的工作樹、地圖 ID、版本和成品資產。重大修改前備份將覆寫的檔案。
2. 記錄地名、起點 `(x, y, z)`、朝向、輸入、預期終點及樓層。`y` 使用角色腳底高度。記錄第一次異常發生的位置與狀態，例如卡住、開始下墜、吸到其他樓層或掉落後復位。
3. 用交付模型量測出問題的路段。沿中央、兩側和接縫往下找支撐面，向上量淨空。記錄命中的實際網格、材質、高度和面法線。沿橋、階梯或平台檢查時，保留同一水平座標上的各層量測。
4. 先確認該區的邊界規則。實體牆應阻擋，平台邊應能走下並落到實際下層，有實際落點的坑洞應能落入。全圖啟用落點檢查，Ascent 另保留原有外緣設定。戰術板目前阻止進入無底區，包括 Abyss 無底坑。遇到資產缺口或通行規則未確認時，留下地名、座標與證據。

## 2. 根據原因修正

| 問題 | 修正方向 |
|---|---|
| 模型有實際地面，站立資料卻缺一段 | 修正分類或取樣後重新產生受影響資料。混草石磚和長苔斜坡可能是承重面，同一區的植被或貼花可能是裝飾。 |
| 成品網格找不到應有的地面 | 比對來源與交付模型的匯出、合批、座標、比例與面朝向，讓補上的結構在成品中可量測。 |
| 樓梯、門檻或斜坡接縫卡住 | 先核對階差、插值、腳底範圍、牆體和淨空。需要連續斜面時，依量測銜接上下平台。修後加測兩側、斜走、停步和附近真正的牆。 |
| 箱頂、屋頂或多樓層判錯 | 驗證側面阻擋、頂面支撐及頭頂淨空。以座標加高度判定屋頂排除，保留同座標下方的合法樓層。未指定樓層的 2D 放置驗證最高合法層。已有明確高度的放置與進入 POV 後的移動，核對原樓層及可達落點。 |

Ascent 的站立與視野資料分別在 `src/ascent-surfaces.json` 和 `src/ascent-vision.json`，樓梯及接縫可查 `contact.ramps`、`contact.cells`，物件實體可查 `src/ascent-prop-solids.json`。其他地圖主要讀取 `public/maps/<mapId>/placement.json` 與 `vision.json`。共同入口可查 `src/placement.ts`、`src/viewer/pov-movement.ts`、`src/viewer/pov-controller.ts` 及各圖的 `pov-clearance.json`。改到共用材質分類時，同步檢查資料產生端與瀏覽器端。

## 3. 逐格、逐層測試實際移動

舊流程只測兩端都有地面的路線，漏掉「從合法起點往無地面處移動」。每次改動共用控制器、站位、牆體或淨空後，重新跑全部地圖，包含 Ascent。單圖除錯時在模式後加地圖 ID，例如 `all pearl`。從專案根目錄執行，建議每次使用新輸出目錄，避免混用舊結果。

~~~powershell
$auditDir = Join-Path ([IO.Path]::GetTempPath()) ("stratlab-pov-" + [guid]::NewGuid())
foreach ($mode in 'all','stress','midpoints') {
  node --import tsx tools/audit-pov-boundaries.ts $auditDir $mode
  if ($LASTEXITCODE -ne 0) { throw "POV audit failed ($mode)" }
  $reports = @(Get-ChildItem -LiteralPath $auditDir -Filter "*-$mode.json")
  if ($reports.Count -ne 13) { throw "Incomplete map reports ($mode)" }
  foreach ($file in $reports) {
    $v = (Get-Content -LiteralPath $file.FullName -Raw | ConvertFrom-Json).stats
    if (!$v.samples -or !$v.runs -or $v.failed -or $v.noCatch -or $v.resets -or $v.notFinite -or $v.unstable) { throw $file.Name }
    if ($mode -eq 'all' -and $v.runs -ne (8 * $v.samples)) { throw $file.Name }
  }
}
~~~

| 模式 | 起點與輸入 | 驗收方式 |
|---|---|---|
| `all` | 對每張圖載入實際修正後的站位、低頂蹲姿和額外接觸面。同一水平位置的樓層分開測。每個起點全速往八方向走一格，包含沒有相鄰地面的方向。 | 核對每圖起點數與上一版差異。`runs` 應為 `samples` 的八倍。 |
| `stress` | 目標或中點缺少同階支撐時，對可站立方向慢走，每個邊緣起點另選第一個風險方向起跳。 | 比對 `walks`、`jumps` 和 `boundaryDirections`。蹲姿專用點的移動另由 `all` 涵蓋。 |
| `midpoints` | 在網格內沿一軸或兩軸偏移半格，每個可站高度慢走一個依座標決定的斜向，偏離格線方向 \(22.5^\circ\)。 | 補測格心以外的插值、斜坡和接縫。此模式不重複格心的八向測試。 |

- 使用實際 `advancePovMotion` 按 \(120\,\mathrm{Hz}\) 前進。離地後逐幀檢查腳下可接住角色的層，釋放輸入後最多追蹤 \(600\) 幀。`noCatch`、`resets`、`unstable`、`notFinite` 或 `failed` 任何一項非零皆要查明。回放 `failures` 和 `unsafe` 中的地圖、起點、方向與姿勢，記錄最低高度及落點。
- `blocked` 代表位移不足一格，包含真牆及外緣。比對修前後的可通行路線、模型與淨空，避免把正常走道封死。`lowerLandings` 表示落到較低樓層。`largeDrop` 統計超過 \(3.5\,\mathrm m\) 的高度下降，每份 `drops` 只列前 \(150\) 例，須區分合法高台和誤判的地下場景。
- 以成品幾何和連通性核對異常低層。`removeBackgroundCm` 的每段代表起訖欄位（含兩端）與指定公分高度，`excludedCrouch` 只排除指定柱的指定蹲姿高度。逐欄比對保留層、排除層和同柱其他高度。若某條路線消失，先查排除是否誤傷。保留原始資料供反查。
- 完成下節的獨立模型檢查與正式建置抽驗。跨圖重跑雙方出生區到每一據點的連續移動，記錄起訖點、最低高度、誤差和失敗原因。逐格測試覆蓋資料中的離散位置，不能證明未建模地面、所有連續座標及任意連續操作都正確。

## 3.1 從成品模型獨立掃描並複測

相鄰站立格的重播只能覆蓋已有站立資料的位置。先從成品模型獨立產生支撐面，再用實際站立、牆體和淨空資料跑 POV。原失敗報告可指定局部複測範圍。局部通過後，再跑一次全圖。

在專案根目錄執行。以下以 Fracture 為例，將 `blender.exe` 換成已安裝的實際路徑。Ascent 取樣讀取 `public/maps/ascent/ascent-source.gltf` 及淨空資料。其他地圖需有成品 `scene.glb` 與 `work/map-extraction/map-verification/<mapId>/reference.json`。診斷輸出放在新建的暫存資料夾。

```powershell
$mapId = 'fracture'
$blender = 'C:\path\to\blender.exe'
$auditDir = Join-Path ([System.IO.Path]::GetTempPath()) ("stratlab-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $auditDir | Out-Null

$referenceBefore = Join-Path $auditDir 'geometry-before.json'
$before = Join-Path $auditDir 'before.json'
$referenceAfter = Join-Path $auditDir 'geometry-after.json'
$localAfter = Join-Path $auditDir 'local-after.json'
$fullAfter = Join-Path $auditDir 'full-after.json'

# 修前基準與全圖掃描
& $blender --background --python-exit-code 1 --python tools/sample-pov-ground.py -- $mapId $referenceBefore
node --import tsx tools/audit-pov-ground.ts $mapId $referenceBefore $before

# 修復後，從交付模型再取樣並依原標記複測，最後掃全圖
& $blender --background --python-exit-code 1 --python tools/sample-pov-ground.py -- $mapId $referenceAfter
node --import tsx tools/audit-pov-ground.ts $mapId $referenceAfter $localAfter $before
node --import tsx tools/audit-pov-ground.ts $mapId $referenceAfter $fullAfter
```

先確認每條指令成功，並檢查報告的版本、取樣數與 `marks`。比對前後基準的站立面數及變更區域，避免因重新取樣而漏掉原失敗位置。取樣格距須小於等於角色足跡半徑，格網原點、尺寸及格距須和對應的站立資料一致。箱頂與屋頂另可用 `audit-pov-surfaces.py` 從成品幾何量測。全圖障礙物批次複測使用 `audit-pov-obstacles.ts`，需備齊每張圖的 `<mapId>.json` 幾何報告。

## 4. 在正式建置驗收

| 測項 | 通過條件 |
|---|---|
| 接縫、樓梯、坡道 | 正反向和斜向都抵達預期終點或最低位移門檻，腳底高度符合走過的地面。 |
| 跳躍、平台邊和多樓層 | 測一般跳、蹲跳、走下平台與低頂。核對中途最低腳底、是否復位、最後落地及所在樓層。 |
| 牆體、屋頂、外緣 | 實體牆阻擋，禁站屋頂不成為落點，有下層的坑洞能正常落地，沒有落點時不滑出地圖。 |
| 2D 與 POV | 驗證點放、拖曳、拒絕拖入空白區，以及離開 POV 後的位置、朝向及樓層。 |
| 全圖覆蓋 | 用成品模型找獨立路線，從雙方出生點走到各據點，包含側道、連接路及多層地形。回報哪些路線在 Chrome 實走、哪些只跑了自動掃描，以及尚未驗證的區域。 |

執行 `pnpm test`、`pnpm build` 和 `node --import tsx tools/audit-pov-movement.ts`。可用既有的 Chrome 腳本抽驗本機正式建置，也要把原重現路線走完：

```powershell
$env:STRATLAB_OFFLINE_BUILD = '1'
$env:STRATLAB_MOVEMENT_AUDIT = '1'
$env:STRATLAB_BROWSER_REPORT = 'map-repair-movement.json'
node tools/probe-web-release.mjs $mapId
```

`public/maps/` 受 Git 忽略。出貨前確認該版瀏覽器實際載入的場景、站立、視野與淨空資產。對外部 JSON 核對版本及來源與成品的 SHA-256，例如用 `Get-FileHash` 比對 `public/maps/fracture/placement.json` 和 `dist/maps/fracture/placement.json`。Ascent 的內嵌資料隨 JavaScript 重新建置，使用同一份正式成品完成 Chrome 驗收。記錄結果後清理本輪暫存輸出。

## 5. 修復紀錄範例

| 地圖與路段 | 已確認的修復與證據 |
|---|---|
| Ascent，A 點階梯下的石磚路 | 視覺模型有石磚支撐面，原站立分類漏掉混草石磚。修正後用正式建置往返，腳底最低維持 \(4\,\mathrm{m}\)。 |
| Fracture，B Tree 斜坡與北側通道 | 辨識出坡下無淨空的苔蘚取樣，以及北側平地缺口。修正站立高度和缺格後，已在 Chrome 完成東西向與南北向往返，並確認回到 2D 的位置、朝向與樓層。 |

每個新案例記錄地圖版本、地標、起點、朝向、輸入、預期終點、修前第一個異常、修法、修後位移與腳底高度、阻擋反例和剩餘驗收範圍。只有掃描結果時，將狀態寫成「自動掃描通過」。只有逐段實走完成的區域才標記為「區域驗收完成」。
