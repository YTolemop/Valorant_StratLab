# 13 張地圖驗收與交接

## 計畫

1. 對每張圖逐格逐層跑八方向、邊緣慢走與起跳、半格偏移。記錄未落地、復位、落點無支撐。大落差需分開確認。
2. 檢查平坦路線受阻與跳躍，區分裝飾物、正常牆面及淨空不足。
3. 以本機來源座標與地標核對轉換、比例和方向。缺少遊戲實測的部分獨立列出。
4. 從多個地標轉動相機，檢視畫面缺口、穿面與黑塊。記錄相機與可重現證據。
5. 查貼圖解碼、材質綁定、燈光與渲染結果。局部錯誤優先修補，有大範圍結構性缺損才考慮以專案既有素材重建。

## 執行紀錄

- 2026-12-17 開始。工作目錄 work/qa-1217，before/source.zip 保留修改前 Git 版本。保留私人房間資料，測試不連線至多人房間。

### 2026-12-18 續跑完成

12/17 的多角度渲染只留下 11 張地圖的完成紀錄，這次重新跑完 13 張。逐圖統計見 [map-qa-1218.csv](map-qa-1218.csv)。保留既有模型，未重新擷取遊戲檔案。局部調整能解決已重現的樓梯卡點、遮擋和大面積黑塊。

#### 移動與落地

- 39 份報告共 16,694,479 次模擬，含 209,952 次起跳輸入。復位、失去下方支撐、非有限座標、結束未落地均為 0。237,706 次落差超過 3.5 公尺，有落點不代表該處設計上應能掉落。原有外界保護與可走下的平台邊緣規則保留。
- 300 個地標各跑八方向，2,400 條跑步路線中 2,297 條位移至少 1 公尺，103 條較短。每個地標至少有一條可前進，另跑 2,400 條起跳路線。牆前朝牆跑也計入短路線。
- 5,119,922 次短步重播中，未達一格從 2,425 降為 2,215，集中於 Ascent。分類為牆 1,768、實體 435、排除樓層 2、台階 1、頭頂淨空 1、延長重播可通過 8。分類根據目前碰撞資料，仍需對照畫面判斷個別裝飾是否該有碰撞。
- Ascent 三段樓梯及兩處鋪面接縫的腳底採樣會保留上一階。僅在指定平面範圍、高度和鄰近接觸高度均吻合時採用站位層。保留下層通道。三段樓梯雙向、走跑、跳或不跳共 24 組到達目標樓層，已納入 tests/ascent-pov-replay.test.ts。

#### 座標

300 個地標逐名及三軸對照本機 map-verification 的 reference.json，座標差為 0。平面投影往返誤差小於 0.000001 公尺。Summit 的 Attacker Side Spawn 原始座標 (1100, -100, 200) 位於可走區外，站位檢查沿用戰術板標籤附近 (10.5, 2.16, 59) 公尺，未改動原始投影。這是本機版本的一致性檢查，未與目前線上遊戲實測逐點比對。

#### 畫面與材質

- 使用專案載入器、燈光和 Chrome SwiftShader，在 74 個站位各取四個水平朝向和斜上、斜下，合計 444 張 384 × 216 畫面。載入錯誤、已綁定底色貼圖缺 UV、全黑或全白畫面皆為 0。近黑為加權亮度低於 12，最高為 Ascent Mid Market 仰視 13.91%，包含深色遮棚。Haven 和 Breeze 的暗部亦可見屋架或頂板。抽樣無法排除其他角度的穿面、貼圖錯位或細小裂縫。
- 12 張 GLB 的打包材質將粗糙度放在藍色通道。比對原始 PNG 通道平均值後，對 1,275 個名稱改讀藍色，使用來源紅色平均值近似金屬度，無環境反射時限制金屬度。Ascent 沿用獨立著色器，Mid Market 灰色鋪面查到 HerringBoneAsphalt 的 Blend To Flat 設定，保留原樣。
- 未套用通道修補的名稱有 Bench_0_M0_MRA、Doorway_0_M1_ATowerFancyFrame_MRA、Door_0_M0_GenericA_MRA、Specular_Highlights_Test_01、Specular_Highlights_Test_02、GradientSkyBWSmall_CubeMap。後續取得可靠來源後再核對。
- 隱藏匯出後會遮擋道路的指定粒子遮罩，部分光束、落葉效果因此省略。Bind 和 Icebox 僅調整指定 Kingdom 面板。近黑占比是定位線索，不能單獨判定貼皮正確。

| 地圖與站位 | 畫面 | 12/17 初測 | 12/18 重測 |
|---|---|---:|---:|
| Lotus C Site | 2-1 | 82.71% | 0.00% |
| Breeze B Site | 0-2 | 43.85% | 0.14% |
| Bind B Hall | 2-2 | 31.11% | 0.36% |
| Abyss Mid Catwalk | 5-2 | 24.87% | 0.04% |
| Icebox B Site | 1-3 | 8.95% | 0.02% |

#### 重跑與交接

在專案根目錄執行，需有本機 public/maps、work/map-extraction 的原始圖片與地標資料、Node 相依套件、Python Pillow 和 NumPy。STRATLAB_BROWSER 可指定 Chrome 執行檔。每次使用新目錄，渲染器會略過已有 done.json 的地圖。

```powershell
$run = "work/qa-" + (Get-Date -Format yyyyMMdd-HHmmss)
New-Item -ItemType Directory -Path $run
node --import tsx tools/audit-map-anchors.ts "$run/anchors.json"
node --import tsx tools/audit-pov-movement.ts > "$run/routes.log"
foreach ($mode in 'all','stress','midpoints') {
  node --import tsx tools/audit-pov-boundaries.ts "$run/motion" $mode
}
python tools/verify-map-channels.py
node tools/render-map-check.mjs "$run/views"
python tools/summarize-map-qa.py "$run/views" "$run/motion" $run
```

本次本機證據位於 work/qa-1217。views 為初測，dec18 為重測，畫面同名 JSON 含相機位置與角度。current 存放移動結果，routes18.log 為短步和地標測試，anchors-checked.json 為逐名核對。後續優先檢查大落差樣本、短路線與仰視遮棚。模型、測試畫面、房間資料及備份不納入 Git。

TypeScript、Vitest 16 檔 147 項、多人房間整合測試和 Vite 建置通過。已核對 2,284 個 public 檔案的建置副本大小並更新 dist。Vite 有大型區塊警告。未推送。
