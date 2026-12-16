import { create } from "zustand";

export type Language = "zh-TW" | "en";

function readPreference(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePreference(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Preferences still work for the current page when storage is unavailable.
  }
}

export const usePreferences = create<{
  language: Language;
  callouts: boolean;
  setLanguage: (language: Language) => void;
  toggleCallouts: () => void;
}>((set, get) => ({
  language: readPreference("stratlab-language") === "en" ? "en" : "zh-TW",
  callouts: readPreference("stratlab-callouts") !== "false",
  setLanguage(language) {
    set({ language });
    writePreference("stratlab-language", language);
  },
  toggleCallouts() {
    const callouts = !get().callouts;
    set({ callouts });
    writePreference("stratlab-callouts", String(callouts));
  },
}));

const english: Record<string, string> = {
  戰術工作室: "Tactical Lab",
  地圖: "Map",
  語言: "Language",
  點位名稱: "Callouts",
  義境空島: "Ascent",
  無法載入地圖或戰術檔案: "Could not load the map or plan",
  "載入地圖資料中…": "Loading map data…",
  無法載入房間的地圖資料: "Could not load the room's map data",
  戰術名稱: "Plan name",
  未命名戰術: "Untitled plan",
  新增空白戰術: "New plan",
  戰術檔案: "Plans",
  房號共編: "Co-edit",
  "{count} 人": "Players: {count}",
  "2D 戰術布置": "2D Board",
  "3D 人物 POV": "3D POV",
  共編時暫不提供復原: "Undo is unavailable in shared rooms",
  "復原 Ctrl+Z": "Undo Ctrl+Z",
  復原: "Undo",
  重做: "Redo",
  "準備 POV…": "Preparing POV…",
  "{count} 個物件": "Objects: {count}",
  共編連線中: "Room connected",
  共編已離線: "Room disconnected",
  私人本機戰術: "Local plan",
  關閉提示: "Dismiss notice",
  關閉視窗: "Close dialog",
  一起布置同一套戰術: "Plan together",
  "持有房號的人都能編輯。每人的 3D 環視獨立操作，人物位置與道具則即時同步。":
    "Anyone with the room code can edit. Placements sync across the room, and each player controls their own 3D view.",
  已連線: "Connected",
  已離線: "Disconnected",
  重新加入: "Rejoin",
  離開並保留本機副本: "Leave and keep a local copy",
  用目前戰術建立房間: "Create a room from this plan",
  或加入現有房間: "Or join an existing room",
  "6 碼房號": "6-digit room code",
  房號: "Room code",
  加入: "Join",
  "目前由這台電腦提供共編服務。同一網路的夥伴需連到本機區網位址；尚未部署至公開網路。":
    "This computer hosts the room. Players on the same network can connect using its LAN address.",
  "要先另存目前的戰術嗎？目前畫面會切換到新的空白戰術。":
    "Save the current plan before starting a blank one?",
  取消: "Cancel",
  直接新增: "Start blank",
  儲存後新增: "Save and start blank",
  清除地圖物件: "Clear map objects",
  "這會清除房間內雙方的所有地圖物件。":
    "This clears all objects for both teams in the room.",
  "這會清除雙方的角色、技能、路線、畫筆和註記，可用復原取回。":
    "This clears both teams’ agents, abilities, routes, drawings, and notes. You can undo it.",
  清除全部: "Clear all",
  "編輯會自動更新最近草稿。另存會保留獨立版本，下載 JSON 可備份或在其他裝置開啟。":
    "Edits update the latest draft. Save a separate copy here or download JSON to back it up or open it elsewhere.",
  另存到瀏覽器: "Save in browser",
  "匯入 JSON": "Import JSON",
  "下載 JSON": "Download JSON",
  繼續最近草稿: "Resume latest draft",
  已另存的戰術: "Saved plans",
  "尚無另存的戰術。": "No saved plans yet.",
  控場: "Controller",
  先鋒: "Initiator",
  決鬥: "Duelist",
  守衛: "Sentinel",
  選取: "Select",
  路線: "Route",
  畫筆: "Draw",
  進攻方: "Attackers",
  防守方: "Defenders",
  放置陣營: "Placement team",
  放置進攻方物件: "Place attacker objects",
  放置防守方物件: "Place defender objects",
  進攻: "Attack",
  防守: "Defend",
  "{team} {count} 位特務，上限 {limit}": "{team}: {count} of {limit} agents",
  "{team}特務": "{team}",
  清除地圖上的所有物件: "Clear all map objects",
  清除: "Clear",
  "拖曳地圖物件到此處，或先選取物件再按垃圾桶":
    "Drop an object here or click to delete the selection",
  垃圾桶: "Delete",
  特務: "Agents",
  搜尋特務: "Search agents",
  依定位篩選特務: "Filter agents by role",
  全部: "All",
  "特務 {name}": "Agent {name}",
  已上場: "Placed",
  找不到符合條件的特務: "No matching agents",
  這位特務已在本方場上: "This agent is already on the team",
  本方特務已滿五位: "This team already has five agents",
  本方已滿: "Team full",
  放置特務: "Place agent",
  "剩餘 {remaining}／{max}": "{remaining}/{max} left",
  "共用{label}：剩餘 {remaining}／{max}":
    "Shared {label}: {remaining}/{max} left",
  星體: "Stars",
  "吞噬／幽靈": "Devour / Dismiss",
  "最遠施放 {range} 公尺": "Cast range: {range} m",
  "最長 {length} 公尺": "Maximum length: {length} m",
  "放置 {name}": "Place {name}",
  "點地圖放置 · Shift 連續放置 · Esc 取消":
    "Click the map to place · Shift to repeat · Esc to cancel",
  "點地圖放置 · Esc 取消": "Click the map to place · Esc to cancel",
  "進攻方 ↑ · 防守方 ↓": "Attackers ↑ · Defenders ↓",
  "防守方 ↑ · 進攻方 ↓": "Defenders ↑ · Attackers ↓",
  縮小地圖: "Zoom out",
  放大地圖: "Zoom in",
  置中: "Center",
  "右鍵平移 · 雙擊特務開啟 POV · 拖到垃圾桶刪除":
    "Right-drag to pan · Double-click an agent for POV · Drag to Delete",
  在地圖上按住拖曳繪製: "Drag on the map to draw",
  點擊地圖放置物件: "Click the map to place an object",
  煙: "S",
  "固定 POV": "Fixed POV",
  "人物 POV": "Agent POV",
  "WASD 移動 · Shift 慢走 · Ctrl 蹲下 · Space 跳躍 · Esc 釋放滑鼠":
    "WASD Move · Shift Walk · Ctrl Crouch · Space Jump · Esc Release mouse",
  "POV 即時小地圖": "Live POV minimap",
  "釋放滑鼠": "Release mouse",
  "進入移動模式": "Start moving",
  "無法鎖定滑鼠，請在頁面取得焦點後重試。":
    "Could not lock the mouse. Focus the page and try again.",
  "按住畫面拖曳環視 · 不移動位置": "Drag to look around from this position",
  站立地表: "Standing surface",
  自動偵測: "Auto-detect",
  "將目前朝向套用至 2D": "Apply view direction to 2D",
  "朝向 {angle}° · 地表 {ground} m": "Heading {angle}° · Surface {ground} m",
  效能資訊: "Performance",
  "正在環視測試…": "Running rotation test…",
  "測試 360° 環視": "Test 360° rotation",
  "繪製批次 {calls} · 三角形 {triangles} 千 · GPU 貼圖 {textures} · 環視平均 {mean} ms · P95 {p95} ms":
    "Draw calls {calls} · Triangles {triangles}k · GPU textures {textures} · Mean {mean} ms · P95 {p95} ms",
  "水平視野 103° · 16:9 · 眼高 {height} m（待實景校正）":
    "Horizontal FOV 103° · 16:9 · Eye height {height} m (pending calibration)",
  範圍特效為重建示意: "Ability areas are approximations",
  "此裝置無法開啟 3D，請使用上方「2D 戰術布置」繼續編輯。":
    "3D is unavailable on this device. Use the 2D Board to keep editing.",
  "準備 3D 地圖…": "Preparing the 3D map…",
  "讀取地圖材質目錄…": "Reading the map material catalog…",
  "整理地圖繪製批次…": "Preparing map batches…",
  "準備環視材質…": "Preparing POV materials…",
  "準備人物與技能模型…": "Preparing agent and ability models…",
  "下載地圖 {size} MB": "Downloading map: {size} MB",
  "準備材質 {count} / {total}": "Preparing materials: {count} / {total}",
  "準備環視 {count} / 8": "Preparing POV: {count} / 8",
  "3D 載入失敗，仍可返回 2D 編輯。{error}":
    "3D failed to load. You can keep editing in 2D. {error}",
  "原始人物 {people} · 原始裝置 {devices}":
    "Agent models: {people} · Device models: {devices}",
  部分載入失敗: "Some models failed to load",
  "此處無法站立，請返回 2D 將人物移至通道。":
    "This position has no standing surface. Move the agent in 2D.",
  "儲存中…": "Saving…",
  尚未編輯: "No edits yet",
  草稿已存於此瀏覽器: "Draft saved in this browser",
  "本機儲存失敗，請匯出 JSON": "Local save failed. Export a JSON backup.",
  已另存至此瀏覽器的戰術清單: "Saved to this browser’s plan list",
  "儲存失敗，請下載 JSON 備份": "Save failed. Download a JSON backup.",
  "儲存失敗，請先下載 JSON 備份": "Save failed. Download a JSON backup first.",
  無法讀取瀏覽器的戰術清單: "Could not read this browser’s plans",
  這項技能已經用完: "No charges left for this ability",
  "建立房間失敗，請確認本機服務仍在執行":
    "Could not create the room. Check that the local server is running.",
  "無法匯入，請選擇小於 1 MB 的戰術 JSON":
    "Import failed. Select a plan JSON smaller than 1 MB.",
  無法放置此物件: "Could not place this object",
  "此處無法站立，請先移動人物": "Move the agent to a valid standing position",
  "連線中斷，請重新加入或離開房間後編輯":
    "Rejoin or leave the disconnected room before editing",
  操作失敗: "Action failed",
  "檔案不符合目前 Ascent 地圖版本或資料格式":
    "The file does not match the current Ascent revision or plan format",
  "請輸入 6 碼數字房號": "Enter a 6-digit room code",
  "連接房間中…": "Connecting to the room…",
  "房間連線已中斷，可重新加入；目前內容仍保留":
    "Room disconnected. Your current plan is still open and you can rejoin.",
  無法連線到共編服務: "Could not connect to the room server",
  "每一方最多只能放置 5 位特務": "Each team can have up to five agents",
  同一方不能重複配置相同特務: "An agent can only be placed once per team",
  "這裡無法站立，請避開牆體與障礙物":
    "Choose a standing position clear of walls and obstacles",
  "這裡無法站立，已保留原本位置":
    "This position is blocked. The agent stayed in place.",
  物件已被刪除: "This object has already been removed",
  物件已存在: "This object already exists",
  不能修改物件識別: "An object's identity cannot be changed",
  "找不到房間，請確認房號": "Room not found. Check the room code.",
  房間已滿: "The room is full",
  操作過於頻繁: "Too many actions. Try again shortly.",
  "操作未套用，資料可能已由其他人修改":
    "The change was not applied. Someone else may have edited the plan.",
  "共編服務的磁碟儲存失敗，請匯出 JSON 備份":
    "The server could not save the room. Export a JSON backup.",
};

export function translate(
  language: Language,
  text: string,
  values?: Record<string, string | number>,
) {
  const localized = language === "en" ? (english[text] ?? text) : text;
  return values
    ? localized.replace(/\{(\w+)\}/g, (token, key: string) =>
        String(values[key] ?? token),
      )
    : localized;
}

export function useLocale() {
  const language = usePreferences((state) => state.language);
  return {
    language,
    t: (text: string, values?: Record<string, string | number>) =>
      translate(language, text, values),
  };
}
