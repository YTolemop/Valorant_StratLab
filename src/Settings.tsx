import { openDB } from "idb";
import { create } from "zustand";
import { useState } from "react";
import { useLocale } from "./locale";
import type { Board } from "./domain";

export const defaults = {
  sensitivity: 1,
  file: false,
  directory: "",
  keys: {
    forward: "KeyW",
    left: "KeyA",
    back: "KeyS",
    right: "KeyD",
    walk: "ShiftLeft",
    crouch: "ControlLeft",
    jump: "Space",
  },
};
type Options = typeof defaults;
type Action = keyof Options["keys"];
const actions = Object.keys(defaults.keys) as Action[];
const names = ["前進", "左移", "後退", "右移", "慢走", "蹲下", "跳躍"];
const english = ["Forward", "Left", "Back", "Right", "Walk", "Crouch", "Jump"];
const id = "stratlab-controls-v1";
export const validKey = (k: string) =>
  /^(Key[A-Z]|Digit[0-9]|Arrow(Up|Left|Down|Right)|Space|ShiftLeft|ControlLeft|Enter|CapsLock|Numpad[0-9])$/.test(
    k,
  );
export const normalize = (k: string) =>
  k.replace(/^(Control|Shift)Right$/, "$1Left");
export const label = (k: string) =>
  k
    .replace(/^(Key|Digit)/, "")
    .replace("ShiftLeft", "Shift")
    .replace("ControlLeft", "Ctrl")
    .replace("Arrow", "")
    .replace("Numpad", "Num ");
export function readOptions(): Options {
  try {
    const v = JSON.parse(localStorage.getItem(id) || "null");
    if (
      typeof v.sensitivity === "number" &&
      v.sensitivity >= 0.1 &&
      v.sensitivity <= 3 &&
      typeof v.file === "boolean" &&
      actions.every((a) => validKey(v.keys[a])) &&
      new Set(actions.map((a) => v.keys[a])).size === actions.length
    )
      return {
        ...defaults,
        ...v,
        directory: typeof v.directory === "string" ? v.directory : "",
      };
  } catch {}
  return defaults;
}
export const useOptions = create<Options>(() => readOptions());
export function binding(code: string) {
  const keys = useOptions.getState().keys;
  return actions.find((a) => keys[a] === normalize(code));
}
type Picker = (o: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<{ createWritable(): Promise<FileSystemWritableFileStream> }>;
type Folder = FileSystemDirectoryHandle & {
  requestPermission?: (o: { mode: "readwrite" }) => Promise<PermissionState>;
};
const browser = globalThis as typeof globalThis & {
  showSaveFilePicker?: Picker;
  showDirectoryPicker?: (o: { mode: "readwrite" }) => Promise<Folder>;
};
const picker = browser.showSaveFilePicker;
let storage: ReturnType<typeof openDB> | undefined;
const locations = () =>
  (storage ??= openDB("stratlab-locations", 1, {
    upgrade(db) {
      db.createObjectStore("folders");
    },
  }));
async function destination(board: Board) {
  const base = board.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 55);
  const { directory } = useOptions.getState();
  if (directory) {
    const folder: Folder | undefined = await (
      await locations()
    ).get("folders", "current");
    if (!folder || folder.name !== directory)
      throw Error("Choose the folder again");
    if (
      folder.requestPermission &&
      (await folder.requestPermission({ mode: "readwrite" })) !== "granted"
    )
      throw Error("Permission denied");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    return folder.getFileHandle(
      base + "-" + stamp + "-" + crypto.randomUUID().slice(0, 8) + ".json",
      { create: true },
    );
  }
  if (!picker) throw Error("No picker");
  return picker.call(window, {
    suggestedName: base + ".json",
    types: [{ description: "JSON", accept: { "application/json": [".json"] } }],
  });
}
export async function saveFile(board: Board) {
  const handle = await destination(board);
  const stream = await handle.createWritable();
  try {
    await stream.write(JSON.stringify(board, null, 2));
    await stream.close();
  } catch (e) {
    await stream.abort().catch(() => {});
    throw e;
  }
}
export function SettingsPanel({ close }: { close: () => void }) {
  const en = useLocale().language === "en";
  const [value, setValue] = useState(useOptions.getState);
  const [folder, setFolder] = useState<Folder>();
  const [capture, setCapture] = useState<Action | null>(null);
  const [error, setError] = useState("");
  const txt = (cn: string, enText: string) => (en ? enText : cn);
  return (
    <div className="preferences">
      <h2>{txt("設定", "Settings")}</h2>
      <label className="pref-line" htmlFor="sensitivity">
        {txt("POV 滑鼠靈敏度", "POV mouse sensitivity")}{" "}
        <output>{value.sensitivity.toFixed(2)}×</output>
      </label>
      <input
        type="range"
        id="sensitivity"
        min="0.1"
        max="3"
        step="0.05"
        value={value.sensitivity}
        onChange={(e) => setValue({ ...value, sensitivity: +e.target.value })}
      />
      <h3>{txt("移動鍵位", "Movement keys")}</h3>
      <div className="bindings">
        {actions.map((a, i) => (
          <button
            key={a}
            aria-pressed={capture === a}
            onBlur={() => setCapture(null)}
            onClick={() => {
              setCapture(a);
              setError("");
            }}
            onKeyDown={(e) => {
              if (capture !== a || e.key === "Tab") return;
              e.preventDefault();
              e.stopPropagation();
              if (e.key === "Escape") {
                setCapture(null);
                setError("");
                return;
              }
              const code = normalize(e.code);
              if (!validKey(code) || e.altKey || e.metaKey) {
                setError(
                  txt(
                    "請使用字母、數字、方向鍵、Shift、Ctrl、Space、Enter 或 CapsLock。",
                    "Use letters, numbers, arrows, Shift, Ctrl, Space, Enter or CapsLock.",
                  ),
                );
                return;
              }
              const duplicate = actions.find(
                (k) => k !== a && value.keys[k] === code,
              );
              if (duplicate) {
                setError(
                  txt("此鍵已用於", "Already assigned to ") +
                    (en ? english : names)[actions.indexOf(duplicate)],
                );
                return;
              }
              setValue({ ...value, keys: { ...value.keys, [a]: code } });
              setError("");
              setCapture(null);
            }}
          >
            <span>{(en ? english : names)[i]}</span>
            <kbd>
              {capture === a
                ? txt("請按鍵", "Press key")
                : label(value.keys[a])}
            </kbd>
          </button>
        ))}
      </div>
      <label className="pref-line">
        {txt("預設存檔位置", "Default save location")}
        <select
          value={value.directory ? "folder" : value.file ? "file" : "browser"}
          onChange={async (e) => {
            const mode = e.target.value;
            setError("");
            if (mode === "folder") {
              try {
                const picked = await browser.showDirectoryPicker!({
                  mode: "readwrite",
                });
                setFolder(picked);
                setValue({ ...value, file: true, directory: picked.name });
              } catch (err) {
                if ((err as Error).name !== "AbortError")
                  setError(
                    txt(
                      "無法開啟資料夾，請改用下載。",
                      "Cannot open folder. Try a download.",
                    ),
                  );
              }
            } else {
              setFolder(undefined);
              setValue({ ...value, file: mode === "file", directory: "" });
            }
          }}
        >
          <option value="browser">{txt("此瀏覽器", "This browser")}</option>
          <option value="file" disabled={!picker}>
            {txt("每次選擇 JSON 位置", "Choose JSON location each time")}
          </option>
          <option value="folder" disabled={!browser.showDirectoryPicker}>
            {txt("指定資料夾", "Choose folder")}
          </option>
        </select>
      </label>
      {value.directory && (
        <div className="folder-row">
          <span>{value.directory}</span>
          <button
            onClick={async () => {
              try {
                const next = await browser.showDirectoryPicker!({
                  mode: "readwrite",
                });
                setFolder(next);
                setValue({ ...value, directory: next.name });
                setError("");
              } catch (err) {
                if ((err as Error).name !== "AbortError")
                  setError(txt("無法更換資料夾", "Unable to change folder"));
              }
            }}
          >
            {txt("更換", "Change")}
          </button>
        </div>
      )}
      <p>
        {value.directory
          ? txt(
              "Ctrl+S 會在資料夾新增一份 JSON，保留舊版本。草稿仍留在瀏覽器。",
              "Ctrl+S creates a new JSON version in this folder. Drafts stay in the browser.",
            )
          : picker
            ? txt(
                "適用於 Ctrl+S 和儲存後新增。自動草稿仍留在此瀏覽器。",
                "Applies to Ctrl+S and Save & New. Drafts stay in this browser.",
              )
            : txt(
                "此瀏覽器不支援選擇位置，請用戰術檔案下載 JSON。",
                "File picker unavailable. Use the JSON download in Files.",
              )}
      </p>
      {error && <div role="alert">{error}</div>}
      <div className="dialog-actions">
        <button
          onClick={() => {
            setFolder(undefined);
            setValue(defaults);
            setError("");
          }}
        >
          {txt("還原預設", "Reset")}
        </button>
        <button onClick={close}>{txt("取消", "Cancel")}</button>
        <button
          className="primary"
          onClick={async () => {
            try {
              if (folder && value.directory)
                await (await locations()).put("folders", folder, "current");
              if (!value.directory && useOptions.getState().directory)
                await (await locations()).delete("folders", "current");
              localStorage.setItem(id, JSON.stringify(value));
            } catch {
              setError(txt("無法寫入瀏覽器設定", "Unable to save preferences"));
              return;
            }
            useOptions.setState(value, true);
            close();
          }}
        >
          {txt("套用", "Apply")}
        </button>
      </div>
    </div>
  );
}
