import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  Settings,
  Undo2,
  Redo2,
  Download,
  Upload,
  Save,
  Eye,
  Plus,
  FolderOpen,
  X,
  Radio,
} from "lucide-react";
import { useBoard, saveNamed, listSaved, readDraft } from "./store";
import {
  abilityStock,
  createBlankBoard,
  MAPS,
  toWorld,
  type Board,
} from "./domain";
import BoardCanvas from "./BoardCanvas";
import { agentGround } from "./placement";
import { PlannerSidebar, AgentDock, ArmedHint } from "./AgentControls";
import { slotKeys, utilityCategory } from "./abilities";
import PovBoundary from "./PovBoundary";
import { useLocale, usePreferences, type Language } from "./locale";
import { SettingsPanel, useOptions, saveFile } from "./Settings";
const Viewer3D = lazy(() => import("./Viewer3D"));
export default function App() {
  const { language, t } = useLocale();
  const { callouts, setLanguage, toggleCallouts } = usePreferences();
  const s = useBoard(),
    [modal, setModal] = useState<
      "settings" | "room" | "files" | "new" | "clear" | null
    >(null),
    [roomInput, setRoomInput] = useState(""),
    [saved, setSaved] = useState<Board[]>([]),
    [draft, setDraft] = useState<Board | null>(null),
    [savingNew, setSavingNew] = useState(false),
    file = useRef<HTMLInputElement>(null),
    trash = useRef<HTMLButtonElement>(null);
  const planName = (name: string) => (name === "未命名戰術" ? t(name) : name);
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = `TACTICAL LAB · ${t("戰術工作室")}`;
  }, [language]);
  const selected = s.board.objects.find((o) => o.id === s.selected),
    agent = selected?.kind === "agent" ? selected : undefined;
  const world = agent ? toWorld(agent.u, agent.v, s.board.mapId) : null;
  const standingGround =
    agent && world
      ? agentGround(world.x, world.z, agent.surfaceY, null, s.board.mapId)
      : null;
  const validAgent = !!agent && standingGround !== null;
  const remove = () => {
    if (selected && s.run([{ type: "remove", id: selected.id }])) {
      s.set({ selected: null, mode: "2d" });
    }
  };
  const exportFile = () => {
    const blob = new Blob([JSON.stringify(s.board, null, 2)], {
        type: "application/json",
      }),
      url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = s.board.name + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const saveToBrowser = () =>
    saveNamed()
      .then(() => s.set({ notice: "已另存至此瀏覽器的戰術清單" }))
      .catch(() => s.set({ notice: "儲存失敗，請下載 JSON 備份" }));
  const folderName = useOptions((o) => o.directory);
  const fileMode = useOptions((o) => o.file);
  const savePreferred = async () => {
    if (!fileMode) {
      await saveNamed();
      return true;
    }
    try {
      await saveFile(s.board);
      return true;
    } catch (err) {
      if ((err as Error).name === "AbortError") return false;
      throw err;
    }
  };
  const quickSave = async () => {
    if (!fileMode) return saveToBrowser();
    try {
      if (await savePreferred())
        s.set({ notice: language === "en" ? "JSON saved" : "JSON 已儲存" });
    } catch {
      s.set({
        notice:
          language === "en"
            ? "Save failed. Download JSON from Files."
            : "儲存失敗，請下載 JSON 備份",
      });
    }
  };
  const openFiles = async () => {
    setModal("files");
    const [savedResult, draftResult] = await Promise.allSettled([
      listSaved(),
      readDraft(),
    ]);
    setSaved(savedResult.status === "fulfilled" ? savedResult.value : []);
    setDraft(draftResult.status === "fulfilled" ? draftResult.value : null);
    if (
      savedResult.status === "rejected" ||
      draftResult.status === "rejected"
    ) {
      s.set({ notice: "無法讀取瀏覽器的戰術清單" });
    }
  };
  const newBoard = () => {
    s.load(createBlankBoard(s.board.mapId), { saveDraft: false });
    s.set({ tool: "select", team: "attack" });
    setModal(null);
  };
  const saveAndNew = async () => {
    setSavingNew(true);
    try {
      if (await savePreferred()) newBoard();
    } catch {
      s.set({ notice: "儲存失敗，請先下載 JSON 備份" });
    } finally {
      setSavingNew(false);
    }
  };
  useEffect(() => {
    if (s.mode === "3d" && !validAgent) s.set({ mode: "2d" });
  }, [s.mode, agent?.id, validAgent]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (modal) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s")
          e.preventDefault();
        if (e.key === "Escape" && !savingNew) setModal(null);
        return;
      }
      if ((e.target as HTMLElement).closest("input,textarea,select")) return;
      if (!e.ctrlKey && !e.metaKey && s.mode === "2d") {
        const slot = Object.entries(slotKeys).find(
          ([, k]) => k.toLowerCase() === e.key.toLowerCase(),
        )?.[0];
        if (slot && utilityCategory(s.agentKey, slot)) {
          if (abilityStock(s.board.objects, s.agentKey, slot, s.team).remaining)
            s.set({ tool: "ability", abilitySlot: slot });
          else s.set({ tool: "select", notice: "這項技能已經用完" });
        } else if (e.key === "v") s.set({ tool: "select" });
      }
      if (e.key === "Escape") s.set({ mode: "2d", tool: "select" });
      if (e.key === "Delete" || e.key === "Backspace") remove();
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === "z") {
          e.preventDefault();
          e.shiftKey ? s.redo() : s.undo();
        }
        if (e.key.toLowerCase() === "y") {
          e.preventDefault();
          s.redo();
        }
        if (e.key.toLowerCase() === "s") {
          e.preventDefault();
          if (!e.repeat) void quickSave();
        }
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  async function createRoom() {
    try {
      const r = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(s.board),
      });
      if (!r.ok) throw Error();
      const { code } = await r.json();
      s.join(code);
      setModal(null);
    } catch {
      s.set({ notice: "建立房間失敗，請確認本機服務仍在執行" });
    }
  }
  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <span className="brand-mark">T</span>
          <div>{t("戰術工作室")}</div>
        </div>
        <div className="header-divider" />
        <label className="map-picker">
          {t("地圖")}
          <select
            value={s.board.mapId}
            onChange={(e) => {
              const map = MAPS.find(({ id }) => id === e.target.value);
              if (map && map.id !== s.board.mapId) {
                s.load(createBlankBoard(map.id), { saveDraft: false });
              }
            }}
          >
            {MAPS.map(({ id, label, english }) => (
              <option key={id} value={id}>
                {language === "en" && english ? english : t(label)}
              </option>
            ))}
          </select>
        </label>
        <input
          className="board-title"
          aria-label={t("戰術名稱")}
          value={planName(s.board.name)}
          onChange={(e) => {
            if (e.target.value.trim())
              s.run([{ type: "rename", name: e.target.value.slice(0, 80) }]);
          }}
        />
        <div className="header-actions">
          <button
            className="settings-toggle"
            title={language === "en" ? "Settings" : "設定"}
            aria-label={language === "en" ? "Settings" : "設定"}
            onClick={() => setModal("settings")}
          >
            <Settings size={18} />
          </button>
          <select
            className="language-picker"
            aria-label={t("語言")}
            value={language}
            onChange={(e) => setLanguage(e.target.value as Language)}
          >
            <option value="zh-TW" lang="zh-TW">
              繁中
            </option>
            <option value="en" lang="en">
              English
            </option>
          </select>
          <button className="new-plan-button" onClick={() => setModal("new")}>
            <Plus size={16} />
            {t("新增空白戰術")}
          </button>
          <button onClick={openFiles}>
            <FolderOpen size={16} />
            {t("戰術檔案")}
          </button>
          <button className="room-button" onClick={() => setModal("room")}>
            <Radio size={16} />
            {s.room
              ? `${s.room} · ${t("{count} 人", { count: s.peers })}`
              : t("房號共編")}
            {s.room && <i className={s.connected ? "online" : "offline"} />}
          </button>
        </div>
      </header>
      <div className="workspace">
        <PlannerSidebar
          onClear={() => setModal("clear")}
          onDelete={remove}
          trash={trash}
        />
        <main>
          <div className="editor-toolbar">
            <div className="view-tabs">
              <button
                className={s.mode === "2d" ? "active" : ""}
                onClick={() => s.set({ mode: "2d" })}
              >
                {t("2D 戰術布置")}
              </button>
              <button
                disabled={!validAgent}
                className={s.mode === "3d" ? "active" : ""}
                onClick={() => s.set({ mode: "3d" })}
              >
                <Eye size={15} />
                {t("3D 人物 POV")}
              </button>
            </div>
            <div className="toolbar-actions">
              {s.mode === "2d" && (
                <button
                  className="callout-toggle"
                  aria-pressed={callouts}
                  onClick={toggleCallouts}
                >
                  {t("點位名稱")}
                </button>
              )}
              <button
                title={s.room ? t("共編時暫不提供復原") : t("復原 Ctrl+Z")}
                aria-label={t("復原")}
                disabled={!s.past.length || !!s.room}
                onClick={s.undo}
              >
                <Undo2 size={17} />
              </button>
              <button
                aria-label={t("重做")}
                disabled={!s.future.length || !!s.room}
                onClick={s.redo}
              >
                <Redo2 size={17} />
              </button>
            </div>
          </div>
          <div
            className={
              "editor-content " + (s.mode === "2d" ? "planning-layout" : "")
            }
          >
            <div
              className="board-layer"
              style={{ display: s.mode === "3d" && agent ? "none" : "flex" }}
            >
              <BoardCanvas key={s.board.mapId} trash={trash} />
              <ArmedHint />
            </div>
            {s.mode === "2d" && <AgentDock />}
            {s.mode === "3d" && agent && (
              <PovBoundary
                fallbackText={t(
                  "此裝置無法開啟 3D，請使用上方「2D 戰術布置」繼續編輯。",
                )}
              >
                <Suspense
                  fallback={<div className="boot">{t("準備 POV…")}</div>}
                >
                  <Viewer3D
                    key={`${s.board.mapId}:${agent.id}`}
                    agent={agent}
                    board={s.board}
                  />
                </Suspense>
              </PovBoundary>
            )}
          </div>
          <footer>
            <span>
              <i className="live-dot" />
              {t(s.status)}
            </span>
            <span>
              {t("{count} 個物件", { count: s.board.objects.length })} <b>·</b>{" "}
              {s.room
                ? s.connected
                  ? t("共編連線中")
                  : t("共編已離線")
                : t("私人本機戰術")}
            </span>
          </footer>
        </main>
      </div>
      {s.notice && (
        <div className="toast" role="status">
          {t(s.notice)}
          <button
            aria-label={t("關閉提示")}
            onClick={() => s.set({ notice: "" })}
          >
            <X size={16} />
          </button>
        </div>
      )}
      <input
        hidden
        ref={file}
        type="file"
        accept=".json,application/json"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            if (f.size > 1024 * 1024) throw Error();
            s.load(JSON.parse(await f.text()));
            setModal(null);
          } catch {
            s.set({ notice: "無法匯入，請選擇小於 1 MB 的戰術 JSON" });
          }
          e.target.value = "";
        }}
      />
      {modal && (
        <div className="modal-backdrop">
          <section className="modal" role="dialog" aria-modal="true">
            <button
              className="close"
              aria-label={t("關閉視窗")}
              disabled={savingNew}
              onClick={() => setModal(null)}
            >
              <X size={20} />
            </button>
            {modal === "settings" ? (
              <SettingsPanel close={() => setModal(null)} />
            ) : modal === "room" ? (
              <>
                <h2>{t("一起布置同一套戰術")}</h2>
                <p>
                  {t(
                    "持有房號的人都能編輯。每人的 3D 環視獨立操作，人物位置與道具則即時同步。",
                  )}
                </p>
                {s.room ? (
                  <div className="room-current">
                    <strong>{s.room}</strong>
                    <span>
                      {s.connected ? t("已連線") : t("已離線")} ·{" "}
                      {t("{count} 人", { count: s.peers })}
                    </span>
                    <button
                      onClick={() => {
                        s.join(s.room);
                        setModal(null);
                      }}
                    >
                      {t("重新加入")}
                    </button>
                    <button
                      onClick={() => {
                        s.leave();
                        setModal(null);
                      }}
                    >
                      {t("離開並保留本機副本")}
                    </button>
                  </div>
                ) : (
                  <button className="primary" onClick={createRoom}>
                    {t("用目前戰術建立房間")}
                  </button>
                )}
                <div className="or">{t("或加入現有房間")}</div>
                <div className="join-row">
                  <input
                    placeholder={t("6 碼房號")}
                    aria-label={t("房號")}
                    inputMode="numeric"
                    value={roomInput}
                    maxLength={6}
                    onChange={(e) =>
                      setRoomInput(
                        e.target.value.replace(/\D/g, "").slice(0, 6),
                      )
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && roomInput.length === 6) {
                        s.join(roomInput);
                        setModal(null);
                      }
                    }}
                  />
                  <button
                    disabled={roomInput.length !== 6}
                    onClick={() => {
                      s.join(roomInput);
                      setModal(null);
                    }}
                  >
                    {t("加入")}
                  </button>
                </div>
                <p className="muted">
                  {t(
                    "目前由這台電腦提供共編服務。同一網路的夥伴需連到本機區網位址；尚未部署至公開網路。",
                  )}
                </p>
              </>
            ) : modal === "new" ? (
              <>
                <h2>{t("新增空白戰術")}</h2>
                <p>
                  {t("要先另存目前的戰術嗎？目前畫面會切換到新的空白戰術。")}
                </p>
                <div className="dialog-actions">
                  <button disabled={savingNew} onClick={() => setModal(null)}>
                    {t("取消")}
                  </button>
                  <button disabled={savingNew} onClick={newBoard}>
                    {t("直接新增")}
                  </button>
                  <button
                    className="primary"
                    disabled={savingNew}
                    onClick={saveAndNew}
                  >
                    {savingNew ? t("儲存中…") : t("儲存後新增")}
                  </button>
                </div>
              </>
            ) : modal === "clear" ? (
              <>
                <h2>{t("清除地圖物件")}</h2>
                <p>
                  {s.room
                    ? t("這會清除房間內雙方的所有地圖物件。")
                    : t(
                        "這會清除雙方的角色、技能、路線、畫筆和註記，可用復原取回。",
                      )}
                </p>
                <div className="dialog-actions">
                  <button onClick={() => setModal(null)}>{t("取消")}</button>
                  <button
                    className="danger"
                    onClick={() => {
                      s.run([{ type: "clear" }]);
                      s.set({ selected: null, tool: "select", mode: "2d" });
                      setModal(null);
                    }}
                  >
                    {t("清除全部")}
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2>{t("戰術檔案")}</h2>
                <p>
                  {t(
                    "編輯會自動更新最近草稿。另存會保留獨立版本，下載 JSON 可備份或在其他裝置開啟。",
                  )}
                </p>
                <div className="file-actions">
                  <button
                    className="primary"
                    onClick={() => void saveToBrowser().then(openFiles)}
                  >
                    <Save size={17} /> {t("另存到瀏覽器")}
                  </button>
                  <button onClick={() => file.current?.click()}>
                    <Upload size={17} /> {t("匯入 JSON")}
                  </button>
                  {fileMode && (
                    <button onClick={quickSave}>
                      {folderName
                        ? language === "en"
                          ? "Save to folder"
                          : "另存到資料夾"
                        : language === "en"
                          ? "Save JSON as…"
                          : "指定位置另存 JSON"}
                    </button>
                  )}
                  <button onClick={exportFile}>
                    <Download size={17} /> {t("下載 JSON")}
                  </button>
                </div>
                {draft && (
                  <button
                    className="saved-row"
                    onClick={() => {
                      s.load(draft);
                      setModal(null);
                    }}
                  >
                    <FolderOpen size={18} />
                    <span>
                      {t("繼續最近草稿")} · {planName(draft.name)}
                    </span>
                  </button>
                )}
                <h3>{t("已另存的戰術")}</h3>
                {saved.length ? (
                  saved.map((b, i) => (
                    <button
                      className="saved-row"
                      key={i}
                      onClick={() => {
                        s.load(b);
                        setModal(null);
                      }}
                    >
                      <FolderOpen size={18} />
                      <span>{planName(b.name)}</span>
                      <span className="saved-count">
                        {t("{count} 個物件", { count: b.objects.length })}
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="empty-selection">{t("尚無另存的戰術。")}</div>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
