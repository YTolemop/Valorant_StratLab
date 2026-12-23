# StratLab 地圖驗收紀錄（2026-12-23）

使用本機 dist 和獨立 Chrome 測試，不涉及正式部署。13 張地圖通過基本操作，56 條預定路線各自完成去程、回程和戰術板位置同步。數字採各路線最新結果，含重測。

## 測試方法與限制

- 透過小地圖讀取位置，以鍵盤和滑鼠轉向操作。代碼首字 A、D 代表攻守出生區，次字代表據點。Haven B 目標採距地標約 4.26 公尺的可達地面。
- 回程戰術板水平偏差須小於 1.7 公尺，最大實測 1.535 公尺以內，樓層高度差均小於 0.5 公尺。224 張關鍵畫面已驗證可解碼且非單色。
- 首批回歸通過 50 條。修正測試器把截圖等待算成卡住的問題，單獨重測通過 5 條。Pearl DB 在回程偏移後反覆轉向最近點，改為瞄準前方路點後通過。未修改遊戲碰撞規則。未在最後一次導向調整後重跑其餘 55 條。
- 本次範圍限指定路線。未逐角度人工確認材質、破圖、全部可走區域或多人連線。原始截圖、軌跡和日誌驗收後清除。
- 如需重建路線，使用 tools/plan-web-routes.ts 與 work/qa-1217/anchors-checked.json，搭配 tools/check-web-routes.ts 預演。前視距離預設 2.65，Haven AC 為 1，Haven AB、Abyss DA、Pearl DB 為 1.3，Lotus DB、Abyss AA、Corrode AA 為 1.65，Corrode AB、DA 為 2.1。

## 路線結果

~~~text
abyss PASS AA=PASS AB=PASS DA=PASS DB=PASS
ascent PASS AA=PASS AB=PASS DA=PASS DB=PASS
bind PASS AA=PASS AB=PASS DA=PASS DB=PASS
breeze PASS DB=PASS DA=PASS AB=PASS AA=PASS
corrode PASS AA=PASS AB=PASS DA=PASS DB=PASS
fracture PASS DB=PASS DA=PASS AB=PASS AA=PASS
haven PASS AA=PASS AB=PASS AC=PASS DA=PASS DB=PASS DC=PASS
icebox PASS AA=PASS AB=PASS DA=PASS DB=PASS
lotus PASS DA=PASS DB=PASS DC=PASS AA=PASS AB=PASS AC=PASS
pearl PASS DA=PASS DB=PASS AA=PASS AB=PASS
split PASS AA=PASS AB=PASS DA=PASS DB=PASS
summit PASS DA=PASS DB=PASS AA=PASS AB=PASS
sunset PASS DB=PASS DA=PASS AB=PASS AA=PASS
Basic 13/13, round trips 56/56, review 0
~~~
