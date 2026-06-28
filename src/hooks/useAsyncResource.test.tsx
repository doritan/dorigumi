import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useAsyncResource } from "./useAsyncResource";

describe("useAsyncResource", () => {
  it("stores success data after load resolves", async () => {
    const { result } = renderHook(() => useAsyncResource(() => Promise.resolve("loaded"), []));

    expect(result.current).toEqual({ status: "loading", data: null, error: null });

    await waitFor(() => {
      expect(result.current).toEqual({ status: "success", data: "loaded", error: null });
    });
  });

  it("normalizes non-Error rejections into Error state", async () => {
    const { result } = renderHook(() => useAsyncResource(() => Promise.reject("plain failure"), []));

    await waitFor(() => {
      expect(result.current.status).toBe("error");
    });

    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.error?.message).toBe("plain failure");
  });
});
