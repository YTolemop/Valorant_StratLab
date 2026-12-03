import { expect, it, vi } from "vitest";
import { createDemo } from "../src/domain";
import { readDraft, useBoard } from "../src/store";

const { get, openDB, put } = vi.hoisted(() => {
  const get = vi.fn();
  const put = vi.fn();
  return { get, put, openDB: vi.fn(async () => ({ get, put })) };
});

vi.mock("idb", () => ({ openDB }));

it("keeps the board blank until the user explicitly opens a saved draft", async () => {
  const previous = createDemo();
  const recovery = {
    getItem: vi.fn(() => JSON.stringify(previous)),
    setItem: vi.fn(),
  };
  vi.stubGlobal("localStorage", recovery);
  vi.useFakeTimers();
  try {
    const store = useBoard.getState();
    expect(store.board.objects).toEqual([]);
    expect(openDB).not.toHaveBeenCalled();
    store.load(store.board, { saveDraft: false });
    await vi.runAllTimersAsync();
    expect(recovery.setItem).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();

    expect(await readDraft()).toEqual(previous);
    expect(useBoard.getState().board.objects).toEqual([]);
    recovery.getItem.mockReturnValue("invalid");
    get.mockResolvedValue(previous);
    const draft = await readDraft();
    expect(get).toHaveBeenCalledWith("plans", "draft");
    store.load(draft);
    expect(useBoard.getState().board).toEqual(previous);
    await vi.runAllTimersAsync();
    expect(put).toHaveBeenCalledWith("plans", previous, "draft");
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
